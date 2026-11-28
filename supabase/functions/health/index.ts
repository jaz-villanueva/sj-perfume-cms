// Edge Function entry point. The logic is in handler.ts.
import { handle } from './handler.ts'

// Supabase provides these to every Edge Function. The publishable (anon) key is public by design.
const baseUrl = Deno.env.get('SUPABASE_URL') ?? ''
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''

Deno.serve((req) => handle(req, { fetch: (input, init) => fetch(input, init), baseUrl, anonKey, now: () => new Date() }))
