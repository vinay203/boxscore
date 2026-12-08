interface WakeLockSentinelLike {
  release(): Promise<void> | void
}

export interface WakeLockEnvironment {
  request?: (type: 'screen') => Promise<WakeLockSentinelLike>
  isVisible: () => boolean
  onVisibilityChange: (listener: () => void) => () => void
}

function browserEnvironment(): WakeLockEnvironment {
  const wakeLock = typeof navigator === 'undefined'
    ? undefined
    : (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> } }).wakeLock
  return {
    request: wakeLock?.request.bind(wakeLock),
    isVisible: () => typeof document !== 'undefined' && document.visibilityState === 'visible',
    onVisibilityChange: (listener) => {
      if (typeof document === 'undefined') return () => undefined
      document.addEventListener('visibilitychange', listener)
      return () => document.removeEventListener('visibilitychange', listener)
    },
  }
}

export function createWakeLockController(env: WakeLockEnvironment = browserEnvironment()): { setActive(active: boolean): void; dispose(): void } {
  let active = false
  let disposed = false
  let requesting = false
  let sentinel: WakeLockSentinelLike | null = null

  const release = () => {
    const current = sentinel
    sentinel = null
    if (current) {
      try { void Promise.resolve(current.release()).catch(() => undefined) } catch { /* Unsupported or already released. */ }
    }
  }
  const acquire = async () => {
    if (!active || disposed || requesting || sentinel || !env.request || !env.isVisible()) return
    requesting = true
    try {
      const acquired = await env.request('screen')
      if (!active || disposed || !env.isVisible()) {
        try { void Promise.resolve(acquired.release()).catch(() => undefined) } catch { /* Swallow release errors. */ }
      } else {
        sentinel = acquired
      }
    } catch { /* Wake Lock is an optional browser capability. */ }
    finally { requesting = false }
  }
  const unsubscribe = env.onVisibilityChange(() => {
    if (env.isVisible()) void acquire()
    else release()
  })

  return {
    setActive(value) {
      if (disposed || active === value) return
      active = value
      if (active) void acquire()
      else release()
    },
    dispose() {
      if (disposed) return
      disposed = true
      active = false
      unsubscribe()
      release()
    },
  }
}
