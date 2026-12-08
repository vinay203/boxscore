import type { LiveSnapshot } from './snapshot'
import { parseLiveHash } from './link'

export function describeUpdated(updatedAt: string, now: Date): string {
  const timestamp = new Date(updatedAt).getTime()
  if (!Number.isFinite(timestamp) || !Number.isFinite(now.getTime())) return 'unknown'
  const seconds = Math.max(0, Math.floor((now.getTime() - timestamp) / 1000))
  if (seconds < 5) return 'just now'
  if (seconds < 60) return `${seconds} s ago`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  return `over ${Math.floor(minutes / 60)} h ago`
}

export function friendlyLiveError(message: string): string {
  if (message === 'Live sharing is not configured') return 'Live sharing is not set up yet. See the Live link section of the README.'
  if (message === 'Network error') return 'No connection. Check your internet and try again.'
  if (message === 'Wrong token' || message === 'Not found') return 'This live link has expired. Start a new one.'
  return message
}

export interface ViewerModel {
  title: string
  subtitle: string
  statusLabel: 'LIVE' | 'INNINGS BREAK' | 'FINAL'
  battingLine: string
  oversLine: string
  rateLine: string
  firstInningsLine: string
  batters: string[]
  bowlerLine: string
  thisOver: string[]
  recent: string[]
  result: string
  freeHit: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown): string { return typeof value === 'string' ? value : '' }
function number(value: unknown): number | null { return typeof value === 'number' && Number.isFinite(value) ? value : null }
function rate(value: unknown): string { const parsed = number(value); return parsed === null ? '-' : parsed.toFixed(2) }

export function getViewerModel(snapshot: LiveSnapshot): ViewerModel {
  const empty: ViewerModel = {
    title: '', subtitle: '', statusLabel: 'LIVE', battingLine: '', oversLine: '', rateLine: '',
    firstInningsLine: '', batters: [], bowlerLine: '', thisOver: [], recent: [], result: '', freeHit: false,
  }
  try {
    if (!isRecord(snapshot)) return empty
    const score: Record<string, unknown> = isRecord(snapshot.score) ? snapshot.score : {}
    const details: Record<string, unknown> = isRecord(snapshot.details) ? snapshot.details : {}
    const first = isRecord(snapshot.firstInnings) ? snapshot.firstInnings : null
    const battingTeam = text(snapshot.battingTeamName)
    const runs = number(score.runs)
    const wickets = number(score.wickets)
    const overs = text(score.oversDisplay)
    const inningsIndex = number(snapshot.inningsIndex)
    const statusLabel = snapshot.status === 'complete' ? 'FINAL' : snapshot.status === 'innings_break' ? 'INNINGS BREAK' : 'LIVE'
    const batters = Array.isArray(snapshot.batters) ? snapshot.batters.flatMap((batter) => {
      if (!isRecord(batter) || typeof batter.name !== 'string' || !batter.name) return []
      const batterRuns = number(batter.runs)
      const balls = number(batter.balls)
      return [`${batter.name}${batter.onStrike === true ? '*' : ''} ${batterRuns ?? 0} (${balls ?? 0})`]
    }) : []
    const bowler = isRecord(snapshot.bowler) ? snapshot.bowler : null
    const bowlerName = text(bowler?.name)
    const bowlerLine = bowlerName
      ? `${bowlerName} ${text(bowler?.overs) || '0.0'}-${number(bowler?.runs) ?? 0}-${number(bowler?.wickets) ?? 0}`
      : ''
    const firstRuns = number(first?.runs)
    const firstWickets = number(first?.wickets)
    const firstOvers = text(first?.oversDisplay)
    const firstInningsLine = first && text(first.teamName)
      ? `${text(first.teamName)} ${firstRuns ?? 0}/${firstWickets ?? 0}${firstOvers ? ` (${firstOvers} ov)` : ''}`
      : ''
    let rateLine = ''
    if (inningsIndex === 1 || first) {
      const need = number(score.needRuns)
      const ballsLeft = number(score.ballsLeft)
      rateLine = `Need ${need ?? '-'} off ${ballsLeft ?? '-'} - RRR ${rate(score.rrr)} - CRR ${rate(score.crr)}`
    } else if (number(score.crr) !== null || number(score.projected) !== null || battingTeam) {
      rateLine = `CRR ${rate(score.crr)} - Projected ${number(score.projected) ?? '-'}`
    }
    const arrays = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
    return {
      title: text(snapshot.title),
      subtitle: [text(details.playedOn), text(details.venue)].filter(Boolean).join(' - '),
      statusLabel,
      battingLine: battingTeam && runs !== null && wickets !== null ? `${battingTeam} ${runs}/${wickets}` : '',
      oversLine: overs ? `${overs} ov` : '',
      rateLine,
      firstInningsLine,
      batters,
      bowlerLine,
      thisOver: arrays(snapshot.thisOver),
      recent: arrays(snapshot.recent),
      result: text(snapshot.result),
      freeHit: snapshot.freeHit === true,
    }
  } catch { return empty }
}

export function getLiveIdFromLocation(hash: string): string | null {
  try { return parseLiveHash(hash) } catch { return null }
}

export interface PollerOptions {
  fetchOnce: () => Promise<{ ok: boolean; notFound?: boolean }>
  intervalMs: number
  isVisible: () => boolean
  setTimeout?: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>
  clearTimeout?: (timer: ReturnType<typeof setTimeout>) => void
  onVisibilityChange: (listener: () => void) => () => void
}

export function createPoller(options: PollerOptions): { start(): void; stop(): void } {
  const setTimer = options.setTimeout ?? globalThis.setTimeout.bind(globalThis)
  const clearTimer = options.clearTimeout ?? globalThis.clearTimeout.bind(globalThis)
  let running = false
  let fetching = false
  let visibilityFetchPending = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let unsubscribe: (() => void) | undefined

  const clear = () => { if (timer !== undefined) clearTimer(timer); timer = undefined }
  const schedule = () => {
    if (!running) return
    clear()
    timer = setTimer(() => {
      timer = undefined
      if (options.isVisible()) void fetchNow()
      else schedule()
    }, options.intervalMs)
  }
  const fetchNow = async () => {
    if (!running || fetching) return
    fetching = true
    let notFound = false
    try { notFound = (await options.fetchOnce()).notFound === true } catch { /* retry on the next interval */ }
    fetching = false
    if (notFound) { stop(); return }
    if (!running) return
    if (visibilityFetchPending && options.isVisible()) {
      visibilityFetchPending = false
      clear()
      void fetchNow()
    } else {
      visibilityFetchPending = false
      schedule()
    }
  }
  const onVisibility = () => {
    if (!running || !options.isVisible()) return
    if (fetching) { visibilityFetchPending = true; return }
    clear()
    void fetchNow()
  }
  const stop = () => {
    if (!running) return
    running = false
    clear()
    unsubscribe?.()
    unsubscribe = undefined
    visibilityFetchPending = false
  }
  return {
    start() {
      if (running) return
      running = true
      unsubscribe = options.onVisibilityChange(onVisibility)
      void fetchNow()
    },
    stop,
  }
}
