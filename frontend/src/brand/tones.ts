import { deltaE, fromLch, lch } from './palette'

/**
 * The dark-mode value of a fixed colour in the stylesheets: src/styles/base/tones.css sets every one as
 * --tone-<hex>, with the colour itself in light mode and darkTone(colour) in dark mode (src/test/tones.test.ts keeps
 * the file equal to this).
 *
 * - a grey takes the palette colour it is nearest (text and line greys follow the brand in dark mode); an off-white
 *   becomes the card colour and a light grey fill the faintest line colour, which reads a step lighter than a card;
 * - a pale tint (a status background or border) becomes a dark fill of the same hue;
 * - a mid tone (green, amber, a status dot) reads on a dark card as it is;
 * - a -600 shade gets a little lighter (it still carries white text), a darker text shade becomes a light one.
 */
export function darkTone(color: string): string {
  if (KEEP.has(color)) return color
  const { L, C, h } = lch(color)
  const grey = L >= 0.86 ? C < 0.008 : C < 0.04
  if (grey) {
    if (L >= 0.985) return 'var(--shell-surface)'
    if (L >= 0.94) return 'var(--shell-line-100)'
    const [name] = Object.entries(GREYS).sort(([, a], [, b]) => deltaE(color, a) - deltaE(color, b))[0]
    return `var(${name})`
  }
  if (L >= 0.86) return fromLch(0.215 + (1 - L) * 0.85, Math.min(0.07, Math.max(0.025, C * 1.1)), h)
  if (L >= 0.62) return color
  if (L >= 0.52) return fromLch(0.66, C, h)
  return fromLch(0.8, C, h)
}

/** The palette's greys, at their light default values. */
const GREYS = {
  '--shell-text-900': '#15171d', '--shell-text-700': '#373942', '--shell-text-600': '#515561', '--shell-text-500': '#707380',
  '--shell-text-400': '#8e919f', '--shell-text-300': '#adafb7', '--shell-line-300': '#c4c5cc', '--shell-line-200': '#d8d9dd',
  '--shell-line-150': '#e0e1e4',
}

/** Kept as they are: the danger button's red (white text on it). */
const KEEP = new Set(['#d9374a'])
