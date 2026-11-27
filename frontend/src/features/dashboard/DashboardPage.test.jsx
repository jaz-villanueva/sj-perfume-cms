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
  it('shows the revenue figures to the Owner', async () => {
    renderAs('owner')
    await screen.findByRole('heading', { name: 'Top products' })

    expect(screen.getByText('Average sale')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Daily sales' })).toBeTruthy()
    expect(screen.getByText('Revenue in the period')).toBeTruthy()
    expect(document.body.textContent).toMatch('₱')
  })

  it('hides every money figure from Staff but keeps the counts and stock', async () => {
    renderAs('staff')
    await screen.findByRole('heading', { name: 'Top products' })

    // Tiles and the daily revenue chart are not shown.
    expect(screen.queryByText('Average sale')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Daily sales' })).toBeNull()
    expect(screen.queryByText('Revenue')).toBeNull()

    // Panels keep their counts, without the revenue columns or totals.
    expect(screen.getByText('Units sold')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Sales by channel' })).toBeTruthy()
    expect(screen.getByText('Sales in the period')).toBeTruthy()
    expect(screen.queryByText('Total')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Stock watch' })).toBeTruthy()

    // No peso amount appears anywhere on the page.
    expect(document.body.textContent).not.toMatch('₱')
  })

  it('treats a role that has not loaded yet as Staff', async () => {
    renderAs(null)
    await screen.findByRole('heading', { name: 'Top products' })

    expect(screen.queryByText('Average sale')).toBeNull()
    expect(document.body.textContent).not.toMatch('₱')
  })
})
