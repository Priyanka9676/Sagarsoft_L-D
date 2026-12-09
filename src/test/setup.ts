import '@testing-library/jest-dom/vitest'
import { afterEach, vi } from 'vitest'
import { cleanup, configure } from '@testing-library/react'

// findBy* / waitFor give up after 1 s by default: on a busy machine the first test of a file (the app still loading cold)
// misses that and fails at random. 5 s still fails fast on a real bug.
configure({ asyncUtilTimeout: 5000 })

// antd needs matchMedia / ResizeObserver, which jsdom lacks.
if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false, media: query, onchange: null,
    addListener: () => undefined, removeListener: () => undefined,
    addEventListener: () => undefined, removeEventListener: () => undefined, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}
class RO { observe() {} unobserve() {} disconnect() {} }
;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= RO
window.HTMLElement.prototype.scrollIntoView ??= vi.fn()
window.URL.createObjectURL ??= vi.fn(() => 'blob:mock')
window.URL.revokeObjectURL ??= vi.fn()

afterEach(() => { cleanup(); vi.restoreAllMocks() })
