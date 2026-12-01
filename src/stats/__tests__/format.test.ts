import { beforeEach, describe, expect, it } from 'vitest'
import type { CompletedMatchSummary, Innings, Match, Player, PoolPlayer, Team } from '../../types'
import type { InningsEvent } from '../../engine/types'
import { useMatchStore } from '../../store/matchStore'
import {
  buildStats,
  formatBattingLine,
  formatBowlingLine,
  formatDayCapsLine,
  formatFieldingLine,
  getDayCaps,
  groupHistoryByDay,
  type PlayerStats,
} from '../index'

const mockStorage: Record<string, string> = {}
globalThis.localStorage = {
  getItem: (key: string) => mockStorage[key] ?? null,
  setItem: (key: string, value: string) => { mockStorage[key] = value },
  removeItem: (key: string) => { delete mockStorage[key] },
  clear: () => { Object.keys(mockStorage).forEach((key) => delete mockStorage[key]) },
  length: 0,
  key: () => null,
} as unknown as Storage

beforeEach(() => {
  Object.keys(mockStorage).forEach((key) => delete mockStorage[key])
  useMatchStore.setState({ matchHistory: [], playerPool: [], savedTeams: [], match: null, innings: [], currentInningsIndex: 0, matchStatus: 'setup' })
})

function stat(overrides: Partial<PlayerStats> = {}): PlayerStats {
  return {
    key: 'p', name: 'Player', matches: 1,
    batting: { innings: 3, notOuts: 1, runs: 45, balls: 32, fours: 5, sixes: 2, highScore: 45, highScoreNotOut: true, fifties: 0, hundreds: 0, average: 22.54, strikeRate: 140.24 },
    bowling: { innings: 2, legalBalls: 36, oversDisplay: '6.0', runs: 41, wickets: 3, maidens: 0, wides: 2, noBalls: 1, bouncers: 0, best: { wickets: 3, runs: 12 }, economy: 6.84, average: 13.66, strikeRate: 12, threeWickets: 1 },
    fielding: { catches: 3, stumpings: 1, runOuts: 2 }, potm: 0,
    ...overrides,
  }
}

function player(id: string, name: string): Player { return { id, name } }
function team(id: string, name: string, players: Player[]): Team { return { id, name, players } }

function finishedEntry(id: string, date: string, batRuns: number, wicket = false): CompletedMatchSummary {
  const batter = player(`${id}-bat`, 'Kiran')
  const nonStriker = player(`${id}-other`, 'Batter 2')
  const nextBatter = player(`${id}-next`, 'Batter 3')
  const bowler = player(`${id}-bowl`, 'Arun')
  const keeper = player(`${id}-keeper`, 'Keeper')
  const match: Match = {
    overs: 2, wicketLimit: 2, playersPerTeam: 3,
    team1: team('t1', 'Team 1', [batter, nonStriker, nextBatter]),
    team2: team('t2', 'Team 2', [bowler, keeper]),
    tossWinnerId: 't1', battingFirstId: 't1',
  }
  const events: InningsEvent[] = [{ id: `${id}-open`, type: 'openers', strikerId: batter.id, nonStrikerId: nonStriker.id }]
  if (batRuns) events.push({ id: `${id}-run`, type: 'ball', bowlerId: bowler.id, delivery: 'legal', batRuns, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0 })
  if (wicket) events.push({ id: `${id}-wicket`, type: 'ball', bowlerId: bowler.id, delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'caught', outId: batter.id, newBatterId: nextBatter.id, fielderId: keeper.id } })
  const innings: Innings = {
    battingTeamId: 't1', bowlingTeamId: 't2', currentBatsmanIds: [nextBatter.id, nonStriker.id],
    currentBowlerId: bowler.id, status: 'complete', pendingBowlerSelection: false, events,
  }
  return {
    id, date, winnerName: '', resultText: '', team1Name: 'Team 1', team1Score: '', team2Name: 'Team 2', team2Score: '',
    match, innings: [innings],
  }
}

function finishRecordedMatch(runs: number, takeWicket: boolean): CompletedMatchSummary {
  const store = useMatchStore.getState()
  store.updateSetupDraft({
    title: 'Stats test', overs: 2, wicketLimit: 2, playersPerTeam: 3,
    team1Name: 'Team 1', team1Players: ['Kiran', 'Batter 2', 'Batter 3'],
    team2Name: 'Team 2', team2Players: ['Arun', 'Keeper', 'Fielder'],
    tossWinnerTeam: 1, tossChoice: 'bat',
  })
  store.startMatch()
  let state = useMatchStore.getState()
  const match = state.match!
  const [striker, nonStriker, nextBatter] = match.team1.players
  state.selectOpeningBatsmen(striker!.id, nonStriker!.id)
  state.selectBowler(match.team2.players[0]!.id)
  for (let scored = 0; scored < runs; scored += 4) useMatchStore.getState().recordRun(4)
  if (takeWicket) useMatchStore.getState().recordWicket('bowled', striker!.id, nextBatter!.id)
  useMatchStore.getState().endInningsEarly()
  useMatchStore.getState().startSecondInnings()
  state = useMatchStore.getState()
  const secondMatch = state.match!
  state.selectOpeningBatsmen(secondMatch.team2.players[0]!.id, secondMatch.team2.players[1]!.id)
  state.selectBowler(secondMatch.team1.players[0]!.id)
  useMatchStore.getState().endInningsEarly()
  return useMatchStore.getState().matchHistory[0]!
}

describe('stats formatting helpers', () => {
  it('formats batting, bowling and fielding lines with stars, nulls and one decimal place', () => {
    expect(formatBattingLine(stat())).toBe('Inns 3 - HS 45* - Avg 22.5 - SR 140.2 - 4s 5 - 6s 2')
    expect(formatBattingLine(stat({ batting: { ...stat().batting, average: null, strikeRate: null, highScoreNotOut: false } })))
      .toBe('Inns 3 - HS 45 - Avg - - SR - - 4s 5 - 6s 2')
    expect(formatBowlingLine(stat())).toBe('Ov 6.0 - Runs 41 - Eco 6.8 - Best 3/12 - Avg 13.7')
    expect(formatBowlingLine(stat({ bowling: { ...stat().bowling, economy: null, average: null, best: null } })))
      .toBe('Ov 6.0 - Runs 41 - Eco - - Best - - Avg -')
    expect(formatFieldingLine(stat())).toBe('Ct 3 - St 1 - RO 2')
  })

  it('groups history newest day first, preserves entry order within a day and leaves invalid dates last', () => {
    const local = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12).toISOString()
    const history = [
      finishedEntry('old', local(2026, 11, 27), 0),
      finishedEntry('new-a', local(2026, 11, 28), 0),
      finishedEntry('new-b', local(2026, 11, 28), 0),
      finishedEntry('bad', 'not-a-date', 0),
    ]
    const groups = groupHistoryByDay(history)
    expect(groups.map(({ day, label }) => ({ day, label }))).toEqual([
      { day: '2026-11-28', label: 'Sat 28 Nov 2026' },
      { day: '2026-11-27', label: 'Fri 27 Nov 2026' },
      { day: '', label: 'Unknown date' },
    ])
    expect(groups[0]?.entries.map((item) => item.id)).toEqual(['new-a', 'new-b'])
    expect(groups[2]?.entries.map((item) => item.id)).toEqual(['bad'])
  })

  it('gets daily cap leaders and formats both, one, singular and empty cap lines', () => {
    const both = finishedEntry('both', new Date(2026, 10, 28, 12).toISOString(), 20, true)
    const caps = getDayCaps([both], [] as PoolPlayer[], '2026-11-28')
    expect(caps.orange).toMatchObject({ name: 'Kiran', value: 20 })
    expect(caps.purple).toMatchObject({ name: 'Arun', value: 1 })
    expect(formatDayCapsLine(caps)).toBe('Orange Cap: Kiran 20 runs - Purple Cap: Arun 1 wicket')

    const onlyOrange = getDayCaps([finishedEntry('orange', both.date, 1)], [], '2026-11-28')
    expect(formatDayCapsLine(onlyOrange)).toBe('Orange Cap: Kiran 1 run')
    expect(formatDayCapsLine({ orange: null, purple: null })).toBe('')
    const noCaps = buildStats([finishedEntry('empty', both.date, 0)], [])
    expect(noCaps.orange).toBeNull()
    expect(noCaps.purple).toBeNull()
  })

  it('builds daily caps from completed matches saved through the store', () => {
    const finished = finishRecordedMatch(20, true)
    const day = new Date(finished.date)
    const dayKey = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
    const caps = getDayCaps(useMatchStore.getState().matchHistory, useMatchStore.getState().playerPool, dayKey)
    expect(caps.orange).toMatchObject({ name: 'Kiran', value: 20 })
    expect(caps.purple).toMatchObject({ name: 'Arun', value: 1 })
  })
})
