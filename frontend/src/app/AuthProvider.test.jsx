import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import App from './App.jsx'
import { AuthProvider } from './AuthProvider.jsx'
import SalesPage from '../features/sales/SalesPage.jsx'

// A stand-in for the Supabase client with just the calls the AuthProvider makes.
function fakeClient({ session = null, profile = null, signInError = null, signInStatus = 400 } = {}) {
  let listener = null
  const client = {
    auth: {
      getSession: async () => ({ data: { session } }),
      onAuthStateChange: (callback) => {
        listener = callback
        return { data: { subscription: { unsubscribe() {} } } }
      },
      signInWithPassword: async () => {
        if (signInError) return { error: { message: signInError, status: signInStatus } }
        session = { user: { id: 'user-1' } }
        listener?.('SIGNED_IN', session)
        return { error: null }
      },
      signOut: async () => {
        session = null
        listener?.('SIGNED_OUT', null)
        return { error: null }
      },
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile, error: null }) }) }) }),
  }
  return client
}

function renderApp(client, path = '/products', idleMs) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider client={client} idleMs={idleMs}>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  )
}

describe('sign-in (database mode)', () => {
  it('shows the sign-in form until the user signs in', async () => {
    renderApp(fakeClient())
    expect(await screen.findByRole('form', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
  })

  it('explains a wrong password', async () => {
    renderApp(fakeClient({ signInError: 'Invalid login credentials' }))
    const form = await screen.findByRole('form', { name: 'Sign in' })
    fireEvent.change(within(form).getByLabelText('E-mail'), { target: { value: 'staff@example.com' } })
    fireEvent.change(within(form).getByLabelText('Password'), { target: { value: 'wrong' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Wrong e-mail or password.')).toBeInTheDocument()
  })

  it('opens the app after signing in and shows who is signed in', async () => {
    renderApp(fakeClient({ profile: { full_name: 'Test Staff', role: 'staff', is_active: true } }))
    const form = await screen.findByRole('form', { name: 'Sign in' })
    fireEvent.change(within(form).getByLabelText('E-mail'), { target: { value: 'staff@example.com' } })
    fireEvent.change(within(form).getByLabelText('Password'), { target: { value: 'right' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument()
    expect(screen.getByText('Staff')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })

  it('leaves the Owner-only pages out of the menu for Staff', async () => {
    renderApp(fakeClient({ profile: { full_name: 'Test Staff', role: 'staff', is_active: true } }))
    const form = await screen.findByRole('form', { name: 'Sign in' })
    fireEvent.change(within(form).getByLabelText('E-mail'), { target: { value: 'staff@example.com' } })
    fireEvent.change(within(form).getByLabelText('Password'), { target: { value: 'right' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Sign in' }))
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Reports' })).toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: 'Trends' })).not.toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: 'Audit log' })).not.toBeInTheDocument()
  })

  it('shows the Owner-only pages in the menu to the Owner', async () => {
    renderApp(fakeClient({ profile: { full_name: 'Test Owner', role: 'owner', is_active: true } }))
    const form = await screen.findByRole('form', { name: 'Sign in' })
    fireEvent.change(within(form).getByLabelText('E-mail'), { target: { value: 'owner@example.com' } })
    fireEvent.change(within(form).getByLabelText('Password'), { target: { value: 'right' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Sign in' }))
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Trends' })).toBeInTheDocument()
    expect(within(nav).getByRole('link', { name: 'Audit log' })).toBeInTheDocument()
  })

  it('explains when Supabase limits repeated sign-in attempts (NFR-4)', async () => {
    renderApp(fakeClient({ signInError: 'Request rate limit reached', signInStatus: 429 }))
    const form = await screen.findByRole('form', { name: 'Sign in' })
    fireEvent.change(within(form).getByLabelText('E-mail'), { target: { value: 'staff@example.com' } })
    fireEvent.change(within(form).getByLabelText('Password'), { target: { value: 'guess' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Sign in' }))
    expect(
      await screen.findByText('Too many sign-in attempts from this network. Wait 5 minutes, then try again.'),
    ).toBeInTheDocument()
  })

  it('explains when a deactivated account tries to sign in', async () => {
    renderApp(fakeClient({ signInError: 'User is banned' }))
    const form = await screen.findByRole('form', { name: 'Sign in' })
    fireEvent.change(within(form).getByLabelText('E-mail'), { target: { value: 'former@example.com' } })
    fireEvent.change(within(form).getByLabelText('Password'), { target: { value: 'right-password' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('This account is deactivated. Ask the Owner to reactivate it.')).toBeInTheDocument()
  })

  it('signs an idle user out and says why (NFR-4)', async () => {
    const client = fakeClient({
      session: { user: { id: 'user-1' } },
      profile: { full_name: 'Test Staff', role: 'staff', is_active: true },
    })
    // A short idle period so the test runs quickly; the app uses IDLE_MINUTES.
    renderApp(client, '/products', 300)
    expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument()
    expect(
      await screen.findByText('You were signed out after 1 minute without activity.', {}, { timeout: 3000 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('blocks a deactivated account', async () => {
    renderApp(fakeClient({ session: { user: { id: 'user-2' } }, profile: { full_name: 'Old', role: 'staff', is_active: false } }))
    expect(await screen.findByRole('heading', { name: 'No access' })).toBeInTheDocument()
  })

  it('hides the Void button from Staff', async () => {
    render(
      <AuthProvider client={fakeClient({ session: { user: { id: 'user-1' } }, profile: { full_name: 'S', role: 'staff', is_active: true } })}>
        <SalesPage />
      </AuthProvider>,
    )
    await screen.findByText('S-2026-000001')
    expect(screen.queryByRole('button', { name: /^Void / })).not.toBeInTheDocument()
  })
})
