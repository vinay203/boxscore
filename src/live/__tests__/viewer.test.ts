import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPoller, describeUpdated, friendlyLiveError, getLiveIdFromLocation, getViewerModel } from '../viewer'
import { buildLiveSnapshot, type LiveSnapshot } from '../snapshot'
import { useMatchStore } from '../../store/matchStore'

const storage: Record<string, string> = {}
globalThis.localStorage = {
  getItem: (key: string) => storage[key] ?? null,
  setItem: (key: string, value: string) => { storage[key] = value },
  removeItem: (key: string) => { delete storage[key] },
  clear: () => { for (const key of Object.keys(storage)) delete storage[key] },
  length: 0,
  key: () => null,
} as unknown as Storage

function makeMatch() {
  useMatchStore.getState().updateSetupDraft({ title: 'Cup', overs: 2, wicketLimit: 2, playersPerTeam: 3, team1Name: 'Lions', team1Players: ['Ravi', 'Lee', 'Ray'], team2Name: 'Tigers', team2Players: ['Arun', 'Vic', 'Dee'], tossWinnerTeam: 1, tossChoice: 'bat', venue: 'Oval', playedAt: '2026-11-29T00:00:00Z' })
  useMatchStore.getState().startMatch()
  const match = useMatchStore.getState().match!
  useMatchStore.getState().selectOpeningBatsmen(match.team1.players[0]!.id, match.team1.players[1]!.id)
  useMatchStore.getState().selectBowler(match.team2.players[0]!.id)
  return match
}

describe('live viewer helpers', () => {
  beforeEach(() => {
    for (const key of Object.keys(storage)) delete storage[key]
    useMatchStore.setState(useMatchStore.getInitialState())
    vi.useRealTimers()
  })

  it('describes updated time boundaries and maps friendly errors', () => {
    const now = new Date('2026-12-08T12:00:00Z')
    const at = (seconds: number) => new Date(now.getTime() - seconds * 1000).toISOString()
    expect(describeUpdated(at(4), now)).toBe('just now')
    expect(describeUpdated(at(5), now)).toBe('5 s ago')
    expect(describeUpdated(at(59), now)).toBe('59 s ago')
    expect(describeUpdated(at(60), now)).toBe('1 min ago')
    expect(describeUpdated(at(59 * 60), now)).toBe('59 min ago')
    expect(describeUpdated(at(60 * 60), now)).toBe('over 1 h ago')
    expect(describeUpdated('no date', now)).toBe('unknown')
    expect(friendlyLiveError('Live sharing is not configured')).toBe('Live sharing is not set up yet. See the Live link section of the README.')
    expect(friendlyLiveError('Network error')).toBe('No connection. Check your internet and try again.')
    expect(friendlyLiveError('Wrong token')).toBe('This live link has expired. Start a new one.')
    expect(friendlyLiveError('Not found')).toBe('This live link has expired. Start a new one.')
    expect(friendlyLiveError('Other failure')).toBe('Other failure')
  })

  it('formats the first innings, chase, innings break, final, lone batter and free hit snapshots safely', () => {
    const match = makeMatch()
    useMatchStore.getState().recordRun(4)
    let state = useMatchStore.getState()
    let snapshot = buildLiveSnapshot(match, state.innings, 0, state.matchStatus)
    expect(getViewerModel(snapshot)).toMatchObject({
      title: 'Cup', subtitle: 'Sun 29 Nov 2026 - Oval', statusLabel: 'LIVE',
      battingLine: 'Lions 4/0', oversLine: '0.1 ov', rateLine: 'CRR 24.00 - Projected 48',
      batters: ['Ravi* 4 (1)', 'Lee 0 (0)'], bowlerLine: 'Arun 0.1-4-0',
    })

    useMatchStore.getState().recordDelivery({ delivery: 'noBall' })
    state = useMatchStore.getState()
    expect(getViewerModel(buildLiveSnapshot(match, state.innings, 0, state.matchStatus)).freeHit).toBe(true)

    useMatchStore.getState().endInningsEarly()
    state = useMatchStore.getState()
    const inningsBreak = getViewerModel(buildLiveSnapshot(match, state.innings, 0, state.matchStatus))
    expect(inningsBreak.statusLabel).toBe('INNINGS BREAK')
    useMatchStore.getState().startSecondInnings()
    const chaseMatch = useMatchStore.getState().match!
    useMatchStore.getState().selectOpeningBatsmen(chaseMatch.team2.players[0]!.id, chaseMatch.team2.players[1]!.id)
    useMatchStore.getState().selectBowler(chaseMatch.team1.players[0]!.id)
    useMatchStore.getState().recordRun(1)
    state = useMatchStore.getState()
    snapshot = buildLiveSnapshot(chaseMatch, state.innings, 1, state.matchStatus)
    expect(getViewerModel(snapshot)).toMatchObject({
      battingLine: 'Tigers 1/0', oversLine: '0.1 ov', rateLine: 'Need 5 off 11 - RRR 2.73 - CRR 6.00',
      firstInningsLine: 'Lions 5/0 (0.1 ov)',
    })
    useMatchStore.getState().recordRun(4)
    useMatchStore.getState().recordRun(1)
    state = useMatchStore.getState()
    snapshot = buildLiveSnapshot(chaseMatch, state.innings, 1, state.matchStatus)
    expect(getViewerModel(snapshot)).toMatchObject({ statusLabel: 'FINAL', result: expect.any(String) })
    const lone = getViewerModel({ ...snapshot, batters: [{ name: 'Ravi', runs: 10, balls: 3, onStrike: true }] })
    expect(lone.batters).toEqual(['Ravi* 10 (3)'])
    const damaged = getViewerModel({} as LiveSnapshot)
    expect(damaged).toMatchObject({ title: '', battingLine: '', oversLine: '', batters: [], thisOver: [], freeHit: false })
    expect(() => getViewerModel(null as never)).not.toThrow()
  })

  it('polls immediately and on schedule, skips hidden ticks and refreshes on visibility', async () => {
    vi.useFakeTimers()
    let visible = true
    let listener: (() => void) | undefined
    const fetchOnce = vi.fn(async () => ({ ok: true }))
    const poller = createPoller({
      fetchOnce, intervalMs: 4000, isVisible: () => visible,
      onVisibilityChange: (next) => { listener = next; return () => { listener = undefined } },
    })
    poller.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchOnce).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(4000)
    expect(fetchOnce).toHaveBeenCalledTimes(2)
    visible = false
    await vi.advanceTimersByTimeAsync(4000)
    expect(fetchOnce).toHaveBeenCalledTimes(2)
    visible = true
    listener?.()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchOnce).toHaveBeenCalledTimes(3)
    poller.stop()
    await vi.advanceTimersByTimeAsync(8000)
    expect(fetchOnce).toHaveBeenCalledTimes(3)
    expect(listener).toBeUndefined()
  })

  it('never overlaps requests and stops all polling after notFound', async () => {
    vi.useFakeTimers()
    let resolveFetch: ((value: { ok: boolean; notFound?: boolean }) => void) | undefined
    let listener: (() => void) | undefined
    const fetchOnce = vi.fn(() => new Promise<{ ok: boolean; notFound?: boolean }>((resolve) => { resolveFetch = resolve }))
    const poller = createPoller({
      fetchOnce, intervalMs: 100, isVisible: () => true,
      onVisibilityChange: (next) => { listener = next; return () => { listener = undefined } },
    })
    poller.start()
    listener?.()
    expect(fetchOnce).toHaveBeenCalledTimes(1)
    resolveFetch?.({ ok: true })
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchOnce).toHaveBeenCalledTimes(2)
    resolveFetch?.({ ok: false, notFound: true })
    await vi.advanceTimersByTimeAsync(0)
    expect(listener).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetchOnce).toHaveBeenCalledTimes(2)
    poller.stop()
  })

  it('returns an id only for a valid live hash', () => {
    expect(getLiveIdFromLocation('#live=ABCDEFGH')).toBe('ABCDEFGH')
    expect(getLiveIdFromLocation('#live=ABCDEFGI')).toBeNull()
    expect(getLiveIdFromLocation('#live=ABCDEFG')).toBeNull()
    expect(getLiveIdFromLocation('#other=ABCDEFGH')).toBeNull()
  })
})
