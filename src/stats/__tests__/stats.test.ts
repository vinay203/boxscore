import { describe, expect, it } from 'vitest'
import type { CompletedMatchSummary, Innings, Match, Player, PoolPlayer, Team } from '../../types'
import type { InningsEvent } from '../../engine/types'
import {
  buildStats,
  formatMatchDay,
  getMatchDay,
  getMatchInnings,
  playerKey,
  sortBatting,
  sortBowling,
  sortFielding,
  type PlayerStats,
} from '../index'

function player(id: string, name: string, poolId?: string): Player {
  return { id, name, ...(poolId ? { poolId } : {}) }
}

function team(id: string, name: string, players: Player[]): Team {
  return { id, name, players }
}

function match(team1Players: Player[], team2Players: Player[], options: { overs?: number; jokerId?: string } = {}): Match {
  return {
    overs: options.overs ?? 20,
    wicketLimit: 10,
    playersPerTeam: Math.max(team1Players.length, team2Players.length),
    team1: team('t1', 'One', team1Players),
    team2: team('t2', 'Two', team2Players),
    tossWinnerId: 't1',
    battingFirstId: 't1',
    ...(options.jokerId ? { joker: { playerId: options.jokerId, canBat: true, canBowl: true } } : {}),
  }
}

function inn(
  battingTeamId: string,
  bowlingTeamId: string,
  strikerId: string,
  nonStrikerId: string,
  balls: InningsEvent[],
): Innings {
  return {
    battingTeamId,
    bowlingTeamId,
    currentBatsmanIds: [strikerId, nonStrikerId],
    currentBowlerId: '',
    status: 'complete',
    pendingBowlerSelection: false,
    events: [{ id: `open-${battingTeamId}`, type: 'openers', strikerId, nonStrikerId }, ...balls],
  }
}

function ball(
  id: string,
  bowlerId: string,
  options: {
    delivery?: 'legal' | 'wide' | 'noBall'
    batRuns?: number
    byeRuns?: number
    legByeRuns?: number
    wideExtraRuns?: number
    bouncer?: boolean
    wicket?: Extract<InningsEvent, { type: 'ball' }>['wicket']
  } = {},
): InningsEvent {
  return {
    id,
    type: 'ball',
    bowlerId,
    delivery: options.delivery ?? 'legal',
    batRuns: options.batRuns ?? 0,
    byeRuns: options.byeRuns ?? 0,
    legByeRuns: options.legByeRuns ?? 0,
    wideExtraRuns: options.wideExtraRuns ?? 0,
    ...(options.bouncer ? { bouncer: true } : {}),
    ...(options.wicket ? { wicket: options.wicket } : {}),
  }
}

function entry(
  id: string,
  date: string,
  matchData: Match,
  innings: Innings[],
  potm?: string,
): CompletedMatchSummary {
  return {
    id, date, winnerName: '', resultText: '',
    team1Name: matchData.team1.name, team1Score: '',
    team2Name: matchData.team2.name, team2Score: '',
    match: matchData, innings,
    ...(potm ? { potm: { name: potm, stat: '', teamName: '' } } : {}),
  }
}

function makeStat(name: string, values: Partial<PlayerStats> = {}): PlayerStats {
  return {
    key: name,
    name,
    matches: 0,
    batting: { innings: 0, notOuts: 0, runs: 0, balls: 0, fours: 0, sixes: 0, highScore: 0, highScoreNotOut: false, fifties: 0, hundreds: 0, average: null, strikeRate: null, ...values.batting },
    bowling: { innings: 0, legalBalls: 0, oversDisplay: '0.0', runs: 0, wickets: 0, maidens: 0, wides: 0, noBalls: 0, bouncers: 0, best: null, economy: null, average: null, strikeRate: null, threeWickets: 0, ...values.bowling },
    fielding: { catches: 0, stumpings: 0, runOuts: 0, ...values.fielding },
    potm: 0,
    ...values,
  }
}

describe('stats engine', () => {
  it('aggregates batting across matches, including not-outs, high-score preference and milestone thresholds', () => {
    const alpha = player('alpha-1', 'Alpha')
    const support = player('support-1', 'Support')
    const b1 = player('b1', 'Bowler')
    const firstMatch = match([alpha, support, player('a3', 'A3')], [b1, player('b2', 'B2')])
    const firstEvents = [
      ...Array.from({ length: 6 }, (_, index) => ball(`f-${index}`, b1.id, { batRuns: 4 })),
      { id: 'restore-strike-1', type: 'swapEnds' as const },
      ...Array.from({ length: 5 }, (_, index) => ball(`f-${index + 6}`, b1.id, { batRuns: 4 })),
      ball('f-six', b1.id, { batRuns: 6 }),
    ]

    const alphaOut = player('alpha-2', 'Alpha')
    const secondBatter = player('beta', 'Beta')
    const secondBowler = player('b3', 'Other bowler')
    const secondMatch = match([alphaOut, secondBatter, player('a4', 'A4')], [secondBowler, player('b4', 'B4')])
    const secondEvents = [
      ...Array.from({ length: 5 }, (_, index) => ball(`s-${index}`, secondBowler.id, { batRuns: 6 })),
      ball('s-wicket', secondBowler.id, { wicket: { kind: 'bowled', outId: alphaOut.id, newBatterId: 'a4' } }),
    ]
    const hundred = player('century', 'Century')
    const hundredBowler = player('hb', 'Hundred Bowler')
    const thirdMatch = match([hundred, player('hn', 'HN')], [hundredBowler, player('h2', 'H2')])
    const thirdEvents: InningsEvent[] = []
    for (let index = 0; index < 25; index++) {
      thirdEvents.push(ball(`h-${index}`, hundredBowler.id, { batRuns: 4 }))
      if (index === 5 || index === 11 || index === 17 || index === 23) {
        thirdEvents.push({ id: `h-swap-${index}`, type: 'swapEnds' })
      }
    }

    const stats = buildStats([
      entry('first', '2026-05-01T12:00:00Z', firstMatch, [inn('t1', 't2', alpha.id, support.id, firstEvents)]),
      entry('second', '2026-05-02T12:00:00Z', secondMatch, [inn('t1', 't2', alphaOut.id, secondBatter.id, secondEvents)]),
      entry('third', '2026-05-03T12:00:00Z', thirdMatch, [inn('t1', 't2', hundred.id, 'hn', thirdEvents)]),
    ], [])
    const alphaStats = stats.players.find((item) => item.key === 'name:alpha')!
    expect(alphaStats.batting).toMatchObject({
      innings: 2, notOuts: 1, runs: 80, balls: 18, fours: 11, sixes: 6,
      highScore: 50, highScoreNotOut: true, fifties: 1, hundreds: 0,
      average: 80, strikeRate: 80 / 18 * 100,
    })
    expect(stats.players.find((item) => item.key === 'name:century')?.batting).toMatchObject({
      hundreds: 1, fifties: 0, highScore: 100,
    })
  })

  it('aggregates bowling figures, best-figure ties, extras, bouncers and economy rates', () => {
    const battersA = Array.from({ length: 6 }, (_, index) => player(`a${index}`, `A${index}`))
    const bowlerA = player('bowler-a', 'Quinn')
    const matchA = match(battersA, [bowlerA, player('b2', 'B2')])
    const maidenEvents: InningsEvent[] = [
      ball('w1', bowlerA.id, { wicket: { kind: 'bowled', outId: 'a0', newBatterId: 'a2' } }),
      ball('w2', bowlerA.id, { wicket: { kind: 'bowled', outId: 'a2', newBatterId: 'a3' } }),
      ball('w3', bowlerA.id, { wicket: { kind: 'bowled', outId: 'a3', newBatterId: 'a4' } }),
      ball('bye', bowlerA.id, { byeRuns: 2, bouncer: true }),
      ball('legbye', bowlerA.id, { legByeRuns: 1 }),
      ball('dot', bowlerA.id),
    ]
    const battersB = Array.from({ length: 6 }, (_, index) => player(`c${index}`, `C${index}`))
    const bowlerB = player('bowler-b', 'Quinn')
    const keeper = player('keeper', 'Keeper')
    const matchB = match(battersB, [bowlerB, keeper])
    const wideWickets: InningsEvent[] = [
      ball('sw1', bowlerB.id, { delivery: 'wide', wicket: { kind: 'stumped', outId: 'c0', newBatterId: 'c2', fielderId: keeper.id } }),
      ball('sw2', bowlerB.id, { delivery: 'wide', wicket: { kind: 'stumped', outId: 'c2', newBatterId: 'c3', fielderId: keeper.id } }),
      ball('sw3', bowlerB.id, { delivery: 'wide', wicket: { kind: 'stumped', outId: 'c3', newBatterId: 'c4', fielderId: keeper.id } }),
      ball('nb', bowlerB.id, { delivery: 'noBall', batRuns: 2 }),
    ]
    const stats = buildStats([
      entry('bowling-a', '2026-06-01T12:00:00Z', matchA, [inn('t1', 't2', 'a0', 'a1', maidenEvents)]),
      entry('bowling-b', '2026-06-02T12:00:00Z', matchB, [inn('t1', 't2', 'c0', 'c1', wideWickets)]),
    ], [])
    const quinn = stats.players.find((item) => item.key === 'name:quinn')!
    expect(quinn.bowling).toMatchObject({
      innings: 2, legalBalls: 6, oversDisplay: '1.0', runs: 6, wickets: 6,
      maidens: 1, wides: 3, noBalls: 1, bouncers: 1, best: { wickets: 3, runs: 0 },
      economy: 6, average: 1, strikeRate: 1, threeWickets: 2,
    })
  })

  it('credits catches, caught-and-bowled, stumpings and run-outs only when a fielder is named', () => {
    const batters = Array.from({ length: 6 }, (_, index) => player(`p${index}`, `P${index}`))
    const bowler = player('bowl', 'Bowler')
    const catcher = player('catcher', 'Catcher')
    const keeper = player('keeper', 'Keeper')
    const fieldMatch = match(batters, [bowler, catcher, keeper])
    const events: InningsEvent[] = [
      ball('caught', bowler.id, { wicket: { kind: 'caught', outId: 'p0', newBatterId: 'p2', fielderId: catcher.id } }),
      ball('caught-bowl', bowler.id, { wicket: { kind: 'caught', outId: 'p2', newBatterId: 'p3', fielderId: bowler.id } }),
      ball('stumped', bowler.id, { wicket: { kind: 'stumped', outId: 'p3', newBatterId: 'p4', fielderId: keeper.id } }),
      ball('runout', bowler.id, { wicket: { kind: 'runOut', outId: 'p4', newBatterId: 'p5', fielderId: catcher.id } }),
      ball('no-fielder', bowler.id, { wicket: { kind: 'caught', outId: 'p5' } }),
    ]
    const stats = buildStats([entry('fielding', '2026-06-03T12:00:00Z', fieldMatch, [inn('t1', 't2', 'p0', 'p1', events)])], [])
    expect(stats.players.find((item) => item.key === 'name:catcher')?.fielding).toMatchObject({ catches: 1, runOuts: 1, stumpings: 0 })
    expect(stats.players.find((item) => item.key === 'name:bowler')?.fielding.catches).toBe(1)
    expect(stats.players.find((item) => item.key === 'name:keeper')?.fielding.stumpings).toBe(1)
  })

  it('counts one joker identity across both squads and both innings', () => {
    const joker = player('joker-id', 'Joker', 'pool-j')
    const team1 = [joker, player('a2', 'A2'), player('a3', 'A3')]
    const team2 = [joker, player('b2', 'B2'), player('b3', 'B3')]
    const game = match(team1, team2, { jokerId: joker.id })
    const first = inn('t1', 't2', joker.id, 'a2', [ball('j1', joker.id, { batRuns: 4 })])
    const second = inn('t2', 't1', joker.id, 'b2', [ball('j2', joker.id, { batRuns: 6 })])
    const stats = buildStats([entry('joker-match', '2026-06-04T12:00:00Z', game, [first, second])], [
      { id: 'pool-j', name: 'Joker current', createdAt: '' },
    ])
    const jokerStats = stats.players.find((item) => item.key === 'pool-j')!
    expect(jokerStats).toMatchObject({ matches: 1, name: 'Joker current' })
    expect(jokerStats.batting.innings).toBe(2)
    expect(jokerStats.bowling.innings).toBe(2)
  })

  it('uses pool identity and display names, merges names case-insensitively and excludes placeholders', () => {
    const linked = player('old-id', 'Old Squad Name', 'pool-x')
    const placeholder = player('p3', 'Player 3')
    const alex = player('alex-1', 'alex')
    const firstMatch = match([linked, placeholder, alex], [player('b1', 'B1'), player('b2', 'B2')])
    const secondMatch = match([player('alex-2', 'ALEX')], [player('b3', 'B3'), player('b4', 'B4')])
    const pool: PoolPlayer[] = [{ id: 'pool-x', name: 'Renamed Person', createdAt: '' }]
    const stats = buildStats([
      entry('ident-1', '2026-06-05T12:00:00Z', firstMatch, [inn('t1', 't2', linked.id, placeholder.id, [])], 'Old Squad Name'),
      entry('ident-2', '2026-06-06T12:00:00Z', secondMatch, [inn('t1', 't2', 'alex-2', 'b3', [])]),
    ], pool)
    expect(playerKey(linked, pool)).toBe('pool-x')
    expect(stats.players.find((item) => item.key === 'pool-x')).toMatchObject({ name: 'Renamed Person', potm: 1 })
    expect(stats.players.find((item) => item.key === 'name:alex')?.matches).toBe(2)
    expect(stats.players.some((item) => item.name === 'Player 3')).toBe(false)
  })

  it('filters by local day, keeps all history days, and formats labels in en-GB order', () => {
    const a = player('a', 'A')
    const b = player('b', 'B')
    const game = match([a, player('a2', 'A2')], [b, player('b2', 'B2')])
    const localDate = new Date(2025, 10, 29, 12)
    const dateText = localDate.toISOString()
    const day = `${localDate.getFullYear()}-${String(localDate.getMonth() + 1).padStart(2, '0')}-${String(localDate.getDate()).padStart(2, '0')}`
    const history = [
      entry('date-1', dateText, game, [inn('t1', 't2', 'a', 'a2', [])]),
      entry('date-2', '2025-12-01T12:00:00Z', game, [inn('t1', 't2', 'a', 'a2', [])]),
      { ...entry('date-invalid', 'bad-date', game, [inn('t1', 't2', 'a', 'a2', [])]) },
    ]
    const filtered = buildStats(history, [], { day })
    expect(getMatchDay(history[0]!)).toBe(day)
    expect(getMatchDay(history[2]!)).toBe('')
    expect(formatMatchDay('2025-11-29')).toBe('Sat 29 Nov 2025')
    expect(filtered.players.find((item) => item.key === 'name:a')?.matches).toBe(1)
    expect(filtered.days).toEqual(['2025-12-01', day])
  })

  it('selects cap leaders with tie-breaks and returns null when there are no runs or wickets', () => {
    const fast = player('fast', 'Fast')
    const slower = player('slower', 'Slower')
    const cheap = player('cheap', 'Cheap')
    const runBowler = player('run-bowler', 'Run Bowler')
    const expensive = player('expensive', 'Expensive')
    const game1 = match([fast, player('f2', 'F2'), player('f3', 'F3')], [cheap, runBowler, player('cb', 'CB')])
    const game2 = match([slower, player('s2', 'S2'), player('s3', 'S3')], [expensive, player('eb', 'EB')])
    const events1 = [
      ball('pre-wide', runBowler.id, { delivery: 'wide', wideExtraRuns: 1 }),
      ball('cheap-dot', cheap.id),
      { id: 'strike-back', type: 'swapEnds' as const },
      ball('f4', runBowler.id, { batRuns: 4 }),
      ball('f6', runBowler.id, { batRuns: 6 }),
      ball('f-wicket', cheap.id, { delivery: 'wide', wicket: { kind: 'stumped', outId: 'f2', newBatterId: 'f3', fielderId: 'cb' } }),
    ]
    const events2 = [
      ...Array.from({ length: 5 }, (_, index) => ball(`s-${index}`, expensive.id, { batRuns: 2 })),
      ball('s-wicket', expensive.id, { wicket: { kind: 'bowled', outId: slower.id, newBatterId: 's3' } }),
    ]
    const stats = buildStats([
      entry('cap1', '2026-07-01T12:00:00Z', game1, [inn('t1', 't2', fast.id, 'f2', events1)]),
      entry('cap2', '2026-07-02T12:00:00Z', game2, [inn('t1', 't2', slower.id, 's2', events2)]),
    ], [])
    expect(stats.orange).toMatchObject({ key: 'name:fast', value: 10, detail: '10 runs, SR 500.0' })
    expect(stats.purple).toMatchObject({ key: 'name:cheap', value: 1, detail: '1 wicket, eco 6.0' })

    const emptyMatch = match([player('empty-batter', 'Empty Batter'), player('empty-other', 'Empty Other')], [player('empty-bowler', 'Empty Bowler'), player('empty-other-bowler', 'Empty Other Bowler')])
    const empty = buildStats([entry('empty', '2026-07-03T12:00:00Z', emptyMatch, [inn('t1', 't2', 'empty-batter', 'empty-other', [])])], [])
    expect(empty.orange).toBeNull()
    expect(empty.purple).toBeNull()
  })

  it('migrates old innings in memory, skips unusable entries, counts POTM and sorts null metrics last', () => {
    const batter = player('old-bat', 'Old Batter')
    const bowler = player('old-bowl', 'Old Bowler')
    const oldMatch = match([batter, player('old-b2', 'Old B2')], [bowler, player('old-f2', 'Old F2')])
    const legacyInn: Innings = {
      battingTeamId: 't1', bowlingTeamId: 't2',
      balls: [{ over: 0, ball: 1, batsmanId: batter.id, bowlerId: bowler.id, runs: 4, isWicket: false, isLegalDelivery: true }],
      currentBatsmanIds: [batter.id, 'old-b2'], currentBowlerId: bowler.id,
      status: 'complete', pendingBowlerSelection: false,
    }
    const oldEntry = entry('legacy', '2026-08-01T12:00:00Z', oldMatch, [legacyInn], 'Old Batter')
    const storedBefore = JSON.stringify(oldEntry)
    const migrated = getMatchInnings(oldEntry)
    expect(migrated?.[0]?.events?.[0]?.type).toBe('openers')

    const stats = buildStats([
      oldEntry,
      { ...entry('missing-innings', '2026-08-02T12:00:00Z', oldMatch, []), innings: [] },
      { ...entry('bad-match', '2026-08-03T12:00:00Z', oldMatch, [legacyInn]), match: { ...oldMatch, team1: null } as unknown as Match },
    ], [])
    expect(stats.players.find((item) => item.key === 'name:old batter')).toMatchObject({ potm: 1, batting: { runs: 4 } })
    expect(JSON.stringify(oldEntry)).toBe(storedBefore)
    expect(getMatchInnings({ ...oldEntry, match: undefined })).toBeNull()

    const batNull = makeStat('bat-null', { batting: { runs: 5, strikeRate: null } as PlayerStats['batting'] })
    const batKnown = makeStat('bat-known', { batting: { runs: 5, strikeRate: 10 } as PlayerStats['batting'] })
    expect(sortBatting([batNull, batKnown]).map((item) => item.key)).toEqual(['bat-known', 'bat-null'])
    const bowlNull = makeStat('bowl-null', { bowling: { wickets: 1, economy: null } as PlayerStats['bowling'] })
    const bowlKnown = makeStat('bowl-known', { bowling: { wickets: 1, economy: 5 } as PlayerStats['bowling'] })
    expect(sortBowling([bowlNull, bowlKnown]).map((item) => item.key)).toEqual(['bowl-known', 'bowl-null'])
    const fieldB = makeStat('B', { fielding: { catches: 1, stumpings: 0, runOuts: 0 } })
    const fieldA = makeStat('A', { fielding: { catches: 1, stumpings: 0, runOuts: 0 } })
    expect(sortFielding([fieldB, fieldA]).map((item) => item.name)).toEqual(['A', 'B'])
  })
  it('counts matches whose event logs contain penalty and dismissal events', () => {
    const batters = [player('a1', 'A1'), player('a2', 'A2'), player('a3', 'A3')]
    const bowlers = [player('b1', 'B1'), player('b2', 'B2'), player('b3', 'B3')]
    const matchData = match(batters, bowlers, { overs: 2 })
    const innings = [inn('t1', 't2', 'a1', 'a2', [
      { id: 'pen', type: 'penalty', runs: 5 },
      { id: 'dismiss', type: 'dismissal', kind: 'timedOut', outId: 'a1', newBatterId: 'a3' },
    ])]
    const result = buildStats([entry('penalty-dismissal', '2026-12-04T12:00:00Z', matchData, innings)], [])
    expect(result.players.find((candidate) => candidate.name === 'A1')?.matches).toBe(1)
    expect(result.players.find((candidate) => candidate.name === 'A1')?.batting).toMatchObject({ innings: 1, runs: 0, notOuts: 0 })
  })
})
