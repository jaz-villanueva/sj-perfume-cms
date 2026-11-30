import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../../app/auth.js'
import MessagesPage from './MessagesPage.jsx'
import { messagesApi } from './messagesApi.js'

vi.mock('./messagesApi.js', () => ({
  messagesApi: { isSample: false, listMessages: vi.fn(), markRead: vi.fn() },
}))

const INBOX = [
  {
    id: 7,
    kind: 'feedback',
    name: 'Ana Reyes',
    mobile: '09171234567',
    email: '',
    message: 'The bottles look lovely.',
    createdAt: '2026-11-28T03:00:00Z',
    readAt: null,
  },
  {
    id: 8,
    kind: 'contact',
    name: 'Ben Cruz',
    mobile: '',
    email: 'ben@example.com',
    message: 'Is the Oud Noir in stock?',
    createdAt: '2026-11-27T09:30:00Z',
    readAt: '2026-11-28T01:00:00Z',
  },
]

function renderAs(role) {
  return render(
    <AuthContext.Provider value={{ role, isSample: false, user: null, fullName: '', signIn: async () => {}, signOut: async () => {} }}>
      <MessagesPage />
    </AuthContext.Provider>,
  )
}

describe('Messages page', () => {
  beforeEach(() => {
    messagesApi.listMessages.mockReset()
    messagesApi.markRead.mockReset()
  })

  it('tells Staff that only the Owner can read the messages, and loads nothing', () => {
    renderAs('staff')
    expect(screen.getByText('Only the Owner can read messages from the Catalog.')).toBeTruthy()
    expect(messagesApi.listMessages).not.toHaveBeenCalled()
  })

  it('lists the newest messages for the Owner, with new and read marks', async () => {
    messagesApi.listMessages.mockResolvedValueOnce(INBOX)
    renderAs('owner')

    const first = (await screen.findByText('Ana Reyes')).closest('li')
    expect(within(first).getByText('New')).toBeTruthy()
    expect(within(first).getByText('0917 123 4567')).toBeTruthy()
    expect(within(first).getByText('The bottles look lovely.')).toBeTruthy()

    const second = screen.getByText('Ben Cruz').closest('li')
    expect(within(second).getByText('Read')).toBeTruthy()
    expect(within(second).queryByRole('button', { name: 'Mark as read' })).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('1 new')
  })

  it('marks a message as read', async () => {
    messagesApi.listMessages.mockResolvedValueOnce(INBOX)
    messagesApi.markRead.mockResolvedValueOnce('2026-11-30T02:00:00.000Z')
    renderAs('owner')

    const first = (await screen.findByText('Ana Reyes')).closest('li')
    fireEvent.click(within(first).getByRole('button', { name: 'Mark as read' }))

    expect(messagesApi.markRead).toHaveBeenCalledWith(7)
    expect(await within(first).findByText('Read')).toBeTruthy()
    expect(screen.getByRole('status')).toHaveTextContent('Nothing new.')
  })
})
