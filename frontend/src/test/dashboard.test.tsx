import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { ROUTES } from '../api/paths'
import { renderApp } from './renderApp'
import { ALL_PRIVILEGES, LEARNER_PRIVILEGES, me, server, url } from './server'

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

describe('an employee\'s home page', () => {
  it('shows the graphs, at zero, to an employee who has no courses yet', async () => {
    server.use(
      http.get(url(ROUTES.AUTH_ME), () => HttpResponse.json({ ...me(), role: 'employee', privileges: LEARNER_PRIVILEGES })),
      http.get(url('/lms/my/learning'), () => HttpResponse.json({ items: [], stats: { enrolled: 0, inProgress: 0, completed: 0, expired: 0, hoursCompleted: 0 } })),
    )
    const { restore } = await renderApp('/', LEARNER_PRIVILEGES)
    for (const graph of ['Course Status', 'Courses by Category', 'Course Calendar', 'My Courses', /^Learning Activity/]) expect(await screen.findByRole('heading', { name: graph })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /^My Overview/ })).toBeInTheDocument()
    expect(screen.getAllByText('No courses in this period.')).toHaveLength(2)
    restore()
  })

  it('has the top bar instead of the sidebar, and welcomes them with the next course, graphs and what needs attention', async () => {
    server.use(http.get(url(ROUTES.AUTH_ME), () => HttpResponse.json({ ...me(), role: 'employee', privileges: LEARNER_PRIVILEGES })))
    const { restore } = await renderApp('/', LEARNER_PRIVILEGES)
    expect(await screen.findByRole('link', { name: 'View details' })).toBeInTheDocument() // the next course
    // the course card moves on by itself; its dots pick a slide too
    const card = screen.getByRole('region', { name: 'Courses for you' })
    await waitFor(() => expect(within(card).getAllByRole('button').length).toBeGreaterThan(1))
    fireEvent.click(within(card).getAllByRole('button')[1])
    expect(within(card).queryByText('Next up')).not.toBeInTheDocument()
    for (const graph of ['Course Calendar', 'My Courses', 'Course Status', 'Courses by Category', /^Learning Activity/]) expect(screen.getByRole('heading', { name: graph })).toBeInTheDocument()
    // a shorter period leaves out the course that ended long ago
    fireEvent.click(screen.getByText('2 Months'))
    expect(screen.queryByRole('button', { name: /^Workplace Safety \(2025\)/ })).not.toBeInTheDocument()
    // own dates: the picker appears with the Custom choice
    fireEvent.click(screen.getByText('Custom'))
    expect(document.querySelector('.ant-picker-range')).toBeInTheDocument()
    fireEvent.click(screen.getByText('All'))
    // picking a course in the table shows the day it was assigned, with the course beside the calendar
    fireEvent.click(screen.getByRole('button', { name: /^Workplace Safety, assigned 1 Oct 2026/ }))
    expect(screen.getByRole('heading', { name: 'Thursday, 1 October' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '1 October, Assigned' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.querySelector('.lms-topnav')).toBeInTheDocument()
    expect(document.querySelector('.lms-sidebar')).not.toBeInTheDocument()
    expect(screen.queryByText('Quick Access')).not.toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /^Start / })[0].getAttribute('href')).toMatch(/^\/my-learning\/\d+\/learn\?from=not_started$/)
    expect(screen.getAllByRole('link', { name: /^Submit Feedback for / })[0].getAttribute('href')).toMatch(/^\/my-learning\/\d+\/feedback$/)
    // the numbers and the donut's legend lead into My Learning
    expect(document.querySelector('a[href="/my-learning?tab=expired"]')).toBeInTheDocument()
    restore()
  })
})
