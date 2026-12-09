import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TruncatedText } from '../components/ui/TruncatedText'

const widths = (scrollWidth: number, clientWidth: number) => {
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(scrollWidth)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(clientWidth)
}

describe('TruncatedText', () => {
  afterEach(() => vi.restoreAllMocks())

  it('shows the full text in the tooltip when the text is cut off', async () => {
    widths(300, 100)
    render(<TruncatedText>A very long course name</TruncatedText>)
    await userEvent.hover(screen.getByText('A very long course name'))
    expect(await screen.findByRole('tooltip')).toHaveTextContent('A very long course name')
  })

  it('shows no tooltip when the text fits', async () => {
    widths(100, 100)
    render(<TruncatedText>Short</TruncatedText>)
    await userEvent.hover(screen.getByText('Short'))
    await new Promise((r) => setTimeout(r, 300))
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it('uses no browser tooltip', () => {
    render(<TruncatedText>Text</TruncatedText>)
    expect(screen.getByText('Text')).not.toHaveAttribute('title')
  })

})
