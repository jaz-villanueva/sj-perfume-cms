import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AuthContext, SAMPLE_AUTH } from '../../app/auth.js'
import DashboardPage from './DashboardPage.jsx'

// The role is provided the same way as in the other feature tests.
const renderAs = (role) =>
  render(
    <AuthContext.Provider value={{ ...SAMPLE_AUTH, isSample: false, role, fullName: 'Test user', signIn: async () => {}, signOut: async () => {} }}>
      <DashboardPage />
    </AuthContext.Provider>,
  )

describe('Dashboard by role', () => {
  it('shows the money figures to the Owner', async () => {
    renderAs('owner')
    await screen.findByRole('heading', { name: 'Best sellers' })

    expect(screen.getByText('Average sale')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Sales each day' })).toBeTruthy()
    expect(screen.getByText('Money in each day')).toBeTruthy()
    expect(document.body.textContent).toMatch('₱')
  })

  it('hides every money figure from Staff but keeps the counts and stock', async () => {
    renderAs('staff')
    await screen.findByRole('heading', { name: 'Best sellers' })

    // Tiles and the daily money chart are not shown.
    expect(screen.queryByText('Average sale')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Sales each day' })).toBeNull()
    expect(screen.queryByText('Money in')).toBeNull()

    // Panels keep their counts, without the money columns.
    expect(screen.getByText('Bottles sold')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Where sales come from' })).toBeTruthy()
    expect(screen.getAllByText('Sales').length).toBeGreaterThan(0)
    expect(screen.queryByText('Amount')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Running low' })).toBeTruthy()

    // No peso amount appears anywhere on the page.
    expect(document.body.textContent).not.toMatch('₱')
  })

  it('treats a role that has not loaded yet as Staff', async () => {
    renderAs(null)
    await screen.findByRole('heading', { name: 'Best sellers' })

    expect(screen.queryByText('Average sale')).toBeNull()
    expect(document.body.textContent).not.toMatch('₱')
  })
})
