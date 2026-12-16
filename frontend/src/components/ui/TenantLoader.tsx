import { useId } from 'react'
import './TenantLoader.css'

const SIZES = { md: 64, sm: 26 } as const

/** The Sagarsoft lotus and its swoosh, traced from the company logo (124 × 85 units). The launch splash in index.html draws the same two. */
export const LOTUS =
  'M53.10 70.64C55.67 70.28 55.25 70.35 57.27 69.87C66.22 67.73 74.95 62.02 81.99 53.70C83.79 51.57 84.25 50.97 90.14 42.89C99.95 29.44 101.52 27.43 105.02 23.87C110.24 18.55 115.48 15.09 121.86 12.76C123.61 12.12 123.94 11.95 123.95 11.73C123.96 11.52 123.78 11.36 123.23 11.07C121 9.88 116.81 8.49 114.71 8.24C114.35 8.19 113.76 8.11 113.41 8.05C112.70 7.93 107.97 7.99 107.23 8.12C102.82 8.93 99.31 10.31 95.43 12.75C94.01 13.65 91.70 15.34 90.43 16.43C89.95 16.83 89.50 17.16 89.42 17.16C89.34 17.16 89.13 16.82 88.95 16.41C87.56 13.22 86.75 11.70 85.30 9.51C83.07 6.13 80.22 3.25 76.99 1.09C76.36 0.67 75.80 0.25 75.74 0.16C75.68 0.07 75.56 0.00 75.48 0.00C75.29 0.00 75.06 0.41 73.64 3.25C71.18 8.14 70.26 10.92 69.40 16.08C69.16 17.53 68.92 18.72 68.87 18.72C68.83 18.72 68.45 18.29 68.04 17.77C67.63 17.26 66.14 15.69 64.74 14.29C61.39 10.95 59.01 9.16 55.29 7.19L53.97 6.49L53.71 6.85C52.94 7.94 51.50 11.27 50.90 13.36C49.99 16.52 49.39 20.76 49.39 24.02L49.39 25.36L48.27 24.37C44.84 21.38 41.13 19.31 36.51 17.82C34.49 17.17 33.52 16.96 33.41 17.15C33.25 17.40 32.90 19.78 32.74 21.64C32.51 24.31 32.75 28.77 33.32 32.33C33.43 33.03 33.44 33.36 33.35 33.31C33.28 33.26 32.67 32.83 32.01 32.35C29.60 30.60 26.92 29.14 24.05 28.02C22.71 27.49 19.77 26.65 19.27 26.65C18.97 26.65 18.96 26.67 19.04 27.33C19.16 28.35 20.41 42.75 20.41 43.09L20.41 43.38L19.14 43.00C17.76 42.58 15.23 42.01 14.30 41.90C13.98 41.86 13.36 41.78 12.93 41.72C11.91 41.58 7.33 41.59 6.17 41.73C5.67 41.79 5 41.87 4.68 41.91C3.60 42.04 0.45 42.72 0.13 42.90C-0.24 43.10 6.56 49.74 10.66 53.16C17.61 58.96 25.94 64.13 33.21 67.14C36.51 68.51 41.37 69.95 44.13 70.39C44.40 70.44 44.74 70.49 44.89 70.53C45.04 70.56 45.46 70.62 45.82 70.66C46.18 70.70 46.49 70.76 46.52 70.78C46.66 70.91 51.97 70.79 53.10 70.64Z'
export const SWOOSH =
  'M54.48 84.63C55.01 84.56 55.90 84.47 56.48 84.43C57.05 84.39 57.69 84.33 57.91 84.29C58.12 84.26 59.03 84.14 59.92 84.03C62.70 83.69 62.72 83.68 63.56 83.52C63.74 83.48 64.06 83.42 64.27 83.39C64.49 83.35 64.81 83.29 64.99 83.25C65.17 83.21 65.46 83.16 65.64 83.12C65.82 83.09 66.90 82.83 68.04 82.55C75.27 80.76 80.57 78.29 88.58 72.99C98.43 66.46 106.59 58.68 113.11 49.57C114.73 47.31 116.66 44.31 117.25 43.14C117.84 41.96 118.63 39.46 118.82 38.17C119.11 36.16 118.57 34.44 117.23 33.13C116.16 32.07 115.39 31.79 113.54 31.79C112.31 31.79 111.97 31.84 111.16 32.13C109.10 32.88 106.89 34.62 105.29 36.79C104.87 37.35 102.78 40.61 100.65 44.03C94.08 54.56 91.98 57.55 88.43 61.42C82.92 67.40 75.17 72.96 67.63 76.31C65.64 77.20 63.34 78.03 62.50 78.17C62.26 78.21 61.87 78.30 61.64 78.37C61.41 78.43 61.19 78.49 61.15 78.49C61.11 78.49 60.93 78.52 60.73 78.56C60.54 78.60 60.20 78.66 59.99 78.70C59.77 78.73 59.36 78.80 59.08 78.84C58.79 78.89 58.47 78.94 58.36 78.96C58.25 78.98 57.84 79.04 57.45 79.09C57.06 79.14 56.56 79.20 56.35 79.22C53.80 79.56 45.59 79.56 43.86 79.23C43.72 79.21 43.32 79.15 42.96 79.10C42.17 78.99 41.52 78.89 41.15 78.82C41 78.79 40.70 78.73 40.49 78.70C38.49 78.35 34.72 77.09 32.57 76.04C31.71 75.62 30.24 74.83 29.31 74.27C28.38 73.72 27.06 73.00 26.39 72.68C25.30 72.16 25.02 72.08 24.09 72.03C23.15 71.98 22.98 72.01 22.62 72.26C21.67 72.94 21.47 74.23 22.15 75.27C22.55 75.86 25.99 78.49 27.66 79.47C30.20 80.96 35.09 82.74 38.41 83.39C38.55 83.42 38.81 83.47 38.99 83.51C39.82 83.69 40.37 83.79 41.14 83.90C41.43 83.94 41.79 84.00 41.95 84.02C42.10 84.05 42.63 84.12 43.11 84.17C43.60 84.22 44.11 84.28 44.26 84.31C44.40 84.34 45.10 84.40 45.82 84.44C46.53 84.48 47.64 84.56 48.29 84.61C50.01 84.76 53.39 84.76 54.48 84.63Z'

/** The logo's own colours: warm gold at the heart, red at the tips (measured from the logo). */
const GRADIENT = [['.04', '#e8b974'], ['.2', '#e19b5b'], ['.37', '#da7e45'], ['.54', '#d45f32'], ['.7', '#cf3f28'], ['.95', '#d2232a']] as const

/** Centres the 124 × 85 logo in the 100 × 100 loader, inside the ring. */
const PLACE = 'translate(16.5 27.1) scale(.54)'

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
        <radialGradient id={`${id}-fill`} gradientUnits="userSpaceOnUse" cx="59.7" cy="65.4" r="60">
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
