import { beforeEach, describe, expect, it } from 'vitest'
import { buildTicks, getChartData, getOverSeries, getWormPoints, niceMax, scaleLinear } from '../charts'
import { getChartEntryData } from '../../stats/stats'
import { deriveForInnings } from '../adapter'
import { useMatchStore } from '../../store/matchStore'
import type { Ball, CompletedMatchSummary, Innings } from '../../types'

const storage: Record<string, string> = {}
globalThis.localStorage = {
  getItem: (key: string) => storage[key] ?? null,
  setItem: (key: string, value: string) => { storage[key] = value },
  removeItem: (key: string) => { delete storage[key] },
  clear: () => { for (const key of Object.keys(storage)) delete storage[key] },
  length: 0,
  key: () => null,
} as unknown as Storage

function buildScoredMatch() {
  const store = useMatchStore.getState()
  store.updateSetupDraft({
    title: 'Chart test', overs: 2, wicketLimit: 3, playersPerTeam: 4,
    team1Name: 'Alpha', team1Players: ['A1', 'A2', 'A3', 'A4'],
    team2Name: 'Beta', team2Players: ['B1', 'B2', 'B3', 'B4'],
    tossWinnerTeam: 1, tossChoice: 'bat',
  })
  store.startMatch()
  let state = useMatchStore.getState()
  const match = state.match!
  const [a1, a2, a3, a4] = match.team1.players
  const [b1, b2] = match.team2.players
  state.selectOpeningBatsmen(a1!.id, a2!.id)
  state.selectBowler(b1!.id)
  state.recordDelivery({ delivery: 'legal', batRuns: 4 })
  expect(useMatchStore.getState().recordWicket('bowled', a1!.id, a3!.id).ok).toBe(true)
  state = useMatchStore.getState()
  state.recordDelivery({ delivery: 'legal', batRuns: 1 })
  state.recordDelivery({ delivery: 'wide', wideExtraRuns: 2 })
  state.recordDelivery({ delivery: 'noBall', batRuns: 2 })
  state.recordDelivery({ delivery: 'legal', byeRuns: 1 })
  state.recordDelivery({ delivery: 'legal', batRuns: 2 })
  state.recordDelivery({ delivery: 'legal', batRuns: 0 })
  state = useMatchStore.getState()
  expect(state.innings[0]!.pendingBowlerSelection).toBe(true)
  state.recordPenalty(2)
  state = useMatchStore.getState()
  expect(state.selectBowler(b2!.id).ok).toBe(true)
  expect(useMatchStore.getState().recordDelivery({ delivery: 'legal', batRuns: 2 }).ok).toBe(true)
  state = useMatchStore.getState()
  const currentStriker = state.innings[0]!.currentBatsmanIds[0]
  expect(state.recordDismissal('timedOut', currentStriker, a4!.id).ok).toBe(true)
  useMatchStore.getState().endInningsEarly()
  useMatchStore.getState().startSecondInnings()
  state = useMatchStore.getState()
  state.selectOpeningBatsmen(b1!.id, b2!.id)
  state.selectBowler(a1!.id)
  state.recordDelivery({ delivery: 'noBall', batRuns: 1 })
  return useMatchStore.getState()
}

describe('match chart engine', () => {
  beforeEach(() => {
    for (const key of Object.keys(storage)) delete storage[key]
    useMatchStore.setState(useMatchStore.getInitialState())
  })

  it('maps deliveries, extras, wickets and penalties into over and worm data', () => {
    const state = buildScoredMatch()
    const match = state.match!
    const innings = state.innings
    const overSeries = getOverSeries(match, innings, 0)
    expect(overSeries).toHaveLength(2)
    expect(overSeries.map((over) => over.bowler)).toEqual(['B1', 'B2'])
    expect(overSeries[0]).toMatchObject({ over: 1, runs: 16, wickets: 1, legalBalls: 6, cumulativeRuns: 16, cumulativeWickets: 1 })
    expect(overSeries[1]).toMatchObject({ over: 2, runs: 2, wickets: 1, legalBalls: 1, cumulativeRuns: 18, cumulativeWickets: 2 })
    expect(overSeries.at(-1)?.cumulativeRuns).toBe(deriveForInnings(match, innings, 0).score.runs)
    const worm = getWormPoints(match, innings, 0)
    expect(worm[0]).toEqual({ x: 0, y: 0, wicket: false })
    expect(worm).toHaveLength(1 + innings[0]!.events!.filter((event) => ['ball', 'penalty', 'dismissal'].includes(event.type)).length)
    expect(worm.map((point) => point.y)).toEqual([...worm.map((point) => point.y)].sort((a, b) => a - b))
    expect(worm.slice(1, 4).map((point) => point.x)).toEqual([1 / 6, 2 / 6, 3 / 6])
    expect(worm[4]?.x).toBe(worm[5]?.x)
    expect(worm.some((point) => point.wicket)).toBe(true)
    expect(worm.filter((point) => point.wicket)).toHaveLength(2)
    expect(worm.at(-1)).toEqual({ x: 7 / 6, y: 18, wicket: true })
    const charts = getChartData(match, innings)
    expect(charts).toMatchObject({ totalOvers: 2, target: 19, innings: [{ teamName: 'Alpha', total: 18, wickets: 2 }, { teamName: 'Beta', total: 2, wickets: 0 }] })
    expect(getChartData(match, innings.slice(0, 1)).target).toBeNull()
  })

  it('leaves innings without events out and safely migrates legacy balls for chart data', () => {
    const state = buildScoredMatch()
    const match = state.match!
    const innings = state.innings
    const empty = { ...innings[1]!, events: [] }
    expect(getChartData(match, [...innings, empty]).innings).toHaveLength(2)
    expect(getChartData(match, [empty]).innings).toEqual([])
    const legacy: Innings = {
      ...innings[0]!,
      events: undefined,
      balls: [{ over: 0, ball: 1, batsmanId: match.team1.players[0]!.id, bowlerId: match.team2.players[0]!.id, runs: 2, isWicket: false, isLegalDelivery: true } as Ball],
    }
    const entry: CompletedMatchSummary = {
      id: 'legacy', date: '2026-01-01', team1Name: 'Alpha', team2Name: 'Beta', winnerName: '', resultText: '',
      team1Score: '2/0', team2Score: '0/0', match, innings: [legacy],
    }
    expect(getChartEntryData(entry)?.innings[0]?.total).toBe(2)
    expect(getChartEntryData({ ...entry, innings: undefined })).toBeNull()
  })

  it.each([[0, 5], [3, 5], [5, 5], [6, 10], [10, 10], [11, 20], [20, 20], [21, 50], [47, 50], [50, 50], [51, 60], [120, 150]])(
    'uses a clean axis maximum for %i runs', (value, expected) => expect(niceMax(value)).toBe(expected),
  )

  it('builds at most five ticks from zero to max and scales safely for a zero-width domain', () => {
    for (const max of [0, 5, 10, 20, 50, 60, 150]) {
      const ticks = buildTicks(max)
      expect(ticks.length).toBeLessThanOrEqual(5)
      expect(ticks[0]).toBe(0)
      expect(ticks.at(-1)).toBe(max)
    }
    const scale = scaleLinear(2, 2, 10, 100)
    expect(scale(2)).toBe(10)
    expect(Number.isFinite(scale(Number.NaN))).toBe(true)
    const clamped = scaleLinear(0, 10, 0, 100)
    expect(clamped(-2)).toBe(0)
    expect(clamped(12)).toBe(100)
  })
})
