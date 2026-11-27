import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import ImportsPage from './ImportsPage.jsx'

// Synthetic fixtures only. SKUs and names do not match any real product.
const VALID_PRODUCTS = [
  'sku,name,brand,scent_family,size_ml,retail_price,reseller_price,reorder_level,description',
  'TEST-101,Synthetic Bloom,Test Brand,Floral,50,850.00,600.00,5,Synthetic row one',
  'TEST-102,Synthetic Woods,Test Brand,Woody,100,1200.00,900.00,3,',
].join('\n')

const PARTLY_INVALID_PRODUCTS = [
  'sku,name,brand,scent_family,size_ml,retail_price,reseller_price,reorder_level,description',
  'TEST-101,Synthetic Bloom,Test Brand,Floral,50,850.00,600.00,5,',
  'TEST-102,,Test Brand,Woody,100,1200.00,900.00,3,',
].join('\n')

function chooseFile(text, name = 'products.csv') {
  const input = screen.getByLabelText('CSV file')
  fireEvent.change(input, { target: { files: [new File([text], name, { type: 'text/csv' })] } })
}

// The value shown next to a label in the reconciliation table.
const figure = (table, label) => within(table).getByText(label).nextElementSibling.textContent

describe('Data import page', () => {
  it('offers the products template as a download, and the customers template after switching', async () => {
    render(<ImportsPage />)
    const link = screen.getByRole('link', { name: /download products template/i })
    expect(link).toHaveAttribute('download', 'sj-products-template.csv')
    const decoded = decodeURIComponent(link.getAttribute('href').slice(link.getAttribute('href').indexOf(',') + 1))
    expect(decoded).toBe('﻿sku,name,brand,scent_family,size_ml,retail_price,reseller_price,reorder_level,description\r\n')

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'customers' } })
    expect(screen.getByRole('link', { name: /download customers template/i })).toHaveAttribute(
      'download',
      'sj-customers-template.csv',
    )
  })

  it('shows a valid summary for a valid sample file, and keeps commit disabled', async () => {
    render(<ImportsPage />)
    chooseFile(VALID_PRODUCTS)

    const summary = await screen.findByRole('table', { name: 'Reconciliation summary' })
    expect(figure(summary, 'Rows read')).toBe('2')
    expect(figure(summary, 'Valid')).toBe('2')
    expect(figure(summary, 'Invalid')).toBe('0')
    expect(figure(summary, 'Duplicate within file')).toBe('0')
    expect(screen.queryByRole('link', { name: /download error report/i })).not.toBeInTheDocument()
    expect(screen.getByText('No errors to report.')).toBeInTheDocument()

    expect(screen.getByRole('button', { name: /commit valid rows/i })).toBeDisabled()
    expect(screen.getByText(/needs a database write path, which is not built yet/i)).toBeInTheDocument()
  })

  it('marks the invalid row, counts it, and offers the error report', async () => {
    render(<ImportsPage />)
    chooseFile(PARTLY_INVALID_PRODUCTS)

    const summary = await screen.findByRole('table', { name: 'Reconciliation summary' })
    expect(figure(summary, 'Valid')).toBe('1')
    expect(figure(summary, 'Invalid')).toBe('1')

    const preview = screen.getByRole('table', { name: 'Row preview' })
    expect(within(preview).getByText('name is required.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /download error report \(1 row\)/i })).toHaveAttribute(
      'download',
      'products-import-errors.csv',
    )
    expect(screen.getByRole('button', { name: /commit valid rows/i })).toBeDisabled()
  })

  it('blocks a file whose header is missing a required column', async () => {
    render(<ImportsPage />)
    chooseFile('sku,name,brand,scent_family,size_ml,reseller_price,reorder_level\nTEST-101,Synthetic Bloom,Test Brand,Floral,50,600.00,5')

    expect(await screen.findByText(/missing required columns: retail_price/i)).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: 'Reconciliation summary' })).not.toBeInTheDocument()
  })

  it('refuses a file that is not a CSV', async () => {
    render(<ImportsPage />)
    fireEvent.change(screen.getByLabelText('CSV file'), { target: { files: [new File(['x'], 'products.xlsx')] } })
    expect(await screen.findByText('Choose a .csv file.')).toBeInTheDocument()
  })
})
