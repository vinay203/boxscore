import { beforeEach, describe, expect, it } from 'vitest'
import { deriveInnings, rulesFromMatch } from '../index'
import { deriveForInnings } from '../adapter'
import { useMatchStore } from '../../store/matchStore'
import { getInningsSummary, getMatchResultFromState } from '../views'
import type { InningsEvent } from '../types'
import type { Match } from '../../types'

const storage: Record<string, string> = {}
globalThis.localStorage = {
  getItem: (key: string) => storage[key] ?? null,
  setItem: (key: string, value: string) => { storage[key] = value },
  removeItem: (key: string) => { delete storage[key] },
  clear: () => { for (const key of Object.keys(storage)) delete storage[key] },
  length: 0,
  key: () => null,
} as unknown as Storage

function startLmsMatch(overs = 3) {
  useMatchStore.getState().updateSetupDraft({
    title: 'Last man test', overs, wicketLimit: 4, playersPerTeam: 4,
    team1Name: 'Alpha', team1Players: ['A1', 'A2', 'A3', 'A4'],
    team2Name: 'Beta', team2Players: ['B1', 'B2', 'B3', 'B4'],
    tossWinnerTeam: 1, tossChoice: 'bat', lastManStands: true,
  })
  useMatchStore.getState().startMatch()
  const match = useMatchStore.getState().match!
  useMatchStore.getState().selectOpeningBatsmen(match.team1.players[0]!.id, match.team1.players[1]!.id)
  useMatchStore.getState().selectBowler(match.team2.players[0]!.id)
  return match
}

function takeThreeWickets(match: Match) {
  const [a1, , a3, a4] = match.team1.players
  useMatchStore.getState().recordWicket('bowled', a1!.id, a3!.id)
  useMatchStore.getState().recordWicket('bowled', a3!.id, a4!.id)
  useMatchStore.getState().recordWicket('bowled', a4!.id, '')
}

describe('last man stands', () => {
  beforeEach(() => {
    for (const key of Object.keys(storage)) delete storage[key]
    useMatchStore.setState(useMatchStore.getInitialState())
  })

  it('does not swap a lone batter on odd runs, swapEnds, or the over end', () => {
    const match = startLmsMatch(1)
    takeThreeWickets(match)
    const loneId = match.team1.players[1]!.id
    const events: InningsEvent[] = [...useMatchStore.getState().innings[0]!.events!]
    events.push({ id: 'odd', type: 'ball', bowlerId: match.team2.players[0]!.id, delivery: 'legal', batRuns: 1, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 })
    events.push({ id: 'manual-swap', type: 'swapEnds' })
    for (let i = 0; i < 3; i++) events.push({ id: `dot-${i}`, type: 'ball', bowlerId: match.team2.players[0]!.id, delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 })
    const derived = deriveInnings(events, {
      rules: { ...rulesFromMatch(match), overs: 2, wicketsPerInnings: 4 },
      battingPlayerIds: match.team1.players.map((player) => player.id),
      players: Object.fromEntries([...match.team1.players, ...match.team2.players].map((player) => [player.id, { name: player.name }])),
    })
    expect(derived.strikerId).toBe(loneId)
    expect(derived.nonStrikerId).toBeNull()
    expect(derived.balls.slice(3).every((ball) => ball.nonStrikerId === '')).toBe(true)
    expect(derived.isComplete).toBe(false)
  })

  it('enters lone-batter mode when the last wicket is on an over-ending ball', () => {
    const match = startLmsMatch(2)
    const [a1, a2, a3, a4] = match.team1.players
    const bowlerId = match.team2.players[0]!.id
    const ball = (id: string, outId?: string, newBatterId?: string): InningsEvent => ({
      id, type: 'ball', bowlerId, delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0,
      ...(outId ? { wicket: { kind: 'bowled' as const, outId, newBatterId } } : {}),
    })
    const events: InningsEvent[] = [
      { id: 'open', type: 'openers', strikerId: a1!.id, nonStrikerId: a2!.id },
      ball('w1', a1!.id, a3!.id), ball('w2', a3!.id, a4!.id),
      ball('dot3'), ball('dot4'), ball('dot5'), ball('w3', a4!.id),
    ]
    const result = deriveInnings(events, {
      rules: { ...rulesFromMatch(match), overs: 2 }, battingPlayerIds: match.team1.players.map((player) => player.id),
      players: Object.fromEntries([...match.team1.players, ...match.team2.players].map((player) => [player.id, { name: player.name }])),
    })
    expect(result).toMatchObject({ strikerId: a2!.id, nonStrikerId: null, needsNewBatter: false, needsNewBowler: true, isComplete: false })
  })

  it('rejects swap and retire when alone, and dismissal ends the innings', () => {
    const match = startLmsMatch()
    takeThreeWickets(match)
    expect(useMatchStore.getState().swapBatsmen()).toEqual({ ok: false, error: 'No partner to swap with' })
    expect(useMatchStore.getState().retireBatsman(true, '')).toEqual({ ok: false, error: 'The last batter cannot retire' })
    const loneId = match.team1.players[1]!.id
    expect(useMatchStore.getState().recordDismissal('retiredOut', loneId, '').ok).toBe(true)
    expect(useMatchStore.getState().matchStatus).toBe('innings_break')
    expect(deriveForInnings(match, useMatchStore.getState().innings, 0).completeReason).toBe('allOut')
  })

  it('ignores retired-hurt for the lone batter and only allows his dismissal', () => {
    const match = startLmsMatch()
    takeThreeWickets(match)
    const events = [...useMatchStore.getState().innings[0]!.events!,
      { id: 'hurt-lone', type: 'retiredHurt' as const, batterId: match.team1.players[1]!.id },
      { id: 'wrong-out', type: 'ball' as const, bowlerId: match.team2.players[0]!.id, delivery: 'legal' as const, batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'runOut' as const, outId: match.team1.players[0]!.id } },
    ]
    const derived = deriveInnings(events, {
      rules: { ...rulesFromMatch(match), wicketsPerInnings: 4 }, battingPlayerIds: match.team1.players.map((player) => player.id),
      players: Object.fromEntries([...match.team1.players, ...match.team2.players].map((player) => [player.id, { name: player.name }])),
    })
    expect(derived.errors).toContain('The last batter cannot retire')
    expect(derived.errors).toContain('Only the striker can be dismissed when batting alone')
    expect(derived.isComplete).toBe(false)
    expect(derived.strikerId).toBe(match.team1.players[1]!.id)
  })

  it('keeps regular three-wicket all-out behaviour when the rule is off', () => {
    const match = startLmsMatch()
    const normalRules = { ...rulesFromMatch(match), lastManStands: false }
    const players = match.team1.players.map((player) => player.id)
    const events: InningsEvent[] = [
      { id: 'open', type: 'openers', strikerId: players[0]!, nonStrikerId: players[1]! },
      { id: 'w1', type: 'ball', bowlerId: match.team2.players[0]!.id, delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: players[0]!, newBatterId: players[2]! } },
      { id: 'w2', type: 'ball', bowlerId: match.team2.players[0]!.id, delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: players[2]!, newBatterId: players[3]! } },
      { id: 'w3', type: 'ball', bowlerId: match.team2.players[0]!.id, delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: players[3]! } },
    ]
    expect(deriveInnings(events, { rules: normalRules, battingPlayerIds: players, players: Object.fromEntries(players.map((id) => [id, { name: id }])) })).toMatchObject({ isComplete: true, score: { wickets: 3 }, completeReason: 'allOut' })
  })

  it('supports a live rule change, undo/redo, resume, and preset reset', () => {
    useMatchStore.getState().updateSetupDraft({
      title: 'Rule change test', overs: 3, wicketLimit: 4, playersPerTeam: 4,
      team1Name: 'Alpha', team1Players: ['A1', 'A2', 'A3', 'A4'],
      team2Name: 'Beta', team2Players: ['B1', 'B2', 'B3', 'B4'], tossWinnerTeam: 1, tossChoice: 'bat',
    })
    useMatchStore.getState().startMatch()
    let match = useMatchStore.getState().match!
    useMatchStore.getState().selectOpeningBatsmen(match.team1.players[0]!.id, match.team1.players[1]!.id)
    useMatchStore.getState().selectBowler(match.team2.players[0]!.id)
    expect(useMatchStore.getState().updateMatchRules({ lastManStands: true }).ok).toBe(true)
    match = useMatchStore.getState().match!
    takeThreeWickets(match)
    expect(deriveForInnings(match, useMatchStore.getState().innings, 0).nonStrikerId).toBeNull()
    useMatchStore.getState().undoLastBall()
    expect(deriveForInnings(match, useMatchStore.getState().innings, 0).nonStrikerId).not.toBeNull()
    useMatchStore.getState().redoLastBall()
    expect(deriveForInnings(match, useMatchStore.getState().innings, 0).nonStrikerId).toBeNull()
    useMatchStore.getState().initApp()
    match = useMatchStore.getState().match!
    expect(match.rules?.lastManStands).toBe(true)
    expect(useMatchStore.getState().updateMatchRules({ lastManStands: false }).ok).toBe(true)
    match = useMatchStore.getState().match!
    expect(deriveForInnings(match, useMatchStore.getState().innings, 0)).toMatchObject({ isComplete: true, completeReason: 'allOut' })
    useMatchStore.getState().applyPresetToDraft('standard')
    expect(useMatchStore.getState().setupDraft.lastManStands).toBe(false)
  })

  it('refuses to change last-man stands when a previous innings finished by all-out', () => {
    const match = startLmsMatch()
    useMatchStore.getState().updateMatchRules({ lastManStands: false })
    const [a1, , a3, a4] = match.team1.players
    useMatchStore.getState().recordWicket('bowled', a1!.id, a3!.id)
    useMatchStore.getState().recordWicket('bowled', a3!.id, a4!.id)
    useMatchStore.getState().recordWicket('bowled', a4!.id, '')
    expect(useMatchStore.getState().matchStatus).toBe('innings_break')
    expect(useMatchStore.getState().updateMatchRules({ lastManStands: true })).toEqual({ ok: false, error: 'That would change an innings that is already finished' })
  })

  it('ends a lone-batter chase when the target is reached', () => {
    const match = startLmsMatch(3)
    const players = match.team1.players.map((player) => player.id)
    const bowler = match.team2.players[0]!.id
    const events: InningsEvent[] = [
      { id: 'open', type: 'openers', strikerId: players[0]!, nonStrikerId: players[1]! },
      { id: 'w1', type: 'ball', bowlerId: bowler, delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: players[0]!, newBatterId: players[2]! } },
      { id: 'w2', type: 'ball', bowlerId: bowler, delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: players[2]!, newBatterId: players[3]! } },
      { id: 'w3', type: 'ball', bowlerId: bowler, delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: players[3]! } },
      { id: 'win', type: 'ball', bowlerId: bowler, delivery: 'legal', batRuns: 2, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 },
    ]
    const result = deriveInnings(events, { rules: rulesFromMatch(match), battingPlayerIds: players, target: 2, players: Object.fromEntries(players.map((id) => [id, { name: id }])) })
    expect(result).toMatchObject({ isComplete: true, completeReason: 'targetChased', score: { runs: 2 } })
  })

  it('uses the last-man wicket limit when reporting a chase result', () => {
    const match = startLmsMatch()
    const base = useMatchStore.getState().innings[0]!
    const [b1, b2, b3, b4] = match.team2.players
    const innings = [
      { ...base, id: 'first', events: [{ id: 'first-runs', type: 'penalty' as const, runs: 10 }] },
      { ...base, id: 'second', battingTeamId: match.team2.id, bowlingTeamId: match.team1.id, events: [
        { id: 'open-second', type: 'openers' as const, strikerId: b1!.id, nonStrikerId: b2!.id },
        { id: 'second-wicket', type: 'ball' as const, bowlerId: match.team1.players[0]!.id, delivery: 'legal' as const, batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled' as const, outId: b1!.id, newBatterId: b3!.id } },
        { id: 'third-wicket', type: 'ball' as const, bowlerId: match.team1.players[0]!.id, delivery: 'legal' as const, batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled' as const, outId: b3!.id, newBatterId: b4!.id } },
        { id: 'chase-runs', type: 'penalty' as const, runs: 11 },
      ] },
    ]
    expect(getMatchResultFromState(match, innings).text).toBe('Beta won by 2 wickets (16 balls left)')
  })

  it('returns a retired-hurt batter to batting while preserving stats and orders available choices', () => {
    const match = startLmsMatch()
    const [a1, a2, a3, a4] = match.team1.players
    const bowler = match.team2.players[0]!.id
    const events: InningsEvent[] = [
      { id: 'open', type: 'openers', strikerId: a1!.id, nonStrikerId: a2!.id },
      { id: 'four', type: 'ball', bowlerId: bowler, delivery: 'legal', batRuns: 4, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 },
      { id: 'hurt', type: 'retiredHurt', batterId: a1!.id, replacementId: a3!.id },
      { id: 'out-a3', type: 'ball', bowlerId: bowler, delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: a3!.id, newBatterId: a1!.id } },
    ]
    const allInnings = [{ ...useMatchStore.getState().innings[0]!, events }]
    const summary = getInningsSummary(match, allInnings, 0)
    expect(summary.batting.find((player) => player.id === a1!.id)).toMatchObject({ runs: 4, balls: 1, status: 'batting', dismissalText: 'not out' })
    expect(summary.remainingBatsmen.map((player) => player.id)).toEqual([a4!.id])
    const notReplaced = getInningsSummary(match, [{ ...allInnings[0]!, events: events.slice(0, 3) }], 0)
    expect(notReplaced.remainingBatsmen.map((player) => [player.id, player.status])).toEqual([
      [a4!.id, 'didNotBat'], [a1!.id, 'retiredHurt'],
    ])
    const returnedOut = [...events, { id: 'out-returned', type: 'ball' as const, bowlerId: bowler, delivery: 'legal' as const, batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled' as const, outId: a1!.id, newBatterId: a3!.id } }]
    const outSummary = getInningsSummary(match, [{ ...allInnings[0]!, events: returnedOut }], 0)
    expect(outSummary.remainingBatsmen.map((player) => player.id)).not.toContain(a1!.id)
    expect(outSummary.batting.find((player) => player.id === a1!.id)?.status).toBe('out')
    const invalidReturn = [...returnedOut, { id: 'try-out-again', type: 'ball' as const, bowlerId: bowler, delivery: 'legal' as const, batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled' as const, outId: a3!.id, newBatterId: a1!.id } }]
    expect(deriveInnings(invalidReturn, { rules: rulesFromMatch(match), battingPlayerIds: match.team1.players.map((player) => player.id), players: Object.fromEntries([...match.team1.players, ...match.team2.players].map((player) => [player.id, { name: player.name }])) }).errors).toContain('batter cannot come in')
  })
})
