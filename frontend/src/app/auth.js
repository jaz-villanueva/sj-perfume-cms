// Sign-in context shared by the app. The provider lives in AuthProvider.jsx.
import { createContext, useContext } from 'react'

export const AuthContext = createContext(null)

export const SAMPLE_AUTH = { status: 'signed-in', isSample: true, user: null, role: 'owner', fullName: 'Sample data', error: '' }

export const TOO_MANY_ATTEMPTS = 'Too many sign-in attempts from this network. Wait 5 minutes, then try again.'
export const ACCOUNT_DEACTIVATED = 'This account is deactivated. Ask the Owner to reactivate it.'

// The message the sign-in page shows for a Supabase Auth error. 429 means the rate limit on
// sign-in attempts from this network address was reached (NFR-4).
export function signInMessage(error) {
  if (error.status === 429 || error.code === 'over_request_rate_limit' || /rate limit/i.test(error.message ?? '')) {
    return TOO_MANY_ATTEMPTS
  }
  // Deactivating an account bans it in Supabase Auth, which answers "User is banned".
  if (error.code === 'user_banned' || /user is banned/i.test(error.message ?? '')) {
    return ACCOUNT_DEACTIVATED
  }
  return error.message === 'Invalid login credentials' ? 'Wrong e-mail or password.' : error.message
}

// Outside an AuthProvider (e.g. a feature test rendering one page) the app behaves as in
// sample mode: Owner, no sign-in.
export function useAuth() {
  return useContext(AuthContext) ?? { ...SAMPLE_AUTH, signIn: async () => {}, signOut: async () => {} }
}
