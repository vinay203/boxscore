import { beforeEach, describe, expect, it } from 'vitest'
import { deriveForInnings, getCurrentOverBouncers, rulesFromMatch } from '../adapter'
import { getInningsSummary } from '../views'
import { buildBallFromEditor } from '../ballEditor'
import { useMatchStore } from '../../store/matchStore'
import { loadCurrentMatch } from '../../store/persistence'
import type { Match } from '../../types'

const mockStorage: Record<string, string> = {}
globalThis.localStorage = {
  getItem: (key: string) => mockStorage[key] ?? null,
  setItem: (key: string, value: string) => { mockStorage[key] = value },
  removeItem: (key: string) => { delete mockStorage[key] },
  clear: () => Object.keys(mockStorage).forEach((key) => delete mockStorage[key]),
  length: 0,
  key: () => null,
} as unknown as Storage

function setupMatch(overs = 3) {
  useMatchStore.setState({ match: null, innings: [], currentInningsIndex: 0, matchStatus: 'setup', redoStack: [] })
  useMatchStore.getState().updateSetupDraft({
    title: 'Bouncer test', overs, wicketLimit: 5, playersPerTeam: 4,
    team1Name: 'One', team1Players: ['A', 'B', 'C', 'D'],
    team2Name: 'Two', team2Players: ['E', 'F', 'G', 'H'],
    tossWinnerTeam: 1, tossChoice: 'bat', bouncersPerOver: 2, bouncerOverLimitIsNoBall: false,
  })
  useMatchStore.getState().startMatch()
  const match = useMatchStore.getState().match!
  useMatchStore.getState().selectOpeningBatsmen(match.team1.players[0]!.id, match.team1.players[1]!.id)
  useMatchStore.getState().selectBowler(match.team2.players[0]!.id)
  return match
}

function current() {
  return useMatchStore.getState()
}

describe('Step 8a bouncers', () => {
  beforeEach(() => {
    Object.keys(mockStorage).forEach((key) => delete mockStorage[key])
  })

  it('counts bouncers for the current bowler and over, resets each over, and respects bowler changes and limit zero', () => {
    const match = setupMatch(2)
    const bowler1 = match.team2.players[0]!.id
    const bowler2 = match.team2.players[1]!.id
    useMatchStore.getState().recordDelivery({ delivery: 'legal', bouncer: true })
    useMatchStore.getState().recordDelivery({ delivery: 'legal', bouncer: true })
    expect(getCurrentOverBouncers(match, current().innings, 0)).toMatchObject({ count: 2, limit: 2, limitReached: true })
    useMatchStore.getState().selectBowler(bowler2)
    expect(getCurrentOverBouncers(match, current().innings, 0)).toMatchObject({ count: 0, limit: 2, limitReached: false })
    useMatchStore.getState().recordDelivery({ delivery: 'legal', bouncer: true })
    useMatchStore.getState().selectBowler(bowler1)
    expect(getCurrentOverBouncers(match, current().innings, 0).count).toBe(2)
    useMatchStore.getState().selectBowler(bowler2)
    for (let i = 0; i < 5; i++) useMatchStore.getState().recordDelivery({ delivery: 'legal' })
    expect(current().innings[0]!.pendingBowlerSelection).toBe(true)
    useMatchStore.getState().selectBowler(bowler1)
    expect(getCurrentOverBouncers(match, current().innings, 0)).toMatchObject({ count: 0, limit: 2, limitReached: false })
    const noLimit = { ...match, rules: { ...match.rules, bouncersPerOver: 0 } } as Match
    expect(getCurrentOverBouncers(noLimit, current().innings, 0)).toMatchObject({ count: 0, limit: 0, limitReached: false })
  })

  it('stores bouncers, drops them when disabled, and rejects a wide bouncer', () => {
    const match = setupMatch()
    expect(useMatchStore.getState().recordDelivery({ delivery: 'wide', bouncer: true }).error).toBe('A wide cannot be a bouncer')
    expect(useMatchStore.getState().recordDelivery({ delivery: 'legal', bouncer: true }).ok).toBe(true)
    expect(current().innings[0]!.events?.find((event) => event.type === 'ball')?.type === 'ball' && current().innings[0]!.events?.find((event) => event.type === 'ball')?.bouncer).toBe(true)
    useMatchStore.setState({ match: { ...match, rules: { ...match.rules, bouncersPerOver: 0 } } })
    useMatchStore.getState().recordDelivery({ delivery: 'legal', bouncer: true })
    const balls = current().innings[0]!.events?.filter((event) => event.type === 'ball') ?? []
    expect(balls[1]?.type === 'ball' && balls[1].bouncer).toBeUndefined()
  })

  it('converts an over-limit third bouncer to a no-ball and undo restores score, count and free-hit state', () => {
    const initial = setupMatch()
    const store = useMatchStore.getState()
    expect(store.updateMatchRules({ bouncerOverLimitIsNoBall: true }).ok).toBe(true)
    store.recordDelivery({ delivery: 'legal', bouncer: true })
    useMatchStore.getState().recordDelivery({ delivery: 'legal', bouncer: true })
    const converted = useMatchStore.getState().recordDelivery({ delivery: 'legal', batRuns: 2, bouncer: true })
    let state = current()
    const last = state.innings[0]!.events!.filter((event) => event.type === 'ball').at(-1)!
    expect(last).toMatchObject({ type: 'ball', delivery: 'noBall', batRuns: 2, bouncer: true })
    expect(converted).toEqual({ ok: true, notice: 'Bouncer limit reached - recorded as a no-ball' })
    expect(getInningsSummary(initial, state.innings, 0)).toMatchObject({ runs: 3, legalBalls: 2 })
    expect(deriveForInnings(initial, state.innings, 0).isFreeHitNext).toBe(true)
    useMatchStore.getState().undoLastBall()
    state = current()
    expect(getInningsSummary(initial, state.innings, 0)).toMatchObject({ runs: 0, legalBalls: 2 })
    expect(getCurrentOverBouncers(initial, state.innings, 0)).toMatchObject({ count: 2, limitReached: true })
    expect(deriveForInnings(initial, state.innings, 0).isFreeHitNext).toBe(false)
  })

  it('keeps an over-limit bouncer legal with a warning when conversion is off', () => {
    const match = setupMatch()
    const store = useMatchStore.getState()
    store.recordDelivery({ delivery: 'legal', bouncer: true })
    useMatchStore.getState().recordDelivery({ delivery: 'legal', bouncer: true })
    const result = useMatchStore.getState().recordDelivery({ delivery: 'legal', bouncer: true })
    expect(result).toEqual({ ok: true, notice: 'Bouncer limit (2) exceeded this over' })
    const last = current().innings[0]!.events!.filter((event) => event.type === 'ball').at(-1)!
    expect(last).toMatchObject({ type: 'ball', delivery: 'legal', bouncer: true })
    expect(getCurrentOverBouncers(match, current().innings, 0).count).toBe(3)
    expect(useMatchStore.getState().recordDelivery({ delivery: 'noBall', bouncer: true }).notice).toBe('Bouncer limit (2) exceeded this over')
  })

  it('converts an over-limit bouncer wicket the same way and allows undo', () => {
    const match = setupMatch()
    const store = useMatchStore.getState()
    store.updateMatchRules({ bouncerOverLimitIsNoBall: true })
    store.recordDelivery({ delivery: 'legal', bouncer: true })
    useMatchStore.getState().recordDelivery({ delivery: 'legal', bouncer: true })
    const striker = current().innings[0]!.currentBatsmanIds[0]!
    const next = match.team1.players[2]!.id
    const result = useMatchStore.getState().recordWicket('runOut', striker, next, { bouncer: true })
    expect(result).toMatchObject({ ok: true, notice: 'Bouncer limit reached - recorded as a no-ball' })
    const last = current().innings[0]!.events!.filter((event) => event.type === 'ball').at(-1)!
    expect(last).toMatchObject({ type: 'ball', delivery: 'noBall', bouncer: true, wicket: { kind: 'runOut' } })
    useMatchStore.getState().undoLastBall()
    expect(getCurrentOverBouncers(match, current().innings, 0).count).toBe(2)
  })

  it('validates and persists rule settings, and defaults old matches to two bouncers', () => {
    const match = setupMatch()
    useMatchStore.setState({ match: { ...match, rules: { maxOversPerBowler: 3 } } })
    expect(rulesFromMatch(current().match!).bouncersPerOver).toBe(2)
    expect(useMatchStore.getState().updateMatchRules({ bouncersPerOver: 7 }).ok).toBe(false)
    expect(useMatchStore.getState().updateMatchRules({ bouncersPerOver: 2.5 }).ok).toBe(false)
    expect(useMatchStore.getState().updateMatchRules({ bouncersPerOver: 0, bouncerOverLimitIsNoBall: true }).ok).toBe(true)
    expect(current().match!.rules).toMatchObject({ bouncersPerOver: 0, bouncerOverLimitIsNoBall: true, maxOversPerBowler: 3 })
    expect(loadCurrentMatch()?.match?.rules).toMatchObject({ bouncersPerOver: 0, maxOversPerBowler: 3 })
    useMatchStore.getState().initApp()
    useMatchStore.getState().resumeMatch()
    expect(current().match?.rules).toMatchObject({ bouncersPerOver: 0, maxOversPerBowler: 3 })
  })

  it('editor rejects wide bouncers and preserves the flag for other deliveries', () => {
    expect(buildBallFromEditor({ choice: 'wide', runs: 1, bowlerId: 'bowler', bouncer: true })).toEqual({ error: 'A wide cannot be a bouncer' })
    expect(buildBallFromEditor({ choice: 'noBall', runs: 3, bowlerId: 'bowler', bouncer: true })).toMatchObject({ ball: { type: 'ball', delivery: 'noBall', bouncer: true, batRuns: 3 } })
  })

  it('scorecard bowling rows and edited balls include bouncer totals', () => {
    const match = setupMatch()
    const store = useMatchStore.getState()
    store.recordDelivery({ delivery: 'legal' })
    const ball = current().innings[0]!.events!.find((event) => event.type === 'ball')!
    expect(useMatchStore.getState().editEvent(ball.id, { ...ball, bouncer: true }).ok).toBe(true)
    const summary = getInningsSummary(match, current().innings, 0)
    expect(summary.bowling.find((row) => row.id === match.team2.players[0]!.id)?.bouncers).toBe(1)
    expect(deriveForInnings(match, current().innings, 0).balls[0]?.bouncer).toBe(true)
  })
})
