import { beforeEach, describe, expect, it } from 'vitest'
import { defaultRules, deriveInnings, detectPreset, getMaxWickets, RULE_PRESETS, rulesFromMatch } from '../index'
import { useMatchStore } from '../../store/matchStore'
import { loadCurrentMatch } from '../../store/persistence'
import { buildBackup } from '../../store/backup'
import type { CompletedMatchSummary, Match } from '../../types'
import type { InningsEvent } from '../types'

const stored: Record<string, string> = {}
globalThis.localStorage = {
  getItem: (key: string) => stored[key] ?? null,
  setItem: (key: string, value: string) => { stored[key] = value },
  removeItem: (key: string) => { delete stored[key] },
  clear: () => { for (const key of Object.keys(stored)) delete stored[key] },
  length: 0,
  key: () => null,
} as unknown as Storage

function setupMatch() {
  useMatchStore.getState().updateSetupDraft({
    title: 'Rules test', overs: 2, wicketLimit: 3, playersPerTeam: 4,
    team1Name: 'Alpha', team1Players: ['A1', 'A2', 'A3', 'A4'],
    team2Name: 'Beta', team2Players: ['B1', 'B2', 'B3', 'B4'],
    tossWinnerTeam: 1, tossChoice: 'bat',
  })
  useMatchStore.getState().startMatch()
}

function chooseCrease() {
  const { match } = useMatchStore.getState()
  if (!match) throw new Error('Expected a match')
  useMatchStore.getState().selectOpeningBatsmen(match.team1.players[0]!.id, match.team1.players[1]!.id)
  useMatchStore.getState().selectBowler(match.team2.players[0]!.id)
  return match
}

describe('rule presets and configurable delivery rules', () => {
  beforeEach(() => {
    for (const key of Object.keys(stored)) delete stored[key]
    useMatchStore.setState({ ...useMatchStore.getInitialState(), setupDraft: useMatchStore.getInitialState().setupDraft })
  })

  it('detects standard and gully presets and marks any changed value custom', () => {
    expect(detectPreset(RULE_PRESETS.standard)).toBe('standard')
    expect(detectPreset(RULE_PRESETS.gully)).toBe('gully')
    expect(detectPreset({ ...RULE_PRESETS.standard, wideRuns: 2 })).toBe('custom')
  })

  it('uses the last-man wicket limit and allows the lone survivor to finish the innings', () => {
    expect(getMaxWickets({ ...defaultRules, wicketsPerInnings: 9 }, 4)).toBe(3)
    expect(getMaxWickets({ ...defaultRules, wicketsPerInnings: 9, lastManStands: true }, 4)).toBe(4)
    expect(getMaxWickets({ ...defaultRules, wicketsPerInnings: 9, jokerCanBat: false, jokerId: 'a4', lastManStands: true }, 4)).toBe(3)
    expect(getMaxWickets({ ...defaultRules, wicketsPerInnings: 2, lastManStands: true }, 4)).toBe(2)
    expect(getMaxWickets({ ...defaultRules, wicketsPerInnings: 0, lastManStands: true }, 0)).toBe(1)

    const rules = { ...defaultRules, overs: 5, wicketsPerInnings: 4, lastManStands: true }
    const ctx = { rules, battingPlayerIds: ['a1', 'a2', 'a3', 'a4'], players: Object.fromEntries(['a1', 'a2', 'a3', 'a4', 'b1'].map((id) => [id, { name: id }])) }
    const events: InningsEvent[] = [
      { id: 'o', type: 'openers', strikerId: 'a1', nonStrikerId: 'a2' },
      { id: 'w1', type: 'ball', bowlerId: 'b1', delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: 'a1', newBatterId: 'a3' } },
      { id: 'w2', type: 'ball', bowlerId: 'b1', delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: 'a3', newBatterId: 'a4' } },
      { id: 'w3', type: 'ball', bowlerId: 'b1', delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: 'a4' } },
    ]
    const lone = deriveInnings(events, ctx)
    expect(lone).toMatchObject({ isComplete: false, needsNewBatter: false, strikerId: 'a2', nonStrikerId: null, errors: [] })
    events.push({ id: 'lone-run', type: 'ball', bowlerId: 'b1', delivery: 'legal', batRuns: 1, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 })
    const afterLoneRun = deriveInnings(events, ctx)
    expect(afterLoneRun.balls.at(-1)?.nonStrikerId).toBe('')
    expect(afterLoneRun).toMatchObject({ strikerId: 'a2', nonStrikerId: null, batting: { a2: { runs: 1 } } })
    events.push({ id: 'w4', type: 'ball', bowlerId: 'b1', delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: 'a2' } })
    expect(deriveInnings(events, ctx)).toMatchObject({ isComplete: true, completeReason: 'allOut', score: { wickets: 4 } })
  })

  it('uses legacy defaults when rule fields are absent', () => {
    const match = { overs: 6, wicketLimit: 3, playersPerTeam: 4, team1: { id: 'a', name: 'A', players: [] }, team2: { id: 'b', name: 'B', players: [] }, tossWinnerId: 'a', battingFirstId: 'a' } as Match
    expect(rulesFromMatch(match)).toMatchObject({ freeHitAfterNoBall: true, freeHitAfterWide: false, wideRuns: 1, noBallRuns: 1 })
  })

  it('configures wide and no-ball totals, extras, and bowler charges from rules', () => {
    const base = { id: 'open', type: 'openers' as const, strikerId: 'a1', nonStrikerId: 'a2' }
    const ctx = (wideRuns: number, noBallRuns: number) => ({
      rules: { ...defaultRules, wideRuns, noBallRuns }, battingPlayerIds: ['a1', 'a2', 'a3'],
      players: { a1: { name: 'A1' }, a2: { name: 'A2' }, a3: { name: 'A3' }, bowl: { name: 'Bowler' } },
    })
    const wide0 = deriveInnings([base, { id: 'w0', type: 'ball', bowlerId: 'bowl', delivery: 'wide', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 }], ctx(0, 1))
    expect(wide0.score).toMatchObject({ runs: 0, legalBalls: 0, extras: { wides: 0, total: 0 } })
    expect(wide0.bowling.bowl?.runs).toBe(0)
    const wide2 = deriveInnings([base, { id: 'w2', type: 'ball', bowlerId: 'bowl', delivery: 'wide', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 }], ctx(2, 1))
    expect(wide2.score).toMatchObject({ runs: 2, extras: { wides: 2 } })
    expect(wide2.bowling.bowl?.runs).toBe(2)
    const noBall0 = deriveInnings([base, { id: 'n0', type: 'ball', bowlerId: 'bowl', delivery: 'noBall', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 }], ctx(1, 0))
    expect(noBall0.score).toMatchObject({ runs: 0, legalBalls: 0, extras: { noBalls: 0 } })
    const noBall2 = deriveInnings([base, { id: 'n2', type: 'ball', bowlerId: 'bowl', delivery: 'noBall', batRuns: 1, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 }], ctx(1, 2))
    expect(noBall2.score).toMatchObject({ runs: 3, extras: { noBalls: 2 } })
    expect(noBall2.bowling.bowl?.runs).toBe(3)
  })

  it('honors free-hit switches, carries a wide free hit through wides, and clears it on a legal ball', () => {
    const open: InningsEvent = { id: 'open', type: 'openers', strikerId: 'a1', nonStrikerId: 'a2' }
    const wide = (id: string): InningsEvent => ({ id, type: 'ball', bowlerId: 'bowl', delivery: 'wide', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 })
    const noBall: InningsEvent = { id: 'nb', type: 'ball', bowlerId: 'bowl', delivery: 'noBall', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 }
    const legal: InningsEvent = { id: 'legal', type: 'ball', bowlerId: 'bowl', delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 }
    const context = { rules: { ...defaultRules, freeHitAfterNoBall: false, freeHitAfterWide: true }, battingPlayerIds: ['a1', 'a2', 'a3'], players: { a1: { name: 'A1' }, a2: { name: 'A2' }, bowl: { name: 'Bowler' } } }
    const noBallResult = deriveInnings([open, noBall], context)
    expect(noBallResult.isFreeHitNext).toBe(false)
    const wideResult = deriveInnings([open, wide('w1'), wide('w2'), wide('w3'), legal], context)
    expect(wideResult.balls.map((ball) => ball.isFreeHit)).toEqual([false, true, true, true])
    expect(wideResult.isFreeHitNext).toBe(false)
  })

  it('stores draft rules, resumes them, and preserves them through backup import', () => {
    setupMatch()
    useMatchStore.getState().updateSetupDraft({ freeHitAfterNoBall: false, freeHitAfterWide: true, wideRuns: 2, noBallRuns: 0 })
    useMatchStore.getState().startMatch()
    const match = useMatchStore.getState().match!
    expect(match.rules).toMatchObject({ freeHitAfterNoBall: false, freeHitAfterWide: true, wideRuns: 2, noBallRuns: 0 })
    expect(loadCurrentMatch()?.match?.rules).toMatchObject(match.rules!)
    useMatchStore.getState().initApp()
    expect(useMatchStore.getState().match?.rules).toMatchObject(match.rules!)
    const entry: CompletedMatchSummary = {
      id: 'rules-backup', date: '2026-12-04T12:00:00Z', winnerName: '', resultText: '',
      team1Name: match.team1.name, team1Score: '', team2Name: match.team2.name, team2Score: '', match,
    }
    const backup = buildBackup([entry])
    const imported = useMatchStore.getState().importHistoryBackup(backup)
    expect(imported.ok).toBe(true)
    expect(useMatchStore.getState().matchHistory[0]?.match?.rules).toMatchObject(match.rules!)
  })

  it('applies draft presets and clamps max overs, recomputes live totals, and protects finished innings', () => {
    useMatchStore.getState().updateSetupDraft({ overs: 1, maxOversPerBowler: 1 })
    useMatchStore.getState().applyPresetToDraft('gully')
    expect(useMatchStore.getState().setupDraft).toMatchObject({ ...RULE_PRESETS.gully, maxOversPerBowler: 0 })
    setupMatch()
    const match = chooseCrease()
    const bowl = match.team2.players[0]!.id
    useMatchStore.getState().recordDelivery({ delivery: 'wide', wideExtraRuns: 0 })
    expect(useMatchStore.getState().updateMatchRules({ wideRuns: 2 }).ok).toBe(true)
    expect(deriveInnings(useMatchStore.getState().innings[0]!.events!, {
      rules: { ...defaultRules, wideRuns: 2 }, battingPlayerIds: match.team1.players.map((p) => p.id),
      players: Object.fromEntries([...match.team1.players, ...match.team2.players].map((p) => [p.id, { name: p.name }])),
    }).score.runs).toBe(2)
    useMatchStore.getState().endInningsEarly()
    const refused = useMatchStore.getState().updateMatchRules({ wideRuns: 1 })
    expect(refused).toMatchObject({ ok: false, error: 'That would change an innings that is already finished' })
    expect(useMatchStore.getState().updateMatchRules({ wideRuns: 3 }).ok).toBe(false)
    expect(useMatchStore.getState().updateMatchRules({ wideRuns: -1 }).ok).toBe(false)
    expect(bowl).toBeTruthy()
    expect(useMatchStore.getState().match?.rules?.wideRuns).toBe(2)
  })

  it('rejects a preset atomically when it would change finished wicket totals', () => {
    setupMatch()
    const match = chooseCrease()
    useMatchStore.getState().updateMatchRules({ freeHitAfterNoBall: false })
    useMatchStore.getState().recordDelivery({ delivery: 'noBall' })
    const current = useMatchStore.getState()
    const innings = [...current.innings]
    innings[0] = { ...innings[0]!, events: [...innings[0]!.events!, {
      id: 'caught-after-no-ball', type: 'ball', bowlerId: match.team2.players[0]!.id, delivery: 'legal',
      batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0,
      wicket: { kind: 'caught', outId: match.team1.players[0]!.id, newBatterId: match.team1.players[2]!.id },
    }] }
    useMatchStore.setState({ innings })
    useMatchStore.getState().endInningsEarly()
    const result = useMatchStore.getState().applyPresetToMatch('standard')
    expect(result).toMatchObject({ ok: false, error: 'That would change an innings that is already finished' })
    expect(useMatchStore.getState().match?.rules?.freeHitAfterNoBall).toBe(false)
  })
})
