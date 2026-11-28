import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { idleNotice, readMinutes, watchIdle } from './idleLogout.js'

const MINUTE = 60_000

// localStorage shared by "tabs" in these tests.
function sharedStorage() {
  let value = 0
  return { get: () => value, set: (v) => (value = v) }
}

describe('idle logout (NFR-4)', () => {
  let stop

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-26T10:00:00+08:00'))
  })

  afterEach(() => {
    stop?.()
    stop = undefined
    vi.useRealTimers()
  })

  it('signs out after the idle period', () => {
    const onIdle = vi.fn()
    stop = watchIdle({ timeoutMs: 30 * MINUTE, onIdle, storage: sharedStorage() })
    vi.advanceTimersByTime(29 * MINUTE)
    expect(onIdle).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1 * MINUTE)
    expect(onIdle).toHaveBeenCalledTimes(1)
  })

  it('keeps the user signed in while they are active', () => {
    const onIdle = vi.fn()
    stop = watchIdle({ timeoutMs: 30 * MINUTE, onIdle, storage: sharedStorage() })
    vi.advanceTimersByTime(25 * MINUTE)
    window.dispatchEvent(new Event('keydown'))
    vi.advanceTimersByTime(25 * MINUTE)
    expect(onIdle).not.toHaveBeenCalled()
    vi.advanceTimersByTime(5 * MINUTE)
    expect(onIdle).toHaveBeenCalledTimes(1)
  })

  it('counts activity in another tab', () => {
    const storage = sharedStorage()
    const onIdle = vi.fn()
    stop = watchIdle({ timeoutMs: 30 * MINUTE, onIdle, storage })
    vi.advanceTimersByTime(20 * MINUTE)
    storage.set(Date.now()) // the other tab writes its last activity
    vi.advanceTimersByTime(20 * MINUTE)
    expect(onIdle).not.toHaveBeenCalled()
    vi.advanceTimersByTime(10 * MINUTE)
    expect(onIdle).toHaveBeenCalledTimes(1)
  })

  it('signs out when a sleeping tab becomes visible again after the idle period', () => {
    const onIdle = vi.fn()
    stop = watchIdle({ timeoutMs: 30 * MINUTE, onIdle, storage: sharedStorage() })
    // The laptop sleeps: the clock moves but no timer runs.
    vi.setSystemTime(Date.now() + 45 * MINUTE)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(onIdle).toHaveBeenCalledTimes(1)
  })

  it('calls onIdle once, and not after it is stopped', () => {
    const onIdle = vi.fn()
    const stopNow = watchIdle({ timeoutMs: 30 * MINUTE, onIdle, storage: sharedStorage() })
    stopNow()
    vi.advanceTimersByTime(60 * MINUTE)
    expect(onIdle).not.toHaveBeenCalled()

    stop = watchIdle({ timeoutMs: 30 * MINUTE, onIdle, storage: sharedStorage() })
    vi.advanceTimersByTime(90 * MINUTE)
    expect(onIdle).toHaveBeenCalledTimes(1)
  })

  it('reads the idle period from the setting, with 30 minutes as the default', () => {
    expect(readMinutes('15')).toBe(15)
    expect(readMinutes(undefined)).toBe(30)
    expect(readMinutes('0')).toBe(30)
    expect(readMinutes('abc')).toBe(30)
    expect(idleNotice(30)).toBe('You were signed out after 30 minutes without activity.')
    expect(idleNotice(1)).toBe('You were signed out after 1 minute without activity.')
  })
})
