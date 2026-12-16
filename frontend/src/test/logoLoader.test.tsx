import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { LOTUS, SWOOSH, TenantLoader } from '../components/ui/TenantLoader'
import { SplashScreen } from '../components/ui/SplashScreen'
import { LoadingBlock } from '../components/ui/State'

describe('the logo loader', () => {
  it('draws the logo mark on the page loader and the whole logo picture on the launch splash', () => {
    const { container } = render(<><LoadingBlock /><SplashScreen /></>)
    expect(screen.getByRole('img', { name: 'Loading' })).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Preparing your workspace…' })).toBeInTheDocument()
    const marks = container.querySelectorAll('svg.lotus')
    expect(marks).toHaveLength(1)
    expect([...marks[0].querySelectorAll('path')].map((p) => p.getAttribute('d'))).toEqual(expect.arrayContaining([LOTUS, SWOOSH]))
    expect(screen.getByAltText('Sagarsoft')).toHaveAttribute('src', '/sagarsoft-logo-white.png')
    expect(screen.getByText('NEXORA')).toBeInTheDocument()
    expect(screen.getByText('Learn. Grow. Succeed.')).toBeInTheDocument()
  })

  it('gives each loader its own gradient and clip, so loaders on one page never share them', () => {
    const { container } = render(<><TenantLoader /><TenantLoader size="sm" /></>)
    const ids = [...container.querySelectorAll('radialGradient, linearGradient, clipPath')].map((el) => el.id)
    expect(ids).toHaveLength(6)
    expect(new Set(ids).size).toBe(6)
  })

  it('shows the same picture on the splash in index.html, which shows before this code has loaded', () => {
    expect(readFileSync('index.html', 'utf8')).toContain('src="/sagarsoft-logo-white.png"')
  })
})
