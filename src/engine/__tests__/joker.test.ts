import { beforeEach, describe, expect, it } from 'vitest'
import { deriveForInnings, getBowlerChoices, rulesFromMatch } from '../adapter'
import { deriveInnings } from '../deriveInnings'
import { getInningsSummary, getMatchResultFromState, getPlayerOfTheMatch } from '../views'
import { useMatchStore } from '../../store/matchStore'
import { saveCurrentMatch } from '../../store/persistence'
import type { Innings, Match, Player, Team } from '../../types'
import type { InningsEvent } from '../types'

const storage: Record<string, string> = {}
globalThis.localStorage = {
  getItem: (key) => storage[key] ?? null,
  setItem: (key, value) => { storage[key] = value },
  removeItem: (key) => { delete storage[key] },
  clear: () => Object.keys(storage).forEach((key) => delete storage[key]),
  key: (index) => Object.keys(storage)[index] ?? null,
  get length() { return Object.keys(storage).length },
} as Storage

function makeMatch(canBat = true, canBowl = true): Match {
  const joker: Player = { id: 'joker', poolId: 'pool-j', name: 'Jay' }
  const team = (id: string, name: string, prefix: string): Team => ({
    id, name, captainId: `${prefix}1`, players: [
      { id: `${prefix}1`, name: `${prefix} One` },
      { id: `${prefix}2`, name: `${prefix} Two` },
      { id: `${prefix}3`, name: `${prefix} Three` },
      joker,
    ],
  })
  const team1 = team('t1', 'Team 1', 'a')
  const team2 = team('t2', 'Team 2', 'b')
  return {
    overs: 2, wicketLimit: 2, playersPerTeam: 3, team1, team2,
    tossWinnerId: team1.id, battingFirstId: team1.id,
    joker: { playerId: joker.id, canBat, canBowl },
  }
}

function innings(battingTeamId: string, bowlingTeamId: string, events: InningsEvent[]): Innings {
  return {
    battingTeamId, bowlingTeamId, events, currentBatsmanIds: ['', ''], currentBowlerId: '',
    status: 'live', pendingBowlerSelection: true,
  }
}

function prepareSetup(jokerName = 'Jay') {
  useMatchStore.getState().startNewMatch()
  useMatchStore.setState({ playerPool: [], savedTeams: [], matchHistory: [], match: null, innings: [], matchStatus: 'setup' })
  useMatchStore.getState().updateSetupDraft({
    title: '', overs: 2, wicketLimit: 2, playersPerTeam: 3,
    team1Name: 'Team 1', team1Players: ['A1', 'A2', 'A3'],
    team2Name: 'Team 2', team2Players: ['B1', 'B2', 'B3'],
    tossWinnerTeam: 1, tossChoice: 'bat', jokerName, jokerCanBat: true, jokerCanBowl: true,
  })
}

describe('step 7a joker', () => {
  beforeEach(() => {
    Object.keys(storage).forEach((key) => delete storage[key])
    prepareSetup()
  })

  it('starts with one shared player id and pool link; without a joker the squads stay unchanged', () => {
    const store = useMatchStore.getState()
    store.startMatch()
    let match = useMatchStore.getState().match!
    const joker = match.team1.players.at(-1)!
    expect(match.team1.players.at(-1)).toBe(match.team2.players.at(-1))
    expect(match.team2.players.at(-1)?.id).toBe(joker.id)
    expect(joker.poolId).toBeTruthy()
    expect(match.joker).toEqual({ playerId: joker.id, canBat: true, canBowl: true })
    expect(match.playersPerTeam).toBe(3)

    prepareSetup('')
    useMatchStore.getState().startMatch()
    match = useMatchStore.getState().match!
    expect(match.joker).toBeUndefined()
    expect(match.team1.players).toHaveLength(3)
    expect(match.team2.players).toHaveLength(3)
  })

  it('keeps per-innings batting and bowling stats and handles shared identity in summaries, POTM, and result', () => {
    const match = makeMatch()
    const first = innings('t1', 't2', [
      { id: 'o1', type: 'openers', strikerId: 'joker', nonStrikerId: 'a1' },
      { id: 'b1', type: 'ball', bowlerId: 'b1', delivery: 'legal', batRuns: 4, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 },
    ])
    const second = innings('t2', 't1', [
      { id: 'o2', type: 'openers', strikerId: 'joker', nonStrikerId: 'b1' },
      { id: 'b2', type: 'ball', bowlerId: 'a1', delivery: 'legal', batRuns: 2, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 },
      { id: 'b3', type: 'ball', bowlerId: 'joker', delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 },
    ])
    const all = [first, second]
    expect(getInningsSummary(match, all, 0).batting.find((row) => row.id === 'joker')?.runs).toBe(4)
    expect(getInningsSummary(match, all, 1).batting.find((row) => row.id === 'joker')?.runs).toBe(2)
    const secondDerived = deriveForInnings(match, all, 1)
    expect(secondDerived.batting.joker?.runs).toBe(2)
    expect(secondDerived.bowling.joker?.legalBalls).toBe(1)
    expect(getMatchResultFromState(match, all).text).toContain('Team 1 won by 2 runs')
    expect(getPlayerOfTheMatch(match, all)).toMatchObject({ name: 'Jay', stat: '12 runs', teamName: 'Joker', points: 14 })
  })

  it('selects a joker by combined wickets across both bowling innings', () => {
    const match = makeMatch()
    const all = [
      innings('t1', 't2', [
        { id: 'o1', type: 'openers', strikerId: 'a1', nonStrikerId: 'a2' },
        { id: 'r1', type: 'ball', bowlerId: 'joker', delivery: 'legal', batRuns: 1, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 },
        { id: 'w1', type: 'ball', bowlerId: 'joker', delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: 'a2' } },
      ]),
      innings('t2', 't1', [
        { id: 'o2', type: 'openers', strikerId: 'b1', nonStrikerId: 'b2' },
        { id: 'r2', type: 'ball', bowlerId: 'joker', delivery: 'legal', batRuns: 1, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 },
        { id: 'w2', type: 'ball', bowlerId: 'joker', delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: 'b2' } },
      ]),
    ]
    expect(getPlayerOfTheMatch(match, all)).toEqual({
      name: 'Jay', stat: '4 wickets', teamName: 'Joker', points: 90,
    })
  })

  it('rejects joker batting when disabled and excludes him from fallback, remaining batters, and all-out wickets', () => {
    const match = makeMatch(false, true)
    const rules = rulesFromMatch(match)
    const ctx = {
      rules, battingPlayerIds: match.team1.players.map((player) => player.id),
      players: Object.fromEntries(match.team1.players.map((player) => [player.id, { name: player.name }])),
    }
    const opener = deriveInnings([{ id: 'o', type: 'openers', strikerId: 'joker', nonStrikerId: 'a1' }], ctx)
    expect(opener.errors).toContain('Joker is not allowed to bat')
    expect(opener.strikerId).toBeNull()
    expect(opener.needsNewBatter).toBe(true)

    const incoming = deriveInnings([
      { id: 'o', type: 'openers', strikerId: 'a1', nonStrikerId: 'a2' },
      { id: 'w', type: 'ball', bowlerId: 'b1', delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: 'a1', newBatterId: 'joker' } },
    ], ctx)
    expect(incoming.errors).toContain('Joker is not allowed to bat')
    expect(incoming.needsNewBatter).toBe(true)

    const retiredReplacement = deriveInnings([
      { id: 'o', type: 'openers', strikerId: 'a1', nonStrikerId: 'a2' },
      { id: 'hurt', type: 'retiredHurt', batterId: 'a1', replacementId: 'joker' },
    ], ctx)
    expect(retiredReplacement.errors).toContain('Joker is not allowed to bat')
    expect(retiredReplacement.needsNewBatter).toBe(true)

    const fallback = deriveInnings([{ id: 'ball', type: 'ball', bowlerId: 'b1', delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 }], ctx)
    expect(fallback.strikerId).toBe('a1')
    expect(fallback.nonStrikerId).toBe('a2')
    expect(fallback.errors.join(' ')).not.toContain('joker')

    const out = deriveInnings([
      { id: 'o', type: 'openers', strikerId: 'a1', nonStrikerId: 'a2' },
      { id: 'w', type: 'ball', bowlerId: 'b1', delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: 'a1' } },
    ], { ...ctx, battingPlayerIds: ['a1', 'a2', 'joker'] })
    expect(out.isComplete).toBe(true)
    expect(out.completeReason).toBe('allOut')
    expect(getInningsSummary(match, [innings('t1', 't2', [{ id: 'o', type: 'openers', strikerId: 'a1', nonStrikerId: 'a2' }])], 0).remainingBatsmen.map((player) => player.id)).not.toContain('joker')
  })

  it('rejects disabled joker openers and incoming batters through event edits and insertion', () => {
    const match = makeMatch(false, true)
    const events: InningsEvent[] = [
      { id: 'o', type: 'openers', strikerId: 'a1', nonStrikerId: 'a2' },
      { id: 'b', type: 'ball', bowlerId: 'b1', delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 },
    ]
    const inningsState = innings('t1', 't2', events)
    useMatchStore.setState({ match, innings: [inningsState], currentInningsIndex: 0, matchStatus: 'live' })
    expect(useMatchStore.getState().editOpeners('joker', 'a1')).toMatchObject({ ok: false, error: 'Joker is not allowed to bat' })
    useMatchStore.setState({ innings: [{ ...inningsState, currentBowlerId: 'b1', pendingBowlerSelection: false }] })
    expect(useMatchStore.getState().recordWicket('bowled', 'a1', 'joker')).toMatchObject({ ok: false, error: 'Joker is not allowed to bat' })
    expect(useMatchStore.getState().innings[0]?.events).toHaveLength(2)
    expect(useMatchStore.getState().retireBatsman(true, 'joker')).toMatchObject({ ok: false, error: 'Joker is not allowed to bat' })
    const replacement = {
      id: 'b', bowlerId: 'b1', delivery: 'legal' as const, batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0,
      wicket: { kind: 'bowled' as const, outId: 'a1', newBatterId: 'joker' },
    }
    expect(useMatchStore.getState().editEvent('b', replacement)).toMatchObject({ ok: false, error: 'Joker is not allowed to bat' })
    expect(useMatchStore.getState().insertEvent('o', { bowlerId: 'b1', delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: 'a1', newBatterId: 'joker' } })).toMatchObject({ ok: false, error: 'Joker is not allowed to bat' })
  })

  it('rejects disabled joker bowling, hides him from choices, but keeps him in the fielding squad', () => {
    const match = makeMatch(true, false)
    expect(getBowlerChoices(match, 0).map((player) => player.id)).not.toContain('joker')
    expect(match.team2.players.some((player) => player.id === 'joker')).toBe(true)
    const events: InningsEvent[] = [{ id: 'o', type: 'openers', strikerId: 'a1', nonStrikerId: 'a2' }]
    const loggedForbiddenBall = deriveForInnings(match, [innings('t1', 't2', [
      ...events,
      { id: 'forbidden', type: 'ball', bowlerId: 'joker', delivery: 'legal', batRuns: 1, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 },
    ])], 0)
    expect(loggedForbiddenBall.errors).toContain('Joker is not allowed to bowl')
    expect(loggedForbiddenBall.score).toMatchObject({ runs: 1, legalBalls: 1 })
    useMatchStore.setState({ match, innings: [innings('t1', 't2', events)], currentInningsIndex: 0, matchStatus: 'live' })
    useMatchStore.getState().selectBowler('joker')
    expect(useMatchStore.getState().innings[0]?.currentBowlerId).toBe('')
    const existingBall: InningsEvent = { id: 'existing', type: 'ball', bowlerId: 'b1', delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 }
    useMatchStore.setState({ innings: [innings('t1', 't2', [...events, existingBall])] })
    expect(useMatchStore.getState().editEvent('existing', { id: 'existing', bowlerId: 'joker', delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 })).toMatchObject({ ok: false, error: 'Joker is not allowed to bowl' })
    expect(useMatchStore.getState().insertEvent('o', { bowlerId: 'joker', delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 })).toMatchObject({ ok: false, error: 'Joker is not allowed to bowl' })
  })

  it('lets a retired-hurt batter return with the same figures and status not out', () => {
    const match = makeMatch()
    const ctx = {
      rules: rulesFromMatch(match), battingPlayerIds: match.team1.players.map((player) => player.id),
      players: Object.fromEntries(match.team1.players.map((player) => [player.id, { name: player.name }])),
    }
    const result = deriveInnings([
      { id: 'o', type: 'openers', strikerId: 'a1', nonStrikerId: 'a2' },
      { id: 'b1', type: 'ball', bowlerId: 'b1', delivery: 'legal', batRuns: 2, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 },
      { id: 'hurt', type: 'retiredHurt', batterId: 'a1', replacementId: 'a3' },
      { id: 'b2', type: 'ball', bowlerId: 'b1', delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: 'a3', newBatterId: 'a1' } },
    ], ctx)
    expect(result.batting.a1).toMatchObject({ runs: 2, balls: 1, status: 'batting', dismissalText: 'not out' })
  })

  it('renames joker in both squads and refuses to remove him', () => {
    const store = useMatchStore.getState()
    store.startMatch()
    const match = useMatchStore.getState().match!
    const t1 = match.team1.players.map((player) => player.name)
    const t2 = match.team2.players.map((player) => player.name)
    t1[t1.length - 1] = 'Jay New'
    useMatchStore.getState().updateLiveMatchNames(match.team1.name, t1, match.team2.name, t2)
    const renamed = useMatchStore.getState().match!
    expect(renamed.team1.players.at(-1)?.name).toBe('Jay New')
    expect(renamed.team2.players.at(-1)?.name).toBe('Jay New')
    expect(useMatchStore.getState().removePlayer(renamed.team1.id, renamed.joker!.playerId)).toMatchObject({ ok: false, error: 'Use the joker settings to remove the joker' })
  })

  it('blocks a joker name that matches a typed squad name', () => {
    prepareSetup(' a1 ')
    useMatchStore.getState().startMatch()
    expect(useMatchStore.getState().match).toBeNull()
  })

  it('updates joker rules safely, completes at the reduced all-out limit, protects finished innings, and rejects missing jokers', () => {
    prepareSetup('Jay')
    useMatchStore.getState().startMatch()
    let match = useMatchStore.getState().match!
    const selectedJoker = match.joker!.playerId
    useMatchStore.getState().selectBowler(selectedJoker)
    expect(useMatchStore.getState().updateJokerSettings({ canBowl: false })).toEqual({ ok: true })
    expect(useMatchStore.getState().match?.joker?.canBowl).toBe(false)
    expect(useMatchStore.getState().innings[0]?.currentBowlerId).toBe('')
    expect(useMatchStore.getState().innings[0]?.pendingBowlerSelection).toBe(true)

    const joker = match.joker!.playerId
    useMatchStore.setState({ innings: [innings('t1', 't2', [
      { id: 'o', type: 'openers', strikerId: joker, nonStrikerId: match.team1.players[0]!.id },
      { id: 'faced', type: 'ball', bowlerId: match.team2.players[0]!.id, delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 },
    ])], currentInningsIndex: 0, matchStatus: 'live' })
    const before = useMatchStore.getState()
    expect(before.updateJokerSettings({ canBat: false })).toEqual({ ok: false, error: 'That setting would make an innings invalid' })
    expect(useMatchStore.getState().match).toBe(before.match)
    expect(useMatchStore.getState().innings).toBe(before.innings)

    match = { ...match, joker: { ...match.joker!, canBat: true }, wicketLimit: 3 }
    const batters = match.team1.players.slice(0, 3)
    const twoWickets: Innings = innings('t1', 't2', [
      { id: 'open', type: 'openers', strikerId: batters[0]!.id, nonStrikerId: batters[1]!.id },
      { id: 'w1', type: 'ball', bowlerId: match.team2.players[0]!.id, delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: batters[0]!.id, newBatterId: batters[2]!.id } },
      { id: 'w2', type: 'ball', bowlerId: match.team2.players[0]!.id, delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: batters[2]!.id } },
    ])
    useMatchStore.setState({ match, innings: [twoWickets], currentInningsIndex: 0, matchStatus: 'live' })
    expect(useMatchStore.getState().updateJokerSettings({ canBat: false })).toEqual({ ok: true })
    expect(useMatchStore.getState().matchStatus).toBe('innings_break')
    expect(deriveForInnings(useMatchStore.getState().match!, useMatchStore.getState().innings, 0).completeReason).toBe('allOut')

    const finishedMatch = { ...match, joker: { ...match.joker!, canBat: false } }
    useMatchStore.setState({ match: finishedMatch, innings: [{ ...twoWickets, status: 'complete' }], currentInningsIndex: 0, matchStatus: 'innings_break' })
    const finishedState = useMatchStore.getState()
    expect(finishedState.updateJokerSettings({ canBat: true })).toEqual({ ok: false, error: 'That would change an innings that is already finished' })
    expect(useMatchStore.getState().match).toBe(finishedState.match)

    prepareSetup('')
    useMatchStore.getState().startMatch()
    expect(useMatchStore.getState().updateJokerSettings({ canBat: false })).toEqual({ ok: false, error: 'There is no joker in this match' })
  })

  it('adds, validates, and immediately uses a mid-match joker', () => {
    prepareSetup('')
    useMatchStore.getState().startMatch()
    expect(useMatchStore.getState().setJoker('  ', true, true)).toMatchObject({ ok: false })
    expect(useMatchStore.getState().setJoker('b2', true, true)).toMatchObject({ ok: false })
    expect(useMatchStore.getState().setJoker('Jay', true, true)).toEqual({ ok: true })
    const match = useMatchStore.getState().match!
    const joker = match.team1.players.at(-1)!
    expect(match.team2.players.at(-1)?.id).toBe(joker.id)
    expect(joker.poolId).toBeTruthy()
    expect(match.joker).toEqual({ playerId: joker.id, canBat: true, canBowl: true })
    expect(useMatchStore.getState().setJoker('Second', true, true)).toEqual({ ok: false, error: 'This match already has a joker' })

    useMatchStore.getState().selectOpeningBatsmen(joker.id, match.team1.players[0]!.id)
    useMatchStore.getState().selectBowler(joker.id)
    useMatchStore.getState().recordRun(4)
    const derived = deriveForInnings(match, useMatchStore.getState().innings, 0)
    expect(derived.batting[joker.id]?.runs).toBe(4)
    expect(derived.bowling[joker.id]?.runs).toBe(4)
    expect(match.team2.players.some((player) => player.id === joker.id)).toBe(true)
  })

  it('removes an uninvolved joker and refuses removal after batting, bowling, or fielding', () => {
    prepareSetup('Jay')
    useMatchStore.getState().startMatch()
    let match = useMatchStore.getState().match!
    const jokerId = match.joker!.playerId
    expect(useMatchStore.getState().removeJoker()).toEqual({ ok: true })
    expect(useMatchStore.getState().match?.joker).toBeUndefined()
    expect(useMatchStore.getState().match?.team1.players.some((player) => player.id === jokerId)).toBe(false)
    expect(useMatchStore.getState().match?.team2.players.some((player) => player.id === jokerId)).toBe(false)
    expect(useMatchStore.getState().removeJoker()).toEqual({ ok: false, error: 'There is no joker in this match' })

    for (const kind of ['batted', 'bowled', 'fielded']) {
      prepareSetup('Jay')
      useMatchStore.getState().startMatch()
      match = useMatchStore.getState().match!
      const activeJokerId = match.joker!.playerId
      const events: InningsEvent[] = kind === 'batted'
        ? [{ id: 'open', type: 'openers', strikerId: activeJokerId, nonStrikerId: match.team1.players[0]!.id }]
        : kind === 'bowled'
          ? [{ id: 'bowl', type: 'ball', bowlerId: activeJokerId, delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 }]
          : [{ id: 'field', type: 'ball', bowlerId: match.team2.players[0]!.id, delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'caught', outId: match.team1.players[0]!.id, fielderId: activeJokerId } }]
      useMatchStore.setState({ innings: [innings('t1', 't2', events)], matchStatus: 'live' })
      expect(useMatchStore.getState().removeJoker()).toEqual({ ok: false, error: 'The joker already played. Turn off Can bat and Can bowl instead.' })
    }
  })

  it('keeps undo and redo working after each joker action', () => {
    const verifyUndoRedo = (kind: 'update' | 'add' | 'remove') => {
      prepareSetup(kind === 'add' ? '' : 'Jay')
      useMatchStore.getState().startMatch()
      if (kind === 'add') expect(useMatchStore.getState().setJoker('Jay', true, true).ok).toBe(true)
      if (kind === 'update') expect(useMatchStore.getState().updateJokerSettings({ canBowl: false }).ok).toBe(true)
      if (kind === 'remove') expect(useMatchStore.getState().removeJoker().ok).toBe(true)
      const match = useMatchStore.getState().match!
      useMatchStore.getState().selectOpeningBatsmen(match.team1.players[0]!.id, match.team1.players[1]!.id)
      useMatchStore.getState().selectBowler(match.team2.players[0]!.id)
      useMatchStore.getState().recordRun(1)
      useMatchStore.getState().undoLastBall()
      expect(useMatchStore.getState().redoStack).toHaveLength(1)
      useMatchStore.getState().redoLastBall()
      expect(deriveForInnings(useMatchStore.getState().match!, useMatchStore.getState().innings, 0).score.runs).toBe(1)
    }
    verifyUndoRedo('update')
    verifyUndoRedo('add')
    verifyUndoRedo('remove')
  })

  it('marks joker and captain on both innings summary rows and preserves old and joker matches on resume and backup import', () => {
    const match = makeMatch()
    const firstInnings = innings('t1', 't2', [{ id: 'o', type: 'openers', strikerId: 'joker', nonStrikerId: 'a1' }])
    const firstRows = getInningsSummary(match, [firstInnings], 0).batting
    expect(firstRows.find((row) => row.id === 'joker')).toMatchObject({ isJoker: true, isCaptain: false })
    expect(firstRows.find((row) => row.id === 'a1')).toMatchObject({ isJoker: false, isCaptain: true })
    const bowlingRows = getInningsSummary(match, [innings('t1', 't2', [
      { id: 'o-bowl', type: 'openers', strikerId: 'a1', nonStrikerId: 'a2' },
      { id: 'b-bowl', type: 'ball', bowlerId: 'joker', delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 },
    ])], 0).bowling
    expect(bowlingRows.find((row) => row.id === 'joker')).toMatchObject({ isJoker: true, isCaptain: false })
    expect(rulesFromMatch({ ...match, joker: undefined }).jokerEnabled).toBe(false)

    const oldMatch = { ...match, joker: undefined }
    saveCurrentMatch({ match: oldMatch, innings: [firstInnings], currentInningsIndex: 0, matchStatus: 'live' })
    useMatchStore.getState().initApp()
    useMatchStore.getState().resumeMatch()
    expect(useMatchStore.getState().screen).toBe('live')
    expect(getInningsSummary(oldMatch, [firstInnings], 0).runs).toBe(0)

    useMatchStore.setState({ match, innings: [innings('t1', 't2', [])], currentInningsIndex: 0, matchStatus: 'live' })
    expect(useMatchStore.getState().updateJokerSettings({ canBat: false, canBowl: false })).toEqual({ ok: true })
    const updatedJokerMatch = useMatchStore.getState().match!
    saveCurrentMatch({ match: updatedJokerMatch, innings: useMatchStore.getState().innings, currentInningsIndex: 0, matchStatus: 'live' })
    useMatchStore.getState().initApp()
    useMatchStore.getState().resumeMatch()
    expect(useMatchStore.getState().match?.joker).toEqual({ playerId: 'joker', canBat: false, canBowl: false })

    const historyEntry = {
      id: 'joker-history', date: '2025-01-01T00:00:00.000Z', winnerName: 'Team 1', resultText: 'won',
      team1Name: 'Team 1', team1Score: '0 / 0', team2Name: 'Team 2', team2Score: '0 / 0', match: updatedJokerMatch,
      innings: [firstInnings, innings('t2', 't1', [])],
    }
    useMatchStore.setState({ matchHistory: [historyEntry], playerPool: [], savedTeams: [] })
    const backup = useMatchStore.getState().exportHistoryBackup()
    useMatchStore.setState({ matchHistory: [], match: null, innings: [], matchStatus: 'setup' })
    expect(useMatchStore.getState().importHistoryBackup(backup).ok).toBe(true)
    expect(useMatchStore.getState().matchHistory[0]?.match?.joker).toEqual(updatedJokerMatch.joker)
  })
})
