import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AuthContext, SAMPLE_AUTH } from '../../app/auth.js'
import TrendsPage from './TrendsPage.jsx'

const renderAs = (role) =>
  render(
    <AuthContext.Provider value={{ ...SAMPLE_AUTH, isSample: false, role, fullName: 'Test user', signIn: async () => {}, signOut: async () => {} }}>
      <TrendsPage />
    </AuthContext.Provider>,
  )

describe('Sales over time page', () => {
  it('shows sales each week, each month, and one product, in plain words', async () => {
    renderAs('owner')
    expect(await screen.findByRole('heading', { name: 'Sales each week' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Sales each month' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'One product over time' })).toBeTruthy()
    expect(screen.getByText('Sample data. Not real sales.')).toBeTruthy()
  })

  it('shows Staff no sales charts and no peso amounts', async () => {
    renderAs('staff')
    expect(screen.getByText('Sales over time is for the Owner.')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Sales each week' })).toBeNull()
    expect(document.body.textContent).not.toMatch('₱')
  })
})
