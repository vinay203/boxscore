import { beforeEach, describe, expect, it } from 'vitest'
import { getCommentary, getKeeper, getLiveInfo, getStumpedFielderPreselect } from '../index'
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

describe('live info and commentary', () => {
  beforeEach(() => {
    for (const key of Object.keys(storage)) delete storage[key]
    useMatchStore.setState(useMatchStore.getInitialState())
  })

  it('calculates first innings rates and partnership from engine state', () => {
    useMatchStore.getState().updateSetupDraft({ overs: 2, playersPerTeam: 3, team1Name: 'Alpha', team1Players: ['A1', 'A2', 'A3'], team2Name: 'Beta', team2Players: ['B1', 'B2', 'B3'], tossWinnerTeam: 1, tossChoice: 'bat' })
    useMatchStore.getState().startMatch()
    const match = useMatchStore.getState().match!
    useMatchStore.getState().selectOpeningBatsmen(match.team1.players[0]!.id, match.team1.players[1]!.id)
    useMatchStore.getState().selectBowler(match.team2.players[0]!.id)
    let state = useMatchStore.getState()
    expect(getLiveInfo(match, state.innings, 0).crr).toBeNull()
    useMatchStore.getState().recordRun(2)
    state = useMatchStore.getState()
    expect(getLiveInfo(match, state.innings, 0)).toMatchObject({ runs: 2, legalBalls: 1, crr: 12, projected: 24, partnership: { runs: 2, balls: 1 } })
    expect(getCommentary(match, state.innings, 0)).toMatchObject([{ kind: 'ball', label: '1.1', text: 'B1 to A1, 2 runs', isWicket: false, isBoundary: false }])
  })

  it('uses the first keeper only for stumped-fielder preselection', () => {
    const team = { id: 'b', name: 'B', players: [
      { id: 'p1', name: 'One' }, { id: 'p2', name: 'Keeper', role: 'wicketkeeper' as const },
      { id: 'p3', name: 'Keeper 2', role: 'wicketkeeper' as const },
    ] }
    expect(getKeeper(team)?.id).toBe('p2')
    expect(getKeeper({ ...team, players: [team.players[0]!] })).toBeUndefined()
    expect(getStumpedFielderPreselect('stumped', team)).toBe('p2')
    expect(getStumpedFielderPreselect('caught', team)).toBe('')
    expect(getStumpedFielderPreselect('stumped', team, 'p1')).toBe('p1')
  })
})
