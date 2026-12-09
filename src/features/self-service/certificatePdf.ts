import { toPng } from 'html-to-image'
import { jsPDF } from 'jspdf'
import { SHEET } from './CertificateSheet'

/** An A4 landscape page in PDF points: the page `SHEET` is laid out on (780 x 551 px has the same proportions). */
const A4_LANDSCAPE = { width: 841.89, height: 595.28 }

/**
 * A see-through 1 x 1 picture, put in place of an image that can't be loaded - e.g. a signature whose file isn't on
 * the server. Without it html-to-image gives up on the whole certificate when a single image fails, and no PDF is made.
 */
const BLANK_IMAGE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

/**
 * The certificate exactly as it is drawn on screen, as a PNG (a data URL). `node` is the element that holds the
 * unscaled page (`CertificatePaper`'s `pageRef`); its on-screen scaling is left out. `pixelRatio` 3 is ~2340 px across.
 */
export async function certificatePng(node: HTMLElement, pixelRatio = 3): Promise<string> {
  await document.fonts.ready
  return toPng(node, {
    width: SHEET.width,
    height: SHEET.height,
    pixelRatio,
    cacheBust: true, // load the logos and signatures afresh with CORS, not from the cache of the on-screen <img>s
    imagePlaceholder: BLANK_IMAGE, // an image that can't be fetched is left blank...
    onImageErrorHandler: () => undefined, // ...and so is one that can't be drawn, rather than stopping the PDF
    style: { transform: 'none', margin: '0' },
  })
}

/** Saves the certificate exactly as it is drawn on screen as a one-page A4 landscape PDF (sharp when printed). */
export async function downloadCertificatePdf(node: HTMLElement, filename: string): Promise<void> {
  const png = await certificatePng(node)
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4', compress: true })
  pdf.setProperties({ title: filename.replace(/\.pdf$/i, '') })
  pdf.addImage(png, 'PNG', 0, 0, A4_LANDSCAPE.width, A4_LANDSCAPE.height, undefined, 'FAST')
  pdf.save(filename)
}
