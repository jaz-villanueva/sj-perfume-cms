import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import RestockList from './RestockList.jsx'

describe('Restock list on the dashboard', () => {
  it('shows the products to restock soon, as a suggestion only', async () => {
    render(<RestockList />)
    expect(screen.getByRole('heading', { name: 'Restock list' })).toBeTruthy()
    expect(screen.getByText('Only a suggestion. The owner decides.')).toBeTruthy()

    // In the sample forecast, these two products will run out before the next delivery.
    expect(await screen.findByText('Vanilla Musk Eau de Parfum')).toBeTruthy()
    expect(screen.getByText('Oud Noir Extrait')).toBeTruthy()
    expect(screen.getAllByText('Restock soon')).toHaveLength(2)
  })
})
