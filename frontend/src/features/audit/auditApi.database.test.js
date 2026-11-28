import { describe, expect, it, vi } from 'vitest'

// The database query behind "Show older entries": newest first, 100 at a time, and only
// entries older than the last one shown (IF-13 edge).
const calls = []
function query() {
  const q = {
    then: (resolve) => resolve({ data: [], error: null }),
  }
  for (const name of ['select', 'order', 'limit', 'eq', 'in', 'gte', 'lt']) {
    q[name] = (...args) => {
      calls.push([name, ...args])
      return q
    }
  }
  return q
}
vi.mock('../../lib/supabase.js', () => ({ supabase: { from: (table) => (calls.push(['from', table]), query()) } }))

const { auditApi, PAGE_SIZE } = await import('./auditApi.js')

describe('auditApi in database mode', () => {
  it('asks for the next page by id, newest first', async () => {
    calls.length = 0
    await auditApi.listEntries({}, 51)
    expect(calls).toEqual([
      ['from', 'audit_log'],
      ['select', '*'],
      ['order', 'id', { ascending: false }],
      ['limit', PAGE_SIZE],
      ['lt', 'id', 51],
    ])
    expect(PAGE_SIZE).toBe(100)
  })

  it('asks for the first page with no cursor', async () => {
    calls.length = 0
    await auditApi.listEntries({})
    expect(calls.some(([name, col]) => name === 'lt' && col === 'id')).toBe(false)
  })
})
