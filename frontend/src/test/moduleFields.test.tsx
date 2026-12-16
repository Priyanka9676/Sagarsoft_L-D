import { createRef } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App as AntApp, ConfigProvider } from 'antd'
import { http, HttpResponse } from 'msw'
import type { CourseDetail, ModuleContent } from '../api/types'
import { toEmbedUrl } from '../components/ui/embedUrl'
import { ModuleFormModal, type CourseModule } from '../features/learning-management/content/ModuleFormModal'
import { ModuleViewer } from '../features/self-service/ModuleViewer'
import { server, url } from './server'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const course = { id: 2, name: 'Python', code: 'PY-01', modules: [] } as unknown as CourseDetail

/** Opens the form on a stubbed server and records what it writes. */
function openForm(module?: Partial<CourseModule>) {
  const posts: Record<string, unknown>[] = []
  const puts: Record<string, unknown>[] = []
  server.use(
    http.post(url('/lms/authoring/courses/2/modules'), async ({ request }) => { posts.push((await request.json()) as Record<string, unknown>); return HttpResponse.json({ id: 9 }, { status: 201 }) }),
    http.put(url('/lms/authoring/courses/2/modules/5'), async ({ request }) => { puts.push((await request.json()) as Record<string, unknown>); return HttpResponse.json({ id: 5 }) }),
  )
  render(
    <ConfigProvider><AntApp>
      <ModuleFormModal open course={course} module={module as CourseModule | undefined} nextOrder={1} onClose={() => undefined} onSaved={() => undefined} />
    </AntApp></ConfigProvider>,
  )
  return { posts, puts, dialog: within(screen.getByRole('dialog')) }
}

const chooseType = async (dialog: ReturnType<typeof within>, name: string) => {
  await userEvent.click(dialog.getByRole('combobox', { name: 'Content Type' }))
  await userEvent.click((await screen.findAllByText(name)).find((el) => el.closest('.ant-select-item-option')) as HTMLElement)
}

describe('Add Module: External Video URL and Display Size', () => {
  it('a video can be a link instead of a file, and both are saved the way the platform saves them', async () => {
    const { posts, dialog } = openForm()
    await userEvent.type(dialog.getByPlaceholderText('Enter module title'), 'Intro video')
    await chooseType(dialog, 'Video')
    expect(dialog.queryByRole('textbox', { name: 'External Video URL' })).not.toBeInTheDocument() // a file to start with
    await userEvent.click(dialog.getByRole('button', { name: 'Create Module' }))
    expect(await dialog.findByText('Upload a video file.')).toBeInTheDocument()

    await userEvent.click(dialog.getByText('Video link'))
    expect(dialog.queryByRole('button', { name: 'Choose a video' })).not.toBeInTheDocument()
    await userEvent.click(dialog.getByRole('button', { name: 'Create Module' }))
    expect(await dialog.findByText('Paste a video link.')).toBeInTheDocument()
    await userEvent.type(dialog.getByRole('textbox', { name: 'External Video URL' }), 'not a link')
    await userEvent.tab()
    expect(await dialog.findByText('The link cannot contain spaces.')).toBeInTheDocument()
    await userEvent.clear(dialog.getByRole('textbox', { name: 'External Video URL' }))
    await userEvent.type(dialog.getByRole('textbox', { name: 'External Video URL' }), 'https://youtu.be/abc12345')
    await waitFor(() => expect(dialog.queryByText('The link cannot contain spaces.')).not.toBeInTheDocument())

    await userEvent.click(dialog.getByRole('combobox', { name: 'Display Size' }))
    await userEvent.click((await screen.findAllByText('Medium (50%)')).find((el) => el.closest('.ant-select-item-option')) as HTMLElement)
    await userEvent.click(dialog.getByRole('button', { name: 'Create Module' }))
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toMatchObject({ title: 'Intro video', type: 'video', content: `<!-- display-size:50 --><!-- video-url:${encodeURIComponent('https://youtu.be/abc12345')} -->` })
    expect(posts[0]).not.toHaveProperty('media')
  }, 40000)

  it('switching a saved file to a link saves the link and drops the file', async () => {
    const { puts, dialog } = openForm({ id: 5, order: 1, title: 'Clip', type: 'video', status: 'Active', content: '', mediaUrl: '/course-modules/media/a.mp4' } as unknown as Partial<CourseModule>)
    await userEvent.click(dialog.getByText('Video link'))
    await userEvent.type(dialog.getByRole('textbox', { name: 'External Video URL' }), 'https://vimeo.com/123/ab12')
    await userEvent.click(dialog.getByRole('button', { name: 'Save Changes' }))
    await waitFor(() => expect(puts).toHaveLength(1))
    expect(puts[0]).toEqual({ media: null, content: `<!-- display-size:100 --><!-- video-url:${encodeURIComponent('https://vimeo.com/123/ab12')} -->` })
  }, 40000)

  it('keeps the key an unlisted Vimeo video needs to play', () => {
    const player = 'https://player.vimeo.com/video/123?h=ab12'
    expect(toEmbedUrl('https://vimeo.com/123/ab12')).toBe(player)
    expect(toEmbedUrl(player)).toBe(player)
    expect(toEmbedUrl('https://vimeo.com/123')).toBe('https://player.vimeo.com/video/123')
  })

  it('an image gets Display Size but no link; a text module gets neither', async () => {
    const { dialog } = openForm()
    expect(dialog.queryByRole('combobox', { name: 'Display Size' })).not.toBeInTheDocument()
    await chooseType(dialog, 'Image')
    expect(await dialog.findByRole('combobox', { name: 'Display Size' })).toBeInTheDocument()
    expect(dialog.queryByRole('textbox', { name: 'External Video URL' })).not.toBeInTheDocument()
  }, 40000)

  it('editing shows the saved values, and an edit elsewhere leaves them alone', async () => {
    const saved = `<!-- display-size:75 --><!-- video-url:${encodeURIComponent('https://vimeo.com/123')} -->`
    const { puts, dialog } = openForm({ id: 5, order: 1, title: 'Clip', type: 'video', status: 'Active', content: saved } as unknown as Partial<CourseModule>)
    expect(dialog.getByRole('textbox', { name: 'External Video URL' })).toHaveValue('https://vimeo.com/123')
    expect(dialog.getByText('Large (75%)')).toBeInTheDocument()
    await userEvent.clear(dialog.getByPlaceholderText('Enter module title'))
    await userEvent.type(dialog.getByPlaceholderText('Enter module title'), 'Clip two')
    await userEvent.click(dialog.getByRole('button', { name: 'Save Changes' }))
    await waitFor(() => expect(puts).toHaveLength(1))
    expect(puts[0]).toEqual({ title: 'Clip two' })
  }, 40000)
})

describe('Course player: the same two settings', () => {
  const show = (over: Partial<ModuleContent>) => render(
    <ModuleViewer
      fill
      videoRef={createRef<HTMLVideoElement>()}
      onVideoReady={() => undefined}
      onVideoPause={() => undefined}
      content={{ id: 1, order: 1, title: 'Clip', type: 'video', duration: null, content: '', mediaUrl: null, hasScorm: false, status: 'in_progress', videoPositionSeconds: null, ...over } as ModuleContent}
    />,
  )

  it('plays a YouTube link in its own player, at the chosen size, and shows nothing of the markers', () => {
    const { container } = show({ content: `<!-- display-size:50 --><!-- video-url:${encodeURIComponent('https://youtu.be/abc12345')} -->` })
    const frame = screen.getByTitle('Clip') as HTMLIFrameElement
    expect(frame.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/abc12345')
    expect(frame.style.width).toBe('50%')
    expect(container.querySelector('.module-html')).toBeNull()
  })

  it('plays a direct video link, and an uploaded file wins over a link', () => {
    const direct = encodeURIComponent('https://cdn.example.com/clip.mp4')
    const first = show({ content: `<!-- video-url:${direct} -->` })
    expect(first.container.querySelector('video')?.getAttribute('src')).toBe('https://cdn.example.com/clip.mp4')
    first.unmount()
    const second = show({ content: `<!-- video-url:${direct} -->`, mediaUrl: 'https://files.example.com/own.mp4' })
    expect(second.container.querySelector('video')?.getAttribute('src')).toBe('https://files.example.com/own.mp4')
    expect(second.container.querySelector('iframe')).toBeNull()
  })

  it('without a marker a video or image stays full width', () => {
    const { container } = show({ mediaUrl: 'https://files.example.com/own.mp4' })
    expect((container.querySelector('video') as HTMLVideoElement).style.width).toBe('')
  })
})
