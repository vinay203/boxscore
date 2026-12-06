import type {
  ExtrasBreakdown,
  FallOfWicket,
  Innings,
  Match,
  Player,
} from '../types'
import { deriveForInnings, rulesFromMatch } from './adapter'
import { getMaxWickets } from './deriveInnings'
import { getResultText } from './result'
import type { BatterStatus, DerivedBall } from './types'

export interface BattingSummaryRow {
  id: string
  name: string
  isCaptain: boolean
  isJoker: boolean
  runs: number
  balls: number
  ballsFaced: number
  fours: number
  sixes: number
  strikeRate: number
  status: BatterStatus
  dismissalText: string
}

export interface BowlingSummaryRow {
  id: string
  name: string
  isCaptain: boolean
  isJoker: boolean
  overs: string
  oversDisplay: string
  maidens: number
  runs: number
  wickets: number
  economy: number
  wides: number
  noBalls: number
  bouncers: number
}

export interface InningsSummary {
  runs: number
  wickets: number
  legalBalls: number
  oversDisplay: string
  extras: ExtrasBreakdown
  batting: BattingSummaryRow[]
  bowling: BowlingSummaryRow[]
  fallOfWickets: (FallOfWicket & { oversDisplay: string })[]
  didNotBat: string[]
  remainingBatsmen: (Player & { status: 'didNotBat' | 'retiredHurt' })[]
}

export function formatScore(runs: number, wickets: number): string {
  return `${runs} / ${wickets}`
}

export function getInningsSummary(
  match: Match,
  allInnings: Innings[],
  inningsIndex: number,
): InningsSummary {
  const currentInnings = allInnings[inningsIndex]
  const derived = deriveForInnings(match, allInnings, inningsIndex)

  const battingTeam =
    match.team1.id === currentInnings.battingTeamId ? match.team1 : match.team2
  const bowlingTeam =
    match.team1.id === currentInnings.bowlingTeamId ? match.team1 : match.team2

  const batting: BattingSummaryRow[] = battingTeam.players.map((player) => {
    const stats = derived.batting[player.id] ?? {
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      strikeRate: 0,
      status: 'didNotBat' as const,
      dismissalText: '',
    }
    return {
      id: player.id,
      name: player.name,
      isCaptain: player.id === battingTeam.captainId,
      isJoker: player.id === match.joker?.playerId,
      runs: stats.runs,
      balls: stats.balls,
      ballsFaced: stats.balls,
      fours: stats.fours,
      sixes: stats.sixes,
      strikeRate: stats.strikeRate,
      status: stats.status,
      dismissalText: stats.dismissalText,
    }
  })

  const bowledIdsInOrder: string[] = []
  const seenBowlers = new Set<string>()
  for (const b of derived.balls) {
    if (!seenBowlers.has(b.bowlerId)) {
      seenBowlers.add(b.bowlerId)
      bowledIdsInOrder.push(b.bowlerId)
    }
  }

  const bowling: BowlingSummaryRow[] = bowledIdsInOrder.map((bowlerId) => {
    const stats = derived.bowling[bowlerId]
    const player =
      bowlingTeam.players.find((p) => p.id === bowlerId) ||
      match.team1.players.find((p) => p.id === bowlerId) ||
      match.team2.players.find((p) => p.id === bowlerId)
    const name = player?.name ?? bowlerId
    return {
      id: bowlerId,
      name,
      isCaptain: bowlerId === bowlingTeam.captainId,
      isJoker: bowlerId === match.joker?.playerId,
      overs: stats.oversDisplay,
      oversDisplay: stats.oversDisplay,
      maidens: stats.maidens,
      runs: stats.runs,
      wickets: stats.wickets,
      economy: stats.economy,
      wides: stats.wides,
      noBalls: stats.noBalls,
      bouncers: stats.bouncers,
    }
  })

  const fallOfWickets = derived.fallOfWickets.map((f) => ({
    wicket: f.wicket,
    score: f.score,
    playerName: f.playerName,
    overDisplay: f.oversDisplay,
    oversDisplay: f.oversDisplay,
  }))

  const didNotBat = battingTeam.players
    .filter((p) => (derived.batting[p.id]?.status ?? 'didNotBat') === 'didNotBat')
    .map((p) => p.name)

  const remainingBatsmen = battingTeam.players.flatMap((p) => {
    if (p.id === match.joker?.playerId && match.joker.canBat === false) return []
    const s = derived.batting[p.id]?.status ?? 'didNotBat'
    return s === 'didNotBat' || s === 'retiredHurt' ? [{ ...p, status: s }] : []
  }).sort((a, b) => Number(a.status === 'retiredHurt') - Number(b.status === 'retiredHurt'))

  return {
    runs: derived.score.runs,
    wickets: derived.score.wickets,
    legalBalls: derived.score.legalBalls,
    oversDisplay: derived.score.oversDisplay,
    extras: derived.score.extras,
    batting,
    bowling,
    fallOfWickets,
    didNotBat,
    remainingBatsmen,
  }
}

export function getMatchResultFromState(
  match: Match,
  allInnings: Innings[],
): { winnerName: string | null; text: string } {
  if (allInnings.length < 2 || !allInnings[1]) {
    return { winnerName: null, text: '' }
  }

  const firstTeam =
    match.team1.id === allInnings[0].battingTeamId ? match.team1 : match.team2
  const secondTeam =
    match.team1.id === allInnings[1].battingTeamId ? match.team1 : match.team2

  const d0 = deriveForInnings(match, allInnings, 0)
  const d1 = deriveForInnings(match, allInnings, 1)

  const firstInningsRuns = d0.score.runs
  const secondInningsRuns = d1.score.runs
  const secondInningsWicketsLost = d1.score.wickets
  const squadSize = secondTeam.players.length
  const wicketLimit = getMaxWickets(
    rulesFromMatch(match),
    squadSize,
    match.joker?.canBat ?? true,
    secondTeam.players.some((player) => player.id === match.joker?.playerId),
  )
  const legalBallsLeft = Math.max(0, match.overs * 6 - d1.score.legalBalls)

  const text = getResultText(
    firstTeam.name,
    secondTeam.name,
    firstInningsRuns,
    secondInningsRuns,
    secondInningsWicketsLost,
    wicketLimit,
    legalBallsLeft,
  )

  let winnerName: string | null = null
  if (secondInningsRuns > firstInningsRuns) {
    winnerName = secondTeam.name
  } else if (firstInningsRuns > secondInningsRuns) {
    winnerName = firstTeam.name
  }

  return { winnerName, text }
}

export function getPlayerOfTheMatch(
  match: Match,
  allInnings: Innings[],
): { name: string; stat: string; teamName: string; points: number } {
  type Totals = { name: string; teamName: string; runs: number; fours: number; sixes: number; balls: number; ducks: number; wickets: number; maidens: number; catches: number; stumpings: number; runOuts: number }
  const totals = new Map<string, Totals>()
  const players = new Map([...match.team1.players, ...match.team2.players].map((player) => [player.id, player]))
  const get = (id: string): Totals => {
    let value = totals.get(id)
    if (!value) {
      const player = players.get(id)
      value = { name: player?.name ?? id, teamName: id === match.joker?.playerId ? 'Joker' : match.team1.players.some((p) => p.id === id) ? match.team1.name : match.team2.name, runs: 0, fours: 0, sixes: 0, balls: 0, ducks: 0, wickets: 0, maidens: 0, catches: 0, stumpings: 0, runOuts: 0 }
      totals.set(id, value)
    }
    return value
  }
  for (const player of new Map([...match.team1.players, ...match.team2.players].map((item) => [item.id, item])).values()) get(player.id)
  for (let index = 0; index < allInnings.length; index++) {
    const inn = allInnings[index]!
    const derived = deriveForInnings(match, allInnings, index)
    for (const player of [...match.team1.players, ...match.team2.players]) {
      const batting = derived.batting[player.id]
      if (batting && batting.status !== 'didNotBat') {
        const item = get(player.id)
        item.runs += batting.runs; item.balls += batting.balls
        item.fours += batting.fours; item.sixes += batting.sixes
        if (batting.status === 'out' && batting.runs === 0 && batting.balls > 0) item.ducks++
      }
      const bowling = derived.bowling[player.id]
      if (bowling) { const item = get(player.id); item.wickets += bowling.wickets; item.maidens += bowling.maidens }
    }
    const events = inn.events ?? []
    const accepted = new Set(derived.balls.filter((ball) => ball.wicket).map((ball) => ball.eventId))
    for (const event of events) {
      if (event.type !== 'ball' || !accepted.has(event.id) || !event.wicket?.fielderId) continue
      const fielding = get(event.wicket.fielderId)
      if (event.wicket.kind === 'caught') fielding.catches++
      else if (event.wicket.kind === 'stumped') fielding.stumpings++
      else if (event.wicket.kind === 'runOut') fielding.runOuts++
    }
  }
  const winner = getMatchResultFromState(match, allInnings).winnerName
  const ranked = [...totals.entries()].map(([id, item]) => {
    const points = item.runs + item.fours + item.sixes * 2 + (item.runs >= 50 ? 10 : item.runs >= 30 ? 5 : 0) - item.ducks * 2 + item.wickets * 20 + item.maidens * 8 + (item.wickets >= 3 ? 10 : 0) + item.catches * 8 + item.stumpings * 10 + item.runOuts * 10 + (winner && item.teamName !== 'Joker' && item.teamName === winner ? 10 : 0)
    const parts = [item.runs ? `${item.runs} ${item.runs === 1 ? 'run' : 'runs'}` : '', item.wickets ? `${item.wickets} ${item.wickets === 1 ? 'wicket' : 'wickets'}` : '', item.maidens ? `${item.maidens} ${item.maidens === 1 ? 'maiden' : 'maidens'}` : '', item.catches ? `${item.catches} ${item.catches === 1 ? 'catch' : 'catches'}` : '', item.stumpings ? `${item.stumpings} ${item.stumpings === 1 ? 'stumping' : 'stumpings'}` : '', item.runOuts ? `${item.runOuts} ${item.runOuts === 1 ? 'run-out' : 'run-outs'}` : ''].filter(Boolean)
    return { id, ...item, points, stat: parts.join(', ') || '0 runs' }
  }).sort((a, b) => b.points - a.points || b.wickets - a.wickets || b.runs - a.runs || a.name.localeCompare(b.name))
  const best = ranked[0] ?? { name: '', teamName: '', stat: '0 runs', points: 0 }
  return { name: best.name, teamName: best.teamName, stat: best.stat, points: best.points }
}

export function getRequiredInfo(
  match: Match,
  allInnings: Innings[],
): { runs: number; balls: number; target: number } | null {
  if (allInnings.length < 2 || !allInnings[1]) {
    return null
  }

  const d0 = deriveForInnings(match, allInnings, 0)
  const d1 = deriveForInnings(match, allInnings, 1)

  const target = d0.score.runs + 1
  const runs = Math.max(0, target - d1.score.runs)
  const balls = Math.max(0, match.overs * 6 - d1.score.legalBalls)

  return {
    runs,
    balls,
    target,
  }
}

export function getCurrentOverBalls(balls: DerivedBall[]): DerivedBall[] {
  let legal = 0
  let overStart = 0
  for (let i = 0; i < balls.length; i++) {
    if (balls[i].isLegal) {
      legal++
      if (legal % 6 === 0) {
        overStart = i + 1
      }
    }
  }
  return balls.slice(overStart)
}

export function getLastBowlerId(balls: DerivedBall[]): string | null {
  let legal = 0
  let overStart = 0
  for (let i = 0; i < balls.length; i++) {
    if (balls[i].isLegal) {
      legal++
      if (legal % 6 === 0) {
        overStart = i + 1
      }
    }
  }
  if (overStart === 0) return null
  for (let i = overStart - 1; i >= 0; i--) {
    if (balls[i].isLegal) {
      return balls[i].bowlerId
    }
  }
  return null
}
