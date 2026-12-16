/** Links and embedded videos in editor content: what the author adds is what the reader gets. */
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App as AntApp } from 'antd'
import { describe, expect, it, vi } from 'vitest'
import { toEmbedUrl } from '../components/ui/embedUrl'
import { RichTextEditor } from '../components/ui/RichTextEditor'
import { sanitizeContent } from '../components/ui/sanitizeContent'

const parse = (html: string) => new DOMParser().parseFromString(sanitizeContent(html), 'text/html')

describe('sanitizeContent', () => {
  it('opens every link in a new tab', () => {
    const a = parse('<p><a href="https://example.com">site</a></p>').querySelector('a')!
    expect(a.getAttribute('href')).toBe('https://example.com')
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('keeps YouTube and Vimeo players and removes any other frame', () => {
    const doc = parse(
      '<iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"></iframe>' +
        '<iframe src="https://player.vimeo.com/video/123456" srcdoc="<b>x</b>"></iframe>' +
        '<iframe src="https://evil.example/embed/x"></iframe><iframe src="https://www.youtube.com.evil.example/embed/x"></iframe><iframe></iframe>',
    )
    const frames = [...doc.querySelectorAll('iframe')]
    expect(frames.map((f) => f.getAttribute('src'))).toEqual(['https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', 'https://player.vimeo.com/video/123456'])
    expect(frames.every((f) => f.hasAttribute('sandbox') && !f.hasAttribute('srcdoc'))).toBe(true)
  })

  it('still removes scripts and script links', () => {
    const doc = parse('<a href="javascript:alert(1)">x</a><script>alert(1)</script><img src="x" onerror="alert(1)">')
    expect(doc.body.innerHTML).not.toMatch(/javascript:|<script|onerror/i)
  })
})

describe('toEmbedUrl', () => {
  it('accepts a link pasted without https:// and live links', () => {
    expect(toEmbedUrl('youtu.be/dQw4w9WgXcQ')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')
    expect(toEmbedUrl('https://www.youtube.com/live/dQw4w9WgXcQ')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')
    expect(toEmbedUrl('hello')).toBeNull()
    expect(toEmbedUrl('javascript:alert(1)')).toBeNull()
  })
})

describe('Add Link in the editor', () => {
  it('writes the address as a link when nothing is selected', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<AntApp><RichTextEditor onChange={onChange} /></AntApp>)
    await user.click(await screen.findByRole('button', { name: 'Add Link' }))
    await user.type(await screen.findByPlaceholderText(/empty removes the link/), 'www.example.com')
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(onChange).toHaveBeenCalled())
    const html = onChange.mock.calls.at(-1)![0] as string
    expect(html).toContain('href="https://www.example.com"')
    expect(html).toContain('>www.example.com</a>')
  })
})
