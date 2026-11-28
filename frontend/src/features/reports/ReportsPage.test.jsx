import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext, SAMPLE_AUTH } from '../../app/auth.js'
import { resetSampleSales, salesApi } from '../sales/salesApi.js'
import ReportsPage from './ReportsPage.jsx'

// The role is provided the same way as in the other feature tests.
const renderAs = (role) =>
  render(
    <AuthContext.Provider value={{ ...SAMPLE_AUTH, isSample: false, role, fullName: 'Test user', signIn: async () => {}, signOut: async () => {} }}>
      <ReportsPage />
    </AuthContext.Provider>,
  )

// The "Total" row of a report, found inside its own section.
const totalRow = (region) => within(region).getByText('Total').closest('tr')
// The text of each cell in a row, so assertions can check exact values.
const cellsOf = (row) => [...row.querySelectorAll('td, th')].map((cell) => cell.textContent)

beforeEach(() => {
  resetSampleSales()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Reports page', () => {
  it('shows every report to the Owner, with money in', async () => {
    renderAs('owner')
    // Sample sales: 850 + 7,600 + 700 = 9,150 over 3 sales and 18 bottles.
    const channels = await screen.findByRole('region', { name: 'Where sales came from' })
    expect(cellsOf(totalRow(channels))).toEqual(['Total', '3', '₱9,150.00'])

    const products = screen.getByRole('region', { name: 'Best sellers' })
    // The product cell also holds the SKU, so compare the number cells only.
    expect(cellsOf(within(products).getByText('Citrus Bloom Body Mist').closest('tr')).slice(1)).toEqual(['12', '₱3,500.00'])
    expect(cellsOf(totalRow(products))).toEqual(['Total', '18', '₱9,150.00'])

    const buyers = screen.getByRole('region', { name: 'Best customers' })
    expect(cellsOf(within(buyers).getByText('Scents by Mia').closest('tr'))).toEqual(['Scents by Mia', 'Reseller', '1', '₱7,600.00'])
    expect(cellsOf(totalRow(buyers))).toEqual(['Total', '', '3', '₱9,150.00'])

    expect(screen.getByRole('region', { name: 'Stock levels' })).toBeInTheDocument()
    expect(screen.getByLabelText('Show')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Download' })).toHaveLength(4)
  })

  it('shows Staff only the stock levels: no money, no customers, no sales read', async () => {
    const listSales = vi.spyOn(salesApi, 'listSales')
    renderAs('staff')
    const stock = await screen.findByRole('region', { name: 'Stock levels' })
    expect(within(stock).getByText('0 out of stock, 2 low stock, 1 normal')).toBeInTheDocument()

    expect(screen.queryByRole('region', { name: 'Where sales came from' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Best sellers' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Best customers' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Show')).not.toBeInTheDocument()
    expect(screen.queryByText(/₱/)).not.toBeInTheDocument()
    expect(screen.getByText('Sales and revenue reports are available to the Owner.')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Download' })).toHaveLength(1)
    expect(listSales).not.toHaveBeenCalled()
  })

  it('changes the sales reports when the period changes', async () => {
    // Fixed clock: Sat 24 Oct 2026, 3 PM. The sample sales are dated 14 to 16 Oct.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 24, 15))
    renderAs('owner')
    const channelsOf = () => screen.getByRole('region', { name: 'Where sales came from' })
    await waitFor(() => expect(totalRow(channelsOf())).toHaveTextContent('₱9,150.00'))

    fireEvent.change(screen.getByLabelText('Show'), { target: { value: '7' } })
    await waitFor(() => expect(totalRow(channelsOf())).toHaveTextContent('₱0.00'))
    expect(screen.getByText('No products sold in this period.')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Show'), { target: { value: '30' } })
    await waitFor(() => expect(totalRow(channelsOf())).toHaveTextContent('₱9,150.00'))
  })

  it('downloads a report as a CSV file', async () => {
    const createObjectURL = vi.fn(() => 'blob:report')
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }))
    renderAs('owner')
    const channels = await screen.findByRole('region', { name: 'Where sales came from' })
    fireEvent.click(within(channels).getByRole('button', { name: 'Download' }))
    expect(createObjectURL).toHaveBeenCalledOnce()
    const [blob] = createObjectURL.mock.calls[0]
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.type).toBe('text/csv;charset=utf-8')
  })
})
