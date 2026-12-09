/* Copied from kavas_frontend src/components/lms-content/signatureImage.ts (Kanvas's Certificates editor): keep the two in step. */
/**
 * Lifts a signature off its paper in the browser, so the upload is just the ink on a transparent background.
 * The paper's brightness is estimated per area (a photo is rarely lit evenly) and whatever is clearly darker than it
 * counts as ink. Works for dark ink on light paper. Anything that isn't pen strokes - a screenshot, a page of text,
 * a photo - is turned away, so only a signature can be uploaded.
 */

export type Pixels = { data: Uint8ClampedArray; width: number; height: number }

const MAX_SIDE = 1200
const GRID = 16 // the paper's brightness is sampled on a grid of about this many cells along the longer side
const MIN_CONTRAST = 30 // the darkest strokes must differ from the paper by at least this (0-255), or there is no clear ink
const MAX_MARKS = 40 // a signature is a handful of separate pen marks; text, a screenshot or a document is hundreds of letters and shapes
const MAX_BOX_INK = 0.4 // ink filling more than this of its own box is a filled shape, a photo or a dark background, not pen strokes

type InkBox = { left: number; top: number; right: number; bottom: number; solid: number }

/** The box around the visible pixels, and how many of them are solid. */
function inkBox(alpha: Uint8ClampedArray, width: number): InkBox {
  const box = { left: width, top: alpha.length, right: -1, bottom: -1, solid: 0 }
  for (let i = 0; i < alpha.length; i++) {
    if (alpha[i] === 0) continue
    const x = i % width
    const y = (i - x) / width
    box.left = Math.min(box.left, x)
    box.right = Math.max(box.right, x)
    box.top = Math.min(box.top, y)
    box.bottom = Math.max(box.bottom, y)
    if (alpha[i] > 127) box.solid++
  }
  return box
}

/** Pen strokes: a few separate marks (not hundreds of letters) that leave most of their box empty (not a filled shape). */
const isPenStrokes = (marks: number, { left, top, right, bottom, solid }: InkBox) =>
  solid > 0 && marks <= MAX_MARKS && solid <= (right - left + 1) * (bottom - top + 1) * MAX_BOX_INK

const percentile = (sorted: ArrayLike<number>, p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]

/** The brightness of the paper behind each pixel: a bright percentile per grid cell, blended between cell centres. */
function paperBrightness(lum: Float32Array, width: number, height: number): Float32Array {
  const cell = Math.max(4, Math.round(Math.max(width, height) / GRID))
  const cols = Math.ceil(width / cell)
  const rows = Math.ceil(height / cell)
  const grid = new Float32Array(cols * rows)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const values: number[] = []
      for (let y = r * cell; y < Math.min(height, (r + 1) * cell); y++) {
        for (let x = c * cell; x < Math.min(width, (c + 1) * cell); x++) values.push(lum[y * width + x])
      }
      values.sort((a, b) => a - b)
      grid[r * cols + c] = percentile(values, 0.9)
    }
  }
  const out = new Float32Array(width * height)
  for (let y = 0; y < height; y++) {
    const gy = Math.min(rows - 1, Math.max(0, (y + 0.5) / cell - 0.5))
    const r0 = Math.floor(gy)
    const r1 = Math.min(rows - 1, r0 + 1)
    for (let x = 0; x < width; x++) {
      const gx = Math.min(cols - 1, Math.max(0, (x + 0.5) / cell - 0.5))
      const c0 = Math.floor(gx)
      const c1 = Math.min(cols - 1, c0 + 1)
      const top = grid[r0 * cols + c0] * (1 - (gx - c0)) + grid[r0 * cols + c1] * (gx - c0)
      const bottom = grid[r1 * cols + c0] * (1 - (gx - c0)) + grid[r1 * cols + c1] * (gx - c0)
      out[y * width + x] = top * (1 - (gy - r0)) + bottom * (gy - r0)
    }
  }
  return out
}

/** Otsu's threshold: the contrast value that best separates "paper grain" from "ink". */
function otsu(values: Float32Array): number {
  const hist = Array.from({ length: 256 }, () => 0)
  for (const v of values) hist[Math.min(255, Math.round(v))]++
  let sum = 0
  hist.forEach((n, i) => { sum += i * n })
  let below = 0
  let sumBelow = 0
  let best = 0
  let threshold = 0
  for (let i = 0; i < 256; i++) {
    below += hist[i]
    if (below === 0) continue
    const above = values.length - below
    if (above === 0) break
    sumBelow += i * hist[i]
    const between = below * above * (sumBelow / below - (sum - sumBelow) / above) ** 2
    if (between > best) {
      best = between
      threshold = i
    }
  }
  return threshold
}

/** Clears specks: connected groups of visible pixels too small to be part of a stroke. Returns how many groups are left. */
function dropSpecks(alpha: Uint8ClampedArray, width: number, height: number): number {
  const minArea = Math.max(3, width * height * 0.00004)
  const seen = new Uint8Array(alpha.length)
  let kept = 0
  for (let start = 0; start < alpha.length; start++) {
    if (seen[start] || alpha[start] === 0) continue
    const group = [start]
    seen[start] = 1
    for (let g = 0; g < group.length; g++) {
      const at = group[g]
      const x = at % width
      const y = (at - x) / width
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const next = ny * width + nx
          if (!seen[next] && alpha[next] > 0) {
            seen[next] = 1
            group.push(next)
          }
        }
      }
    }
    if (group.length < minArea) for (const at of group) alpha[at] = 0
    else kept++
  }
  return kept
}

/** The signature in one ink colour on transparency, cropped to the strokes; null when the image has no clear dark-on-light pen strokes. */
export function extractSignature({ data, width, height }: Pixels): Pixels | null {
  const total = width * height
  const lum = new Float32Array(total)
  for (let i = 0; i < total; i++) lum[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]
  if (percentile([...lum].sort((a, b) => a - b), 0.5) < 110) return null // dark background

  const paper = paperBrightness(lum, width, height)
  const contrast = new Float32Array(total)
  for (let i = 0; i < total; i++) contrast[i] = Math.max(0, paper[i] - lum[i])
  const sorted = [...contrast].sort((a, b) => a - b)
  if (percentile(sorted, 0.995) < MIN_CONTRAST) return null

  const threshold = Math.max(12, otsu(contrast))
  const low = threshold * 0.75
  const high = threshold * 1.25
  const alpha = new Uint8ClampedArray(total)
  for (let i = 0; i < total; i++) {
    const t = Math.min(1, Math.max(0, (contrast[i] - low) / (high - low)))
    alpha[i] = Math.round(t * t * (3 - 2 * t) * 255)
  }
  const marks = dropSpecks(alpha, width, height)
  const box = inkBox(alpha, width)
  if (!isPenStrokes(marks, box)) return null

  // One ink colour (the darkest strokes' average, deepened a little) keeps the lines solid where a photo made them grey or grainy.
  const { left: minX, top: minY, right: maxX, bottom: maxY, solid } = box
  const inkCutoff = percentile(sorted, Math.max(0, 1 - (solid / total) * 0.3))
  const ink = [0, 0, 0]
  let inkCount = 0
  for (let i = 0; i < total; i++) {
    if (alpha[i] > 127 && contrast[i] >= inkCutoff) {
      for (let c = 0; c < 3; c++) ink[c] += data[i * 4 + c]
      inkCount++
    }
  }
  const [r, g, b] = ink.map((v) => Math.round((v / Math.max(1, inkCount)) * 0.6))

  const pad = Math.max(2, Math.round(Math.max(maxX - minX, maxY - minY) * 0.03))
  const left = Math.max(0, minX - pad)
  const top = Math.max(0, minY - pad)
  const outW = Math.min(width - 1, maxX + pad) - left + 1
  const outH = Math.min(height - 1, maxY + pad) - top + 1
  const out = new Uint8ClampedArray(outW * outH * 4)
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const to = (y * outW + x) * 4
      out[to] = r
      out[to + 1] = g
      out[to + 2] = b
      out[to + 3] = alpha[(y + top) * width + x + left]
    }
  }
  return { data: out, width: outW, height: outH }
}

/**
 * The file to upload: a PNG of just the ink, or the file itself if it is already a signature on transparency.
 * Null when the image isn't a signature (or the ink can't be separated), so it must not be uploaded.
 */
export async function removeSignatureBackground(file: File): Promise<File | null> {
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height)

    let seeThrough = 0
    for (let i = 3; i < image.data.length; i += 4) if (image.data[i] < 200) seeThrough++
    if (seeThrough > (image.data.length / 4) * 0.02) {
      const alpha = new Uint8ClampedArray(image.width * image.height)
      for (let i = 0; i < alpha.length; i++) alpha[i] = image.data[i * 4 + 3]
      return isPenStrokes(dropSpecks(alpha, image.width, image.height), inkBox(alpha, image.width)) ? file : null
    }

    const ink = extractSignature({ data: image.data, width: image.width, height: image.height })
    if (!ink) return null
    canvas.width = ink.width
    canvas.height = ink.height
    ctx.putImageData(new ImageData(new Uint8ClampedArray(ink.data), ink.width, ink.height), 0, 0)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    return blob ? new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.png`, { type: 'image/png' }) : null
  } catch {
    return null
  }
}
