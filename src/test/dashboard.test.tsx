import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { renderApp } from './renderApp'
import { ALL_PRIVILEGES, LEARNER_PRIVILEGES, server } from './server'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('dashboard looks like the source LMS welcome page', () => {
  it('greets the user and shows a quick-access card for every area the role can open', async () => {
    const { restore } = await renderApp('/', ALL_PRIVILEGES)
    expect(await screen.findByRole('heading', { name: 'Welcome, Test User' })).toBeInTheDocument()
    expect(await screen.findByText('Quick Access')).toBeInTheDocument() // the page chunk is lazy
    for (const card of ['My Learning', 'Course Schedule', 'Course Content', 'Reports']) {
      expect(screen.getByText(card, { selector: '.qa-title' }), card).toBeInTheDocument()
    }
    restore()
  })

  it('a learner only gets the cards they may open and the pending training feedback', async () => {
    const { restore } = await renderApp('/', LEARNER_PRIVILEGES)
    expect(await screen.findByText('My Learning', { selector: '.qa-title' })).toBeInTheDocument()
    expect(screen.queryByText('Course Schedule', { selector: '.qa-title' })).not.toBeInTheDocument()
    expect(screen.queryByText('Reports', { selector: '.qa-title' })).not.toBeInTheDocument()
    expect(await screen.findByText('Pending Training Feedback')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Submit Feedback' }).getAttribute('href')).toMatch(/^\/my-learning\/\d+\/feedback$/)
    // an enrolled course that was never started is pending as well
    expect(await screen.findByText('Pending Courses')).toBeInTheDocument()
    expect(screen.getAllByText('Not Started').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: 'Start Course' })[0].getAttribute('href')).toMatch(/^\/my-learning\/\d+\/learn\?from=not_started$/)
    restore()
  })
})
