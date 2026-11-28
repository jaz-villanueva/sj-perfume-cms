// Tests for the health function, with a fake fetch (no network).
// Run from the repository root:  node --test supabase/functions/health/handler.test.ts
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { handle, type HealthConfig } from './handler.ts'

const NOW = new Date('2026-11-28T08:00:00Z')
const BASE = 'https://example.supabase.co'

function config(fetchImpl: HealthConfig['fetch'], timeoutMs = 50): HealthConfig {
  return { fetch: fetchImpl, baseUrl: BASE, anonKey: 'sb_publishable_test', now: () => NOW, timeoutMs }
}

const getRequest = () => new Request(`${BASE}/functions/v1/health`, { method: 'GET' })

describe('health', () => {
  it('answers 200 when the catalog read works, and reads the public catalog with the publishable key', async () => {
    let asked = ''
    let sentKey = ''
    const res = await handle(
      getRequest(),
      config(async (url, init) => {
        asked = url
        sentKey = (init?.headers as Record<string, string>).apikey
        return new Response('[]', { status: 200 })
      }),
    )
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { status: 'ok', checkedAt: NOW.toISOString() })
    assert.equal(asked, `${BASE}/rest/v1/public_catalog?select=id&limit=1`)
    assert.equal(sentKey, 'sb_publishable_test')
  })

  it('answers 503 when the database answers with an error status', async () => {
    const res = await handle(getRequest(), config(async () => new Response('{}', { status: 500 })))
    assert.equal(res.status, 503)
    const body = (await res.json()) as { status: string; reason: string }
    assert.equal(body.status, 'down')
    assert.match(body.reason, /500/)
  })

  it('answers 503 when the request fails', async () => {
    const res = await handle(
      getRequest(),
      config(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )
    assert.equal(res.status, 503)
    assert.equal(((await res.json()) as { status: string }).status, 'down')
  })

  it('answers 503 when the database does not answer within the time limit', async () => {
    const res = await handle(
      getRequest(),
      config(
        (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
          }),
        20,
      ),
    )
    assert.equal(res.status, 503)
    assert.match(((await res.json()) as { reason: string }).reason, /did not answer/)
  })

  it('refuses any method other than GET', async () => {
    const res = await handle(new Request(`${BASE}/functions/v1/health`, { method: 'POST' }), config(async () => new Response('[]')))
    assert.equal(res.status, 405)
  })
})
