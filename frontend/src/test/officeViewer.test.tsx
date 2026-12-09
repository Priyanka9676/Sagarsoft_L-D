import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { ModuleViewer, officeFormat } from '../features/self-service/ModuleViewer'
import type { ModuleContent } from '../api/types'

const previewer = { preview: vi.fn().mockResolvedValue(undefined), destroy: vi.fn() }
const init = vi.fn(() => previewer)
const renderAsync = vi.fn().mockResolvedValue(undefined)
vi.mock('pptx-preview', () => ({ init: (...a: unknown[]) => (init as (...x: unknown[]) => unknown)(...a) }))
vi.mock('docx-preview', () => ({ renderAsync: (...a: unknown[]) => renderAsync(...a) }))

const content = (mediaUrl: string): ModuleContent => ({
  id: 1, order: 1, title: 'Deck', type: 'document', duration: null, content: '', mediaUrl,
  hasScorm: false, status: 'not_started', videoPositionSeconds: null,
})

function view(mediaUrl: string) {
  return render(<ModuleViewer content={content(mediaUrl)} videoRef={createRef()} onVideoReady={() => {}} onVideoPause={() => {}} />)
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('officeFormat', () => {
  it('detects docx/pptx only', () => {
    expect(officeFormat('/course-modules/media/a.PPTX')).toBe('pptx')
    expect(officeFormat('https://x/a.docx?v=2')).toBe('docx')
    expect(officeFormat('/a.pdf')).toBeNull()
    expect(officeFormat('/a.ppt')).toBeNull()
  })
})

describe('ModuleViewer office documents', () => {
  it('renders a pptx as slides and not in an iframe', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }))
    const { container } = view('https://api.test/course-modules/media/deck.pptx')
    await waitFor(() => expect(previewer.preview).toHaveBeenCalledTimes(1))
    expect(init).toHaveBeenCalledWith(expect.any(HTMLElement), expect.objectContaining({ mode: 'slide' }))
    expect(container.querySelector('iframe')).toBeNull()
    expect(screen.queryByRole('link')).not.toBeInTheDocument() // no download / new-tab link
  })

  it('renders a docx with docx-preview', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }))
    view('https://api.test/course-modules/media/guide.docx')
    await waitFor(() => expect(renderAsync).toHaveBeenCalledTimes(1))
  })

  it('shows an error, and still no download link, when the file cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }))
    view('https://api.test/course-modules/media/missing.pptx')
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be previewed/i)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('keeps the iframe for pdfs', () => {
    const { container } = view('https://api.test/course-modules/media/a.pdf')
    expect(container.querySelector('iframe')).not.toBeNull()
  })
})
