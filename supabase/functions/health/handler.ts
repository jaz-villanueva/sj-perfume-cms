// health: a public check for the uptime monitor (NFR-8). It answers 200 when the database can serve the
// public catalog, the same read the catalog page makes, and 503 when it cannot.
//
// It uses only the publishable (anon) key, so it holds no secrets and shows no records. It needs no sign-in,
// so the function is deployed with verify_jwt = false (supabase/config.toml).
//
// Request:  GET, no body
// Response: 200 { status: "ok", checkedAt } or 503 { status: "down", reason }
//
// This file has no Deno-only code so it can be tested with Node (handler.test.ts).

export interface HealthConfig {
  fetch: (input: string, init?: RequestInit) => Promise<Response>
  baseUrl: string // the project URL, for example https://<project-ref>.supabase.co
  anonKey: string // the publishable (anon) key
  now: () => Date
  timeoutMs?: number // default 5000
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })

export async function handle(req: Request, config: HealthConfig): Promise<Response> {
  if (req.method !== 'GET') {
    return json(405, { status: 'error', reason: 'Use GET.' })
  }

  const url = `${config.baseUrl}/rest/v1/public_catalog?select=id&limit=1`
  try {
    const res = await config.fetch(url, {
      headers: { apikey: config.anonKey, Authorization: `Bearer ${config.anonKey}` },
      signal: AbortSignal.timeout(config.timeoutMs ?? 5000),
    })
    if (res.ok) {
      return json(200, { status: 'ok', checkedAt: config.now().toISOString() })
    }
    return json(503, { status: 'down', reason: `The database answered with status ${res.status}.` })
  } catch {
    return json(503, { status: 'down', reason: 'The database did not answer in time.' })
  }
}
