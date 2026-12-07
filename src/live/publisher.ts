import { useMatchStore } from '../store/matchStore'

export interface PublisherDependencies {
  setTimeout?: typeof globalThis.setTimeout
  clearTimeout?: typeof globalThis.clearTimeout
  addEventListener?: (type: string, listener: () => void) => void
  removeEventListener?: (type: string, listener: () => void) => void
}

export function startLivePublisher(deps: PublisherDependencies = {}): () => void {
  const setTimer = deps.setTimeout ?? globalThis.setTimeout.bind(globalThis)
  const clearTimer = deps.clearTimeout ?? globalThis.clearTimeout.bind(globalThis)
  const addListener = deps.addEventListener ?? globalThis.addEventListener?.bind(globalThis)
  const removeListener = deps.removeEventListener ?? globalThis.removeEventListener?.bind(globalThis)
  let timer: ReturnType<typeof setTimeout> | undefined
  const publish = () => { timer = undefined; void useMatchStore.getState().publishLive() }
  const clear = () => { if (timer !== undefined) clearTimer(timer); timer = undefined }
  const schedule = () => {
    clear()
    timer = setTimer(publish, 1500)
  }
  const unsubscribe = useMatchStore.subscribe((state, previous) => {
    const changed = state.match !== previous.match || state.innings !== previous.innings || state.currentInningsIndex !== previous.currentInningsIndex || state.matchStatus !== previous.matchStatus
    if (!changed || !state.liveShare) return
    if (state.matchStatus === 'complete' && previous.matchStatus !== 'complete') {
      clear()
      publish()
    } else {
      schedule()
    }
  })
  if (useMatchStore.getState().liveShare) schedule()
  const onOnline = () => {
    if (useMatchStore.getState().liveShare) {
      clear()
      publish()
    }
  }
  addListener?.('online', onOnline)
  return () => {
    clear()
    unsubscribe()
    removeListener?.('online', onOnline)
  }
}
