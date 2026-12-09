import { useId } from 'react'
import './TenantLoader.css'

const SIZES = { md: 64, sm: 26 } as const

/** The Sagarsoft lotus and its swoosh, traced from public/sagarsoft-mark.png (125 × 86 units). The launch splash in index.html draws the same two. */
export const LOTUS =
  'M76.3 1.3C76.3 1.3 81.9 5.2 83.8 7.2C85.7 9.2 86.9 11.6 87.8 13.2C88.7 14.7 88.7 15.8 89.2 16.6C89.6 17.3 90.4 17.7 90.4 17.7C90.4 17.7 96.3 13.4 98.3 12.1C100.3 10.9 100.8 10.8 102.3 10.3C103.8 9.7 105.4 9.4 107.2 9.1C109 8.8 111.4 8.7 113.1 8.7C114.7 8.7 115.5 8.7 117.2 9.1C118.9 9.6 121.9 10.8 123.1 11.3C124.2 11.9 124.1 12.4 124.1 12.4C124.1 12.4 117.7 15.4 114.8 17.2C111.9 19 109.5 21 107 23.3C104.5 25.7 104.5 25.3 99.9 31.3C95.3 37.4 83.8 54 79.7 59.6C75.5 65.1 76.5 63.1 74.8 64.6C73.1 66.1 71.7 67.4 69.4 68.6C67.2 69.7 63.9 70.8 61.3 71.4C58.7 72 56.1 72.1 53.7 72.2C51.2 72.2 49.1 72.2 46.6 71.8C44 71.4 40.8 70.5 38.2 69.7C35.5 68.8 33.2 67.8 30.7 66.6C28.1 65.5 26 64.6 22.8 62.5C19.6 60.5 15.3 57.5 11.7 54.5C8.1 51.6 3 46.6 1.3 44.8C-0.5 43 1 44.1 1.1 43.8C1.2 43.5 0.8 43.4 1.9 43.2C3.1 42.9 6.1 42.4 8.1 42.3C10 42.2 11.7 42.2 13.8 42.5C15.9 42.7 20.5 43.6 20.5 43.6C20.5 43.6 21.1 44.1 20.9 41.7C20.8 39.3 19.7 31.5 19.7 29.2C19.6 26.8 20.6 27.5 20.6 27.5C20.6 27.5 23.4 28.2 25.6 29.2C27.7 30.1 33.5 33.4 33.5 33.4C33.5 33.4 34 33 33.9 32.4C33.9 31.9 33.3 31.9 33.2 29.9C33.1 28 33.2 22.4 33.2 20.6C33.3 18.7 33.3 19.1 33.5 18.7C33.6 18.3 33.2 17.9 34.2 18C35.2 18.2 37.7 18.7 39.6 19.5C41.4 20.2 43.7 21.4 45.2 22.3C46.6 23.2 47.6 24.4 48.3 24.8C49 25.3 49.5 25 49.5 25C49.5 25 50.5 17 51.3 14.1C52.2 11.2 54.6 7.6 54.6 7.6C54.6 7.6 59.2 9.7 61.4 11.4C63.7 13.1 66.7 16.7 68.1 17.9C69.4 19.1 69.5 18.5 69.5 18.5C69.5 18.5 71.3 10.5 72.3 7.8C73.2 5.1 74.6 3.2 75.3 2.1C75.9 1 76.3 1.3 76.3 1.3Z'
export const SWOOSH =
  'M113.7 32.4C115.1 32.2 116.5 32.7 117.4 33.4C118.4 34.1 119 35.3 119.3 36.7C119.5 38 119.4 39.8 119 41.4C118.5 43.1 118.1 44.1 116.5 46.5C114.9 49 111.6 53.5 109.5 56.1C107.5 58.6 106.8 59.3 104.2 61.8C101.5 64.3 96.8 68.3 93.7 70.8C90.6 73.3 87.6 75.4 85.5 76.7C83.5 78 83.5 77.9 81.3 78.8C79.2 79.7 76 81.1 72.7 82.1C69.4 83.1 65.4 84.2 61.6 84.8C57.8 85.3 53.7 85.7 49.8 85.6C45.9 85.4 41.4 84.7 38.2 84C35 83.4 32.8 82.6 30.7 81.7C28.6 80.9 26.8 79.7 25.4 78.7C24 77.7 22.8 76.5 22.3 75.7C21.8 74.8 22 74.1 22.5 73.6C22.9 73.1 23.8 72.6 24.9 72.7C26.1 72.8 27.3 73.2 29.6 74.2C31.8 75.2 35.2 77.7 38.6 78.8C42 79.9 46.2 80.7 49.9 80.9C53.7 81.2 57.9 80.9 61.2 80.4C64.5 79.9 66.5 79.2 69.6 77.8C72.6 76.4 77 73.8 79.7 72C82.4 70.2 83.3 69.4 85.7 66.8C88 64.2 90.3 61.2 93.6 56.4C96.9 51.6 102.9 41.6 105.5 37.9C108.1 34.2 107.8 35.2 109.2 34.3C110.6 33.3 112.3 32.5 113.7 32.4Z'

/** The logo's own colours: light peach at the heart of the lotus, deep orange at the tips (measured from the PNG). */
const GRADIENT = [['0', '#ecbd78'], ['.2', '#e2a264'], ['.45', '#d8743e'], ['.7', '#cd481d'], ['1', '#c42e06']] as const

/** Centres the 125 × 86 logo in the 100 × 100 loader, inside the ring. */
const PLACE = 'translate(16.6 26.6) scale(.54)'

/**
 * The Sagarsoft logo inside a ring whose arc chases round it; the logo breathes and a light sweeps across it.
 * It fills its container and takes its colours from the --lotus-* variables (.tloader in TenantLoader.css,
 * SplashScreen.css, brand-loading.css); --lotus-fill, when set, paints the logo one flat colour instead of its own.
 */
export function LotusMark() {
  // ids of its own, so several loaders on one page never share (or, when one is hidden, lose) a gradient
  const id = `lotus${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const paint = { fill: `var(--lotus-fill, url(#${id}-fill))` }
  return (
    <svg className="lotus" viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-fill`} gradientUnits="userSpaceOnUse" cx="67" cy="59" r="64">
          {GRADIENT.map(([at, color]) => <stop key={at} offset={at} stopColor={color} />)}
        </radialGradient>
        <linearGradient id={`${id}-sheen`}>
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset=".5" stopColor="#fff" stopOpacity=".55" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`${id}-clip`}><path d={LOTUS} /><path d={SWOOSH} /></clipPath>
      </defs>
      <circle className="lotus-plate" cx="50" cy="50" r="40" />
      <circle className="lotus-track" cx="50" cy="50" r="46" />
      <circle className="lotus-arc" cx="50" cy="50" r="46" pathLength={100} />
      <g className="lotus-logo">
        <g transform={PLACE}>
          <path d={LOTUS} style={paint} />
          <path d={SWOOSH} style={paint} />
          <g clipPath={`url(#${id}-clip)`}><path className="lotus-sheen" d="M0-10H36L6 100H-30Z" fill={`url(#${id}-sheen)`} /></g>
        </g>
      </g>
    </svg>
  )
}

/** The one brand loader: the Sagarsoft logo in a spinning ring. Sizes: md (pages, cards, panels, tables), sm (inline). */
export function TenantLoader({ size = 'md' }: { size?: keyof typeof SIZES }) {
  return (
    <span className="tloader" style={{ width: SIZES[size], height: SIZES[size] }} role="img" aria-label="Loading">
      <LotusMark />
    </span>
  )
}

/** A plain spinning arc in the text colour, for buttons and quick actions, where the logo would be too small to read. */
export function TenantRing({ size = 18 }: { size?: number }) {
  return (
    <span className="tring" style={{ width: size, height: size }} role="img" aria-label="Loading">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className="tring-track" cx="50" cy="50" r="40" />
        <circle className="tring-arc" cx="50" cy="50" r="40" pathLength={100} />
      </svg>
    </span>
  )
}
