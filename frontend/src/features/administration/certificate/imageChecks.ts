/*
 * The checks Kanvas's Certificates editor makes before a picture is uploaded (kavas_frontend utils/courseValidation.ts
 * validateCoverFile and lms-content/logoImage.ts logoFileProblem), so the tenant's editor takes the same files.
 */

const MAX_MB = 5
/** The picture types a background (or a signature photo) may be, by MIME type, with their file name endings. */
const TYPES: Record<string, string[]> = {
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/gif': ['gif'],
  'image/webp': ['webp'],
}

/** What the first bytes say the file really is (null: none of the picture types). */
export async function sniffImageType(file: Blob): Promise<string | null> {
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const startsWith = (sig: number[], at = 0) => sig.every((b, i) => bytes[at + i] === b)
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (startsWith([0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWith([0x47, 0x49, 0x46, 0x38])) return 'image/gif'
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp'
  return null
}

/** Why a file can't be a background or signature picture, or null when it can: cheap checks first, then its content. */
export async function pictureFileProblem(file: File): Promise<string | null> {
  if (file.size === 0) return 'The selected file is empty.'
  if (file.size > MAX_MB * 1024 * 1024) return `Image is ${(file.size / 1024 / 1024).toFixed(1)} MB - the limit is ${MAX_MB} MB.`
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (!Object.values(TYPES).flat().includes(ext)) return 'Only PNG, JPG, GIF or WEBP images are allowed.'
  const allowed = TYPES[file.type]
  if (!allowed) return 'This file is not a supported image type (PNG, JPG, GIF or WEBP).'
  if (!allowed.includes(ext)) return `The file name ends in .${ext} but the file is ${file.type}. Rename it or choose another image.`
  if ((await sniffImageType(file)) !== file.type) return 'The file content is not a valid image of that type. Choose a real PNG, JPG, GIF or WEBP image.'
  return null
}

const CHECK_SIDE = 600 // the logo is checked at up to this size: plenty to see its edges, and quick
const MIN_SEE_THROUGH = 0.03 // share of the band just inside the edges that must be see-through; any background covers all of it

/**
 * Why a file can't be a certificate logo, or null when it can: it must be a PNG with a transparent background, so
 * it sits cleanly on any page colour or background image. The check looks at a thin band just inside the image's
 * edges: a logo leaves parts of it see-through, while a background - white, a colour, or a checkerboard drawn into
 * the picture - covers it all.
 */
export async function logoFileProblem(file: File): Promise<string | null> {
  if (file.type !== 'image/png' || !/\.png$/i.test(file.name)) return 'A logo must be a PNG file with a transparent background. JPG, GIF and WebP files can’t be used.'
  if ((await sniffImageType(file)) !== 'image/png') return 'This file is named .png but isn’t really a PNG. Export the logo as a PNG with a transparent background.'
  const fileProblem = await pictureFileProblem(file) // empty, or over the size limit
  if (fileProblem) return fileProblem
  let image: ImageData
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, CHECK_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no canvas')
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    image = ctx.getImageData(0, 0, canvas.width, canvas.height)
  } catch {
    return 'This PNG couldn’t be read. Choose another file.'
  }
  const { data, width, height } = image
  const inset = Math.max(2, Math.round(Math.min(width, height) * 0.02))
  let band = 0
  let seeThrough = 0
  let visible = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const clear = data[(y * width + x) * 4 + 3] < 128
      if (!clear) visible++
      const edge = Math.min(x, y, width - 1 - x, height - 1 - y)
      if (edge >= inset && edge < inset * 2) {
        band++
        if (clear) seeThrough++
      }
    }
  }
  if (visible === 0) return 'This PNG is completely transparent: there’s no logo in it.'
  if (band > 0 && seeThrough < band * MIN_SEE_THROUGH)
    return 'This PNG has a solid background. Upload the logo on a transparent background. If you can see a checkerboard in the image itself, the background isn’t really transparent.'
  return null
}
