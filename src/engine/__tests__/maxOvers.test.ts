import { beforeEach, describe, expect, it } from 'vitest'
import { deriveForInnings, getBowlerQuotas, getBowlingCapacityError, rulesFromMatch } from '../adapter'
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

function setupMatch(options: { overs?: number; players?: number; max?: number; joker?: boolean } = {}) {
  const overs = options.overs ?? 3
  const players = options.players ?? 4
  useMatchStore.setState({
    match: null, innings: [], currentInningsIndex: 0, matchStatus: 'setup', redoStack: [],
    matchHistory: [], showResumePrompt: false,
  })
  useMatchStore.getState().updateSetupDraft({
    title: 'Quota test', overs, wicketLimit: 5, playersPerTeam: players,
    team1Name: 'One', team1Players: Array.from({ length: players }, (_, index) => `A${index + 1}`),
    team2Name: 'Two', team2Players: Array.from({ length: players }, (_, index) => `B${index + 1}`),
    tossWinnerTeam: 1, tossChoice: 'bat', jokerName: options.joker ? 'Joker' : '',
    jokerCanBat: true, jokerCanBowl: true, maxOversPerBowler: options.max ?? 0,
  })
  useMatchStore.getState().startMatch()
  return useMatchStore.getState().match
}

function startInnings(match: Match, bowlerId = match.team2.players[0]!.id) {
  useMatchStore.getState().selectOpeningBatsmen(match.team1.players[0]!.id, match.team1.players[1]!.id)
  return useMatchStore.getState().selectBowler(bowlerId)
}

function state() {
  return useMatchStore.getState()
}

describe('Step 8b max overs per bowler', () => {
  beforeEach(() => {
    Object.keys(mockStorage).forEach((key) => delete mockStorage[key])
  })

  it('reports each bowler quota, allows a bowler to finish the over, and disables the rule at zero', () => {
    const match = setupMatch({ overs: 3, max: 2 })!
    const bowlerId = match.team2.players[0]!.id
    startInnings(match, bowlerId)
    for (let ball = 0; ball < 6; ball++) useMatchStore.getState().recordDelivery({ delivery: 'legal' })
    useMatchStore.getState().selectBowler(bowlerId)
    for (let ball = 0; ball < 5; ball++) useMatchStore.getState().recordDelivery({ delivery: 'legal' })
    const quotas = getBowlerQuotas(match, state().innings, 0)
    expect(quotas[bowlerId]).toMatchObject({ legalBalls: 11, oversDisplay: '1.5', maxBalls: 12, atLimit: false })
    expect(quotas[match.team2.players[1]!.id]).toMatchObject({ legalBalls: 0, oversDisplay: '0.0', maxBalls: 12, atLimit: false })
    expect(useMatchStore.getState().selectBowler(bowlerId).ok).toBe(true)
    useMatchStore.getState().recordDelivery({ delivery: 'legal' })
    expect(getBowlerQuotas(match, state().innings, 0)[bowlerId]).toMatchObject({ legalBalls: 12, oversDisplay: '2.0', atLimit: true })
    expect(useMatchStore.getState().selectBowler(bowlerId)).toMatchObject({ ok: false, error: 'Bowler has bowled the maximum overs' })
    expect(useMatchStore.getState().selectBowler(match.team2.players[1]!.id).ok).toBe(true)
    expect(getBowlerQuotas({ ...match, rules: { ...match.rules, maxOversPerBowler: 0 } }, state().innings, 0)[bowlerId]).toMatchObject({ maxBalls: 0, atLimit: false })
  })

  it('adds the engine error for balls beyond quota and rejects edits and inserts that create it', () => {
    const match = setupMatch({ overs: 3, max: 1 })!
    const firstBowler = match.team2.players[0]!.id
    const secondBowler = match.team2.players[1]!.id
    startInnings(match, firstBowler)
    for (let ball = 0; ball < 6; ball++) useMatchStore.getState().recordDelivery({ delivery: 'legal' })
    useMatchStore.getState().selectBowler(secondBowler)
    useMatchStore.getState().recordDelivery({ delivery: 'legal' })
    const inn = state().innings[0]!
    const ballEvents = inn.events!.filter((event) => event.type === 'ball')
    const overQuotaEvent = { ...ballEvents[6]!, bowlerId: firstBowler }
    const editedEvents = inn.events!.map((event) => event.id === overQuotaEvent.id ? overQuotaEvent : event)
    const derived = deriveForInnings(match, [{ ...inn, events: editedEvents }], 0)
    expect(derived.errors).toContain('Bowler has bowled the maximum overs')
    expect(state().editEvent(overQuotaEvent.id, overQuotaEvent).error).toBe('Bowler has bowled the maximum overs')
    expect(state().insertEvent(ballEvents[5]!.id, {
      bowlerId: firstBowler, delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0,
    }).error).toBe('Bowler has bowled the maximum overs')
  })

  it('tracks quotas independently for a joker in each innings', () => {
    const match = setupMatch({ overs: 2, max: 1, joker: true })!
    const jokerId = match.joker!.playerId
    expect(startInnings(match, jokerId).ok).toBe(true)
    for (let ball = 0; ball < 6; ball++) useMatchStore.getState().recordDelivery({ delivery: 'legal' })
    expect(getBowlerQuotas(match, state().innings, 0)[jokerId]!.atLimit).toBe(true)
    useMatchStore.getState().endInningsEarly()
    useMatchStore.getState().startSecondInnings()
    const team2 = match.team2
    useMatchStore.getState().selectOpeningBatsmen(team2.players[0]!.id, team2.players[1]!.id)
    expect(useMatchStore.getState().selectBowler(jokerId).ok).toBe(true)
    expect(getBowlerQuotas(match, state().innings, 1)[jokerId]).toMatchObject({ legalBalls: 0, atLimit: false })
  })

  it('calculates capacity from the smaller bowling squad and excludes a joker who cannot bowl', () => {
    const base = setupMatch({ overs: 9, max: 0 })!
    const match = { ...base, rules: { ...base.rules, maxOversPerBowler: 2 } }
    const smallerTeam = { ...match, team2: { ...match.team2, players: match.team2.players.slice(0, 3) } }
    expect(getBowlingCapacityError(smallerTeam)).toBe('With 3 possible bowlers, a maximum of 2 overs each only covers 6 overs.')
    const joker = { id: 'joker', name: 'Joker' }
    const withJoker: Match = {
      ...match,
      team1: { ...match.team1, players: [...match.team1.players, joker] },
      team2: { ...match.team2, players: [...match.team2.players, joker] },
      joker: { playerId: joker.id, canBat: true, canBowl: false },
    }
    expect(getBowlingCapacityError(withJoker)).toBe('With 4 possible bowlers, a maximum of 2 overs each only covers 8 overs.')
    expect(getBowlingCapacityError({ ...withJoker, joker: { ...withJoker.joker!, canBowl: true } })).toBeUndefined()
    expect(getBowlingCapacityError({ ...match, overs: 20, rules: { ...match.rules, maxOversPerBowler: 0 } })).toBeUndefined()
  })

  it('validates limits, rejects reducing below prior bowling and guards capacity changing settings', () => {
    const match = setupMatch({ overs: 3 })!
    expect(useMatchStore.getState().updateMatchRules({ maxOversPerBowler: 0 }).ok).toBe(true)
    expect(useMatchStore.getState().updateMatchRules({ maxOversPerBowler: 3 }).ok).toBe(true)
    expect(useMatchStore.getState().updateMatchRules({ maxOversPerBowler: 2 }).ok).toBe(true)
    expect(useMatchStore.getState().updateMatchRules({ maxOversPerBowler: 4 }).ok).toBe(false)
    expect(useMatchStore.getState().updateMatchRules({ maxOversPerBowler: 1.5 }).ok).toBe(false)
    const bowler = match.team2.players[0]!.id
    startInnings(match, bowler)
    for (let ball = 0; ball < 6; ball++) useMatchStore.getState().recordDelivery({ delivery: 'legal' })
    useMatchStore.getState().selectBowler(bowler)
    useMatchStore.getState().recordDelivery({ delivery: 'legal' })
    expect(useMatchStore.getState().updateMatchRules({ maxOversPerBowler: 1 })).toMatchObject({ ok: false, error: 'That setting would make an innings invalid' })

    setupMatch({ overs: 4, max: 1 })
    const capacity = 'With 4 possible bowlers, a maximum of 1 over each only covers 4 overs.'
    expect(useMatchStore.getState().updateMatchSettings({ overs: 5 })).toMatchObject({ ok: false, error: capacity })

    const jokerMatch = setupMatch({ overs: 5, players: 4, max: 1, joker: true })!
    expect(jokerMatch.joker).toBeDefined()
    expect(useMatchStore.getState().updateJokerSettings({ canBowl: false })).toMatchObject({ ok: false, error: capacity })

    const removalMatch = setupMatch({ overs: 4, players: 4, max: 1 })!
    expect(useMatchStore.getState().removePlayer(removalMatch.team2.id, removalMatch.team2.players[3]!.id)).toMatchObject({
      ok: false, error: 'With 3 possible bowlers, a maximum of 1 over each only covers 3 overs.',
    })

    const addJokerMatch = setupMatch({ overs: 4, players: 4, max: 1 })!
    expect(useMatchStore.getState().setJoker('Joker', true, false).ok).toBe(true)
    expect(getBowlingCapacityError(useMatchStore.getState().match!)).toBeUndefined()
    expect(addJokerMatch.rules?.maxOversPerBowler).toBe(1)
  })

  it('does not start an impossible setup, defaults old matches to no limit, and preserves the rule in resume and backup', () => {
    expect(setupMatch({ overs: 3, players: 2, max: 1 })).toBeNull()
    const match = setupMatch({ overs: 2, max: 1 })!
    const legacyMatch = { ...match, rules: undefined }
    expect(rulesFromMatch(legacyMatch).maxOversPerBowler).toBe(0)
    expect(getBowlerQuotas(legacyMatch, state().innings, 0)[match.team2.players[0]!.id]).toMatchObject({ maxBalls: 0, atLimit: false })
    startInnings(match)
    useMatchStore.getState().initApp()
    useMatchStore.getState().resumeMatch()
    expect(loadCurrentMatch()?.match?.rules?.maxOversPerBowler).toBe(1)
    expect(state().match?.rules?.maxOversPerBowler).toBe(1)
    useMatchStore.getState().finishMatch()
    const backup = useMatchStore.getState().exportHistoryBackup()
    useMatchStore.setState({ matchHistory: [] })
    expect(useMatchStore.getState().importHistoryBackup(backup).ok).toBe(true)
    expect(useMatchStore.getState().matchHistory[0]?.match?.rules?.maxOversPerBowler).toBe(1)
  })
})
