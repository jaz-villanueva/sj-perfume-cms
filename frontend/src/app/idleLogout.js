// Idle logout (NFR-4). Signs the user out after a period with no activity in any open tab.
//
// Supabase's own inactivity timeout is a paid-plan feature, so the browser does it. Activity
// is shared between tabs through localStorage, so working in one tab keeps the others signed
// in. A laptop that wakes from sleep is checked as soon as the tab is visible again.

const DEFAULT_MINUTES = 30
const STORAGE_KEY = 'sjpt.lastActivity'
// localStorage is written at most this often while the user is active.
const WRITE_EVERY_MS = 5000

export const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll']

export function readMinutes(value, fallback = DEFAULT_MINUTES) {
  const minutes = Number(value)
  return Number.isFinite(minutes) && minutes > 0 ? minutes : fallback
}

// Minutes without activity before sign-out. Set VITE_IDLE_TIMEOUT_MINUTES to change it.
export const IDLE_MINUTES = readMinutes(import.meta.env.VITE_IDLE_TIMEOUT_MINUTES)

export function idleNotice(minutes = IDLE_MINUTES) {
  const shown = Math.max(1, Math.round(minutes))
  return `You were signed out after ${shown} ${shown === 1 ? 'minute' : 'minutes'} without activity.`
}

// Browser storage can be missing or throw (private mode, blocked storage); then each tab
// keeps its own time.
export function browserStorage(key = STORAGE_KEY) {
  return {
    get() {
      try {
        return Number(window.localStorage.getItem(key)) || 0
      } catch {
        return 0
      }
    },
    set(value) {
      try {
        window.localStorage.setItem(key, String(value))
      } catch {
        // Ignore: this tab still tracks its own activity.
      }
    },
  }
}

// Starts watching for activity and calls onIdle once after timeoutMs without any.
// Returns a function that stops watching.
export function watchIdle({
  timeoutMs,
  onIdle,
  target = window,
  doc = document,
  storage = browserStorage(),
  now = () => Date.now(),
}) {
  let lastLocal = now()
  let lastWrite = 0
  let timer = null
  let stopped = false

  storage.set(lastLocal)
  lastWrite = lastLocal

  const lastSeen = () => Math.max(lastLocal, storage.get())

  function schedule() {
    clearTimeout(timer)
    timer = setTimeout(check, Math.max(0, lastSeen() + timeoutMs - now()))
  }

  function check() {
    if (stopped) return
    if (now() - lastSeen() >= timeoutMs) {
      stop()
      onIdle()
    } else {
      schedule()
    }
  }

  // Cheap on purpose: it only records the time. The timer looks at it when it fires.
  function onActivity() {
    lastLocal = now()
    if (lastLocal - lastWrite >= WRITE_EVERY_MS) {
      storage.set(lastLocal)
      lastWrite = lastLocal
    }
  }

  function onVisibility() {
    if (doc.visibilityState === 'visible') check()
  }

  function stop() {
    if (stopped) return
    stopped = true
    clearTimeout(timer)
    for (const name of ACTIVITY_EVENTS) target.removeEventListener(name, onActivity)
    doc.removeEventListener('visibilitychange', onVisibility)
  }

  for (const name of ACTIVITY_EVENTS) target.addEventListener(name, onActivity, { passive: true })
  doc.addEventListener('visibilitychange', onVisibility)
  schedule()

  return stop
}
