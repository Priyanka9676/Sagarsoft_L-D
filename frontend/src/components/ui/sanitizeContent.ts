/**
 * Cleans the HTML written in the rich-text editor before it is shown. The editor's Preview and every reader screen use
 * this one function, so what the author previews is what the reader gets: links open in a new tab, and embedded
 * YouTube / Vimeo players stay. Any other frame is removed.
 */
import DOMPurify from 'dompurify'
import { isPlayerUrl } from './embedUrl'

// its own instance, so these hooks never change how other HTML in the app is cleaned
const purifier = DOMPurify(window)

purifier.addHook('uponSanitizeElement', (node, data) => {
  if (data.tagName === 'iframe' && !isPlayerUrl((node as Element).getAttribute('src'))) (node as Element).remove()
})

purifier.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && node.hasAttribute('href')) {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer')
  }
  if (node.tagName === 'IFRAME') {
    node.removeAttribute('srcdoc')
    // YouTube / Vimeo players need scripts and their own origin; the frame is theirs, never ours
    node.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups')
    node.setAttribute('allowfullscreen', 'true')
  }
})

export const sanitizeContent = (html: string): string =>
  purifier.sanitize(html, { ADD_TAGS: ['iframe'], ADD_ATTR: ['allowfullscreen', 'allow', 'target', 'data-name'] })
