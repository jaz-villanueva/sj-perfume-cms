import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

// "Show older entries" (IF-13 edge: cursor paging by beforeId). Staging has too few entries to
// show the button, so the page is tested here with 150 made-up entries.
const ENTRIES = Array.from({ length: 150 }, (_, i) => {
  const id = 150 - i
  return {
    id, createdAt: new Date(Date.UTC(2026, 10, 1) + id * 60_000).toISOString(),
    actorId: 'owner', actorRole: 'owner', action: 'insert', tableName: 'sales',
    recordId: String(id), recordLabel: `S-${id}`, oldData: null,
    newData: { channel: 'walk_in', total: 100, items: [] },
  }
})

const listEntries = vi.fn(async (filters, beforeId) =>
  ENTRIES.filter((e) => beforeId === null || e.id < beforeId).slice(0, 100),
)
vi.mock('./auditApi.js', () => ({
  PAGE_SIZE: 100,
  auditApi: {
    isSample: false,
    listActors: async () => [{ id: 'owner', fullName: 'Shop Owner' }],
    listEntries: (...args) => listEntries(...args),
  },
}))

const { default: AuditLogPage } = await import('./AuditLogPage.jsx')
const rows = () => screen.getAllByRole('row').slice(1)

describe('Audit log paging (IF-13)', () => {
  it('loads older entries after the last one shown, without repeats', async () => {
    render(<AuditLogPage />)
    expect(await screen.findByText('Sale S-150')).toBeInTheDocument()
    expect(rows()).toHaveLength(100)
    expect(screen.getByText('Sale S-51')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Show older entries' }))
    expect(await screen.findByText('Sale S-1')).toBeInTheDocument()
    expect(listEntries).toHaveBeenLastCalledWith(expect.anything(), 51)
    expect(rows()).toHaveLength(150)
    const labels = rows().map((r) => r.textContent.match(/Sale S-(\d+)/)[1])
    expect(new Set(labels).size).toBe(150)
    expect(labels.map(Number)).toEqual([...labels.map(Number)].sort((a, b) => b - a))

    // The second page was short, so there is nothing older to load.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Show older entries' })).not.toBeInTheDocument())
  })
})
