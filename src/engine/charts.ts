import type { Innings, Match } from '../types'
import { deriveForInnings } from './adapter'

export interface OverPoint {
  over: number
  runs: number
  wickets: number
  legalBalls: number
  bowler: string
  cumulativeRuns: number
  cumulativeWickets: number
}

export interface WormPoint { x: number; y: number; wicket: boolean }

export interface ChartData {
  totalOvers: number
  innings: { teamName: string; overs: OverPoint[]; worm: WormPoint[]; total: number; wickets: number }[]
  target: number | null
}

interface OverAccumulator {
  runs: number
  wickets: number
  legalBalls: number
  bowler: string
}

function emptyOver(): OverAccumulator {
  return { runs: 0, wickets: 0, legalBalls: 0, bowler: '' }
}

export function getOverSeries(match: Match, allInnings: Innings[], inningsIndex: number): OverPoint[] {
  try {
    const innings = allInnings[inningsIndex]
    if (!innings) return []
    const derived = deriveForInnings(match, allInnings, inningsIndex)
    const ballsById = new Map(derived.balls.map((ball) => [ball.eventId, ball]))
    const playerNames = new Map([...match.team1.players, ...match.team2.players].map((player) => [player.id, player.name]))
    const overs = new Map<number, OverAccumulator>()
    let lastBallOver: number | undefined

    const events = innings.events ?? []
    for (let eventIndex = 0; eventIndex < events.length; eventIndex += 1) {
      const event = events[eventIndex]!
      if (event.type === 'ball') {
        const ball = ballsById.get(event.id)
        if (!ball) continue
        lastBallOver = ball.over
        const over = overs.get(ball.over) ?? emptyOver()
        over.runs += ball.totalRuns
        if (ball.wicket) over.wickets += 1
        if (ball.isLegal) over.legalBalls += 1
        over.bowler = playerNames.get(ball.bowlerId) ?? ball.bowlerId
        overs.set(ball.over, over)
      } else if (event.type === 'penalty') {
        if (!eventChanges(match, allInnings, inningsIndex, eventIndex, 'runs')) continue
        const overIndex = lastBallOver ?? 0
        const over = overs.get(overIndex) ?? emptyOver()
        over.runs += event.runs
        overs.set(overIndex, over)
      } else if (event.type === 'dismissal') {
        if (!eventChanges(match, allInnings, inningsIndex, eventIndex, 'wickets')) continue
        const overIndex = lastBallOver ?? 0
        const over = overs.get(overIndex) ?? emptyOver()
        over.wickets += 1
        overs.set(overIndex, over)
      }
    }

    if (overs.size === 0) return []
    const maxOver = Math.max(...overs.keys())
    let cumulativeRuns = 0
    let cumulativeWickets = 0
    return Array.from({ length: maxOver + 1 }, (_, index) => {
      const over = overs.get(index) ?? emptyOver()
      cumulativeRuns += over.runs
      cumulativeWickets += over.wickets
      return {
        over: index + 1,
        ...over,
        cumulativeRuns,
        cumulativeWickets,
      }
    })
  } catch {
    return []
  }
}

function eventChanges(
  match: Match,
  allInnings: Innings[],
  inningsIndex: number,
  eventIndex: number,
  field: 'runs' | 'wickets',
): boolean {
  const innings = allInnings[inningsIndex]
  if (!innings?.events) return false
  const beforeAll = [...allInnings]
  const afterAll = [...allInnings]
  beforeAll[inningsIndex] = { ...innings, events: innings.events.slice(0, eventIndex) }
  afterAll[inningsIndex] = { ...innings, events: innings.events.slice(0, eventIndex + 1) }
  const before = deriveForInnings(match, beforeAll, inningsIndex).score[field]
  const after = deriveForInnings(match, afterAll, inningsIndex).score[field]
  return after > before
}

export function getWormPoints(match: Match, allInnings: Innings[], inningsIndex: number): WormPoint[] {
  const points: WormPoint[] = [{ x: 0, y: 0, wicket: false }]
  try {
    const innings = allInnings[inningsIndex]
    if (!innings) return points
    const derived = deriveForInnings(match, allInnings, inningsIndex)
    const ballsById = new Map(derived.balls.map((ball) => [ball.eventId, ball]))
    let legalBalls = 0
    let runs = 0
    const events = innings.events ?? []
    for (let eventIndex = 0; eventIndex < events.length; eventIndex += 1) {
      const event = events[eventIndex]!
      if (event.type === 'ball') {
        const ball = ballsById.get(event.id)
        if (!ball) continue
        runs += ball.totalRuns
        if (ball.isLegal) legalBalls += 1
        points.push({ x: legalBalls / 6, y: runs, wicket: !!ball.wicket })
      } else if (event.type === 'penalty') {
        if (!eventChanges(match, allInnings, inningsIndex, eventIndex, 'runs')) continue
        runs += event.runs
        points.push({ x: legalBalls / 6, y: runs, wicket: false })
      } else if (event.type === 'dismissal') {
        if (!eventChanges(match, allInnings, inningsIndex, eventIndex, 'wickets')) continue
        points.push({ x: legalBalls / 6, y: runs, wicket: true })
      }
    }
    return points
  } catch {
    return points
  }
}

export function getChartData(match: Match, allInnings: Innings[]): ChartData {
  try {
    const chartInnings = allInnings.flatMap((innings, index) => {
      if (!Array.isArray(innings.events) || innings.events.length === 0) return []
      const derived = deriveForInnings(match, allInnings, index)
      const team = match.team1.id === innings.battingTeamId ? match.team1 : match.team2
      return [{
        teamName: team.name,
        overs: getOverSeries(match, allInnings, index),
        worm: getWormPoints(match, allInnings, index),
        total: derived.score.runs,
        wickets: derived.score.wickets,
      }]
    })
    const firstRuns = allInnings[0] ? deriveForInnings(match, allInnings, 0).score.runs : 0
    return {
      totalOvers: Number.isFinite(match.overs) ? Math.max(0, match.overs) : 0,
      innings: chartInnings,
      target: allInnings.length > 1 ? firstRuns + 1 : null,
    }
  } catch {
    return { totalOvers: Number.isFinite(match?.overs) ? Math.max(0, match.overs) : 0, innings: [], target: null }
  }
}

function niceStep(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1
  const magnitude = 10 ** Math.floor(Math.log10(value))
  const fraction = value / magnitude
  const multiplier = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10
  return multiplier * magnitude
}

export function niceMax(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 5
  if (value <= 5) return 5
  if (value <= 10) return 10
  if (value <= 20) return 20
  if (value <= 50) return 50
  const step = niceStep(value / 4)
  return Math.ceil(value / step) * step
}

export function buildTicks(max: number): number[] {
  if (!Number.isFinite(max) || max <= 0) return [0]
  const step = niceStep(max / 4)
  const count = Math.max(1, Math.min(4, Math.ceil(max / step)))
  return Array.from({ length: count + 1 }, (_, index) => max * index / count)
}

export function scaleLinear(domainMin: number, domainMax: number, rangeMin: number, rangeMax: number): (value: number) => number {
  const safeRangeMin = Number.isFinite(rangeMin) ? rangeMin : 0
  const safeRangeMax = Number.isFinite(rangeMax) ? rangeMax : safeRangeMin
  const width = domainMax - domainMin
  if (!Number.isFinite(width) || width === 0) return () => safeRangeMin
  return (value) => {
    if (!Number.isFinite(value)) return safeRangeMin
    const ratio = Math.min(1, Math.max(0, (value - domainMin) / width))
    return safeRangeMin + ratio * (safeRangeMax - safeRangeMin)
  }
}

