import { describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TitleTooltips } from '../components/ui/TitleTooltips'

describe('plain title tooltips', () => {
  it('draws them as the app tooltip and gives the element its title back', async () => {
    render(<><button type="button" title="Edit Course"><span>pencil</span></button><p>elsewhere</p><TitleTooltips /></>)
    const button = screen.getByRole('button')
    await userEvent.hover(screen.getByText('pencil'))
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Edit Course')
    expect(button).not.toHaveAttribute('title') // so the browser draws none of its own
    await userEvent.hover(screen.getByText('elsewhere'))
    await waitFor(() => expect(button).toHaveAttribute('title', 'Edit Course'))
  })
})
