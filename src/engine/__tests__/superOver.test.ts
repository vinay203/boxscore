import { beforeEach, describe, expect, it } from 'vitest'
import { buildSuperOverDraft, isTiedMatch } from '../index'
import { useMatchStore } from '../../store/matchStore'
import { buildBackup, parseBackup } from '../../store/backup'
import { buildStats } from '../../stats/stats'

const stored: Record<string, string> = {}
globalThis.localStorage = {
  getItem: (key: string) => stored[key] ?? null,
  setItem: (key: string, value: string) => { stored[key] = value },
  removeItem: (key: string) => { delete stored[key] },
  clear: () => { for (const key of Object.keys(stored)) delete stored[key] },
  length: 0,
  key: () => null,
} as unknown as Storage

function finishTiedMatch() {
  const store = useMatchStore.getState()
  store.updateSetupDraft({
    title: 'Tie test', overs: 2, wicketLimit: 2, playersPerTeam: 3,
    team1Name: 'Alpha', team1Players: ['A1', 'A2', 'A3'],
    team2Name: 'Beta', team2Players: ['B1', 'B2', 'B3'],
    tossWinnerTeam: 1, tossChoice: 'bat',
  })
  store.startMatch()
  let match = useMatchStore.getState().match!
  useMatchStore.getState().selectOpeningBatsmen(match.team1.players[0]!.id, match.team1.players[1]!.id)
  useMatchStore.getState().selectBowler(match.team2.players[0]!.id)
  useMatchStore.getState().endInningsEarly()
  useMatchStore.getState().startSecondInnings()
  match = useMatchStore.getState().match!
  useMatchStore.getState().selectOpeningBatsmen(match.team2.players[0]!.id, match.team2.players[1]!.id)
  useMatchStore.getState().selectBowler(match.team1.players[0]!.id)
  useMatchStore.getState().endInningsEarly()
  return useMatchStore.getState().matchHistory[0]!
}

describe('Super Over helpers', () => {
  beforeEach(() => {
    for (const key of Object.keys(stored)) delete stored[key]
    useMatchStore.setState(useMatchStore.getInitialState())
  })

  it('recognizes tied finished matches and safely rejects unusable or unfinished entries', () => {
    const tied = finishTiedMatch()
    expect(isTiedMatch(tied)).toBe(true)
    expect(isTiedMatch({ ...tied, resultText: 'Alpha won' })).toBe(true)
    expect(isTiedMatch({ ...tied, innings: tied.innings?.slice(0, 1) })).toBe(false)
    expect(isTiedMatch({ ...tied, match: undefined })).toBe(false)
    expect(isTiedMatch({ ...tied, innings: [{ damaged: true }, { damaged: true }] } as never)).toBe(false)
  })

  it('builds a one-over draft using the original squad order and toss order', () => {
    const tied = finishTiedMatch()
    const draft = buildSuperOverDraft(tied, [])
    expect(draft).toMatchObject({ overs: 1, wicketLimit: 2, playersPerTeam: 3, team1Name: 'Alpha', team2Name: 'Beta', team1Players: ['A1', 'A2', 'A3'], team2Players: ['B1', 'B2', 'B3'], tossWinnerTeam: 2, tossChoice: 'bat', maxOversPerBowler: 0, lastManStands: false })
  })

  it('starts a Super Over from history at setup step three', () => {
    const tied = finishTiedMatch()
    expect(useMatchStore.getState().startSuperOver('missing')).toMatchObject({ ok: false })
    expect(useMatchStore.getState().startSuperOver(tied.id)).toEqual({ ok: true })
    const state = useMatchStore.getState()
    expect(state).toMatchObject({ screen: 'setup', setupInitialStep: 3, setupStep: 3 })
    expect(state.setupDraft).toMatchObject({ overs: 1, wicketLimit: 2, superOverOf: tied.id, tossChoice: 'bat' })
    useMatchStore.getState().startMatch()
    expect(useMatchStore.getState().match?.superOverOf).toBe(tied.id)
    expect(useMatchStore.getState().setupInitialStep).toBe(1)
  })

  it('round-trips Super Over flags and excludes Super Overs from player stats', () => {
    const tied = finishTiedMatch()
    const superOver = { ...tied, id: 'super-over', isSuperOver: true, superOverOf: tied.id }
    const parsed = parseBackup(buildBackup([superOver]), [])
    expect(parsed.ok && parsed.added[0]).toMatchObject({ isSuperOver: true, superOverOf: tied.id })
    const normalStats = buildStats([tied], [])
    const withSuperOverStats = buildStats([tied, superOver], [])
    expect(withSuperOverStats.players.map((player) => [player.key, player.matches, player.batting.runs])).toEqual(
      normalStats.players.map((player) => [player.key, player.matches, player.batting.runs]),
    )
    expect(buildStats([superOver], []).players).toEqual([])
  })

  it('does not create placeholders for empty Super Over player boxes', () => {
    const tied = finishTiedMatch()
    useMatchStore.getState().startSuperOver(tied.id)
    useMatchStore.getState().updateSetupDraft({ team1Players: ['A1', 'A2', ''] })
    useMatchStore.getState().startMatch()
    expect(useMatchStore.getState().match?.team1.players).toHaveLength(2)
    expect(useMatchStore.getState().match?.team1.players.some((player) => /^Player \d+$/i.test(player.name))).toBe(false)
  })
})
