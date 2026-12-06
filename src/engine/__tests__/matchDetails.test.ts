import { beforeEach, describe, expect, it } from 'vitest'
import { useMatchStore } from '../../store/matchStore'
import { getMatchDay, buildStats } from '../../stats'
import { buildBackup } from '../../store/backup'

const storage: Record<string, string> = {}
globalThis.localStorage = {
  getItem: (key: string) => storage[key] ?? null,
  setItem: (key: string, value: string) => { storage[key] = value },
  removeItem: (key: string) => { delete storage[key] },
  clear: () => { for (const key of Object.keys(storage)) delete storage[key] },
  length: 0,
  key: () => null,
} as unknown as Storage

describe('match details', () => {
  beforeEach(() => {
    for (const key of Object.keys(storage)) delete storage[key]
    useMatchStore.setState(useMatchStore.getInitialState())
  })

  it('stores trimmed setup details and uses the chosen date when a match finishes', () => {
    const playedAt = new Date(2026, 11, 5, 12).toISOString()
    useMatchStore.getState().updateSetupDraft({
      overs: 2, wicketLimit: 2, playersPerTeam: 3, team1Name: 'Alpha', team1Players: ['A1', 'A2', 'A3'],
      team2Name: 'Beta', team2Players: ['B1', 'B2', 'B3'], tossWinnerTeam: 1, tossChoice: 'bat',
      venue: '  Ground  ', scorer: '  Sam  ', umpire: '', playedAt,
    })
    useMatchStore.getState().startMatch()
    let match = useMatchStore.getState().match!
    expect(match.details).toEqual({ venue: 'Ground', scorer: 'Sam', playedAt })
    useMatchStore.getState().selectOpeningBatsmen(match.team1.players[0]!.id, match.team1.players[1]!.id)
    useMatchStore.getState().selectBowler(match.team2.players[0]!.id)
    useMatchStore.getState().endInningsEarly()
    useMatchStore.getState().startSecondInnings()
    match = useMatchStore.getState().match!
    useMatchStore.getState().selectOpeningBatsmen(match.team2.players[0]!.id, match.team2.players[1]!.id)
    useMatchStore.getState().selectBowler(match.team1.players[0]!.id)
    useMatchStore.getState().endInningsEarly()
    const entry = useMatchStore.getState().matchHistory[0]!
    expect(entry.date).toBe(playedAt)
    expect(getMatchDay(entry)).toBe('2026-12-05')
    expect(buildStats([entry], []).days).toContain('2026-12-05')
    const backup = buildBackup([entry])
    useMatchStore.getState().importHistoryBackup(backup)
    expect(useMatchStore.getState().matchHistory[0]?.match?.details).toEqual(entry.match?.details)
  })

  it('validates edited dates and removes empty detail fields', () => {
    useMatchStore.getState().updateSetupDraft({ overs: 1, playersPerTeam: 3, team1Name: 'A', team1Players: ['A1', 'A2', 'A3'], team2Name: 'B', team2Players: ['B1', 'B2', 'B3'], tossWinnerTeam: 1, tossChoice: 'bat' })
    useMatchStore.getState().startMatch()
    expect(useMatchStore.getState().updateMatchDetails({ playedAt: 'bad-date' })).toMatchObject({ ok: false })
    expect(useMatchStore.getState().updateMatchDetails({ venue: '', scorer: ' Lee ' })).toEqual({ ok: true })
    expect(useMatchStore.getState().match?.details).toMatchObject({ scorer: 'Lee' })
    expect(useMatchStore.getState().match?.details?.venue).toBeUndefined()
  })
})
