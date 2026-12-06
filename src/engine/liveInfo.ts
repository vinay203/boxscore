import type { Innings } from '../types'
import { deriveForInnings } from './adapter'

export interface LiveInfo {
  runs: number; wickets: number; legalBalls: number; totalBalls: number; oversDisplay: string
  crr: number | null; projected: number | null; target: number | null; needRuns: number | null
  ballsLeft: number | null; rrr: number | null; partnership: { runs: number; balls: number } | null
}

export function getLiveInfo(match: Parameters<typeof deriveForInnings>[0], allInnings: Innings[], inningsIndex: number): LiveInfo {
  const totalBalls = Number.isFinite(match?.overs) ? match.overs * 6 : 0
  const empty: LiveInfo = { runs: 0, wickets: 0, legalBalls: 0, totalBalls, oversDisplay: '0.0', crr: null, projected: null, target: null, needRuns: null, ballsLeft: null, rrr: null, partnership: null }
  try {
    const derived = deriveForInnings(match, allInnings, inningsIndex)
    const { runs, wickets, legalBalls, oversDisplay } = derived.score
    const crr = legalBalls ? runs / legalBalls * 6 : null
    const firstRuns = inningsIndex === 1 && allInnings[0] ? deriveForInnings(match, allInnings, 0).score.runs : null
    const target = firstRuns === null ? null : firstRuns + 1
    const needRuns = target === null ? null : Math.max(0, target - runs)
    const ballsLeft = target === null ? null : Math.max(0, totalBalls - legalBalls)
    const partnership = derived.balls.length > 0 && derived.strikerId && derived.nonStrikerId ? { ...derived.currentPartnership } : null
    return { runs, wickets, legalBalls, totalBalls, oversDisplay, crr, projected: inningsIndex === 0 && crr !== null ? Math.round(crr * match.overs) : null, target, needRuns, ballsLeft, rrr: ballsLeft && needRuns ? needRuns / ballsLeft * 6 : null, partnership }
  } catch { return empty }
}
