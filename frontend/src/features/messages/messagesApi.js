// Contact and feedback messages from the public Catalog (FR-12). Visitors send them through
// submit_catalog_message(); only the Owner reads them, and the database enforces that
// (supabase/drafts/catalog_messages.sql).
import { supabase } from '../../lib/supabase.js'

export const messagesApi = {
  isSample: !supabase,

  async sendMessage(record) {
    if (!supabase) throw new Error('Messages cannot be sent in sample mode.')
    const { error } = await supabase.rpc('submit_catalog_message', {
      p_kind: record.kind,
      p_name: record.name,
      p_mobile: record.mobile,
      p_email: record.email,
      p_message: record.message,
      p_consent: true,
    })
    if (error) {
      // PostgREST reports a missing function as PGRST202; Postgres reports it as 42883.
      if (error.code === 'PGRST202' || error.code === '42883') {
        throw new Error('Messages are not available yet. Please try again later.')
      }
      if (error.code === '53400') throw new Error(error.message)
      throw new Error('We could not send your message. Please try again.')
    }
  },

  async listMessages() {
    if (!supabase) return SAMPLE_MESSAGES
    const { data, error } = await supabase
      .from('catalog_messages')
      .select('id, kind, name, mobile, email, message, created_at, read_at')
      .order('created_at', { ascending: false })
    if (error) throw new Error(error.message)
    return (data ?? []).map((row) => ({
      id: row.id,
      kind: row.kind,
      name: row.name,
      mobile: row.mobile ?? '',
      email: row.email ?? '',
      message: row.message,
      createdAt: row.created_at,
      readAt: row.read_at,
    }))
  },

  // Returns the time it was marked read.
  async markRead(id) {
    const readAt = new Date().toISOString()
    if (!supabase) return readAt
    const { error } = await supabase
      .from('catalog_messages')
      .update({ read_at: readAt })
      .eq('id', id)
      .is('read_at', null)
    if (error) throw new Error(error.message)
    return readAt
  },
}

// Shown only without a database. Made-up people and messages, not client data.
const SAMPLE_MESSAGES = [
  {
    id: 1,
    kind: 'feedback',
    name: 'Sample visitor',
    mobile: '09170000001',
    email: '',
    message: 'Sample message: the bottles look lovely. Do you ship outside Metro Manila?',
    createdAt: '2026-11-28T03:00:00Z',
    readAt: null,
  },
  {
    id: 2,
    kind: 'contact',
    name: 'Sample visitor two',
    mobile: '',
    email: 'visitor@example.com',
    message: 'Sample message: is the Oud Noir in stock?',
    createdAt: '2026-11-27T09:30:00Z',
    readAt: '2026-11-28T01:00:00Z',
  },
]
