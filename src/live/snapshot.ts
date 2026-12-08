import { getCommentary, getInningsSummary, getLiveInfo, getMatchResultFromState, deriveForInnings } from '../engine'
import { formatMatchDay } from '../stats'
import type { Innings, Match, MatchStatus } from '../types'

export interface LiveSnapshot {
  v: 1
  title: string
  team1Name: string
  team2Name: string
  status: 'live' | 'innings_break' | 'complete'
  inningsIndex: number
  battingTeamName: string
  bowlingTeamName: string
  score: { runs: number; wickets: number; oversDisplay: string; crr: number | null; rrr: number | null; target: number | null; needRuns: number | null; ballsLeft: number | null; projected: number | null }
  batters: { name: string; runs: number; balls: number; onStrike: boolean }[]
  bowler: { name: string; overs: string; runs: number; wickets: number } | null
  thisOver: string[]
  firstInnings: { teamName: string; runs: number; wickets: number; oversDisplay: string } | null
  freeHit: boolean
  recent: string[]
  details: { venue?: string; playedOn?: string }
  result: string | null
  updatedAt: string
}

const MINIMAL_SNAPSHOT: LiveSnapshot = {
  v: 1, title: '', team1Name: '', team2Name: '', status: 'live', inningsIndex: 0,
  battingTeamName: '', bowlingTeamName: '',
  score: { runs: 0, wickets: 0, oversDisplay: '0.0', crr: null, rrr: null, target: null, needRuns: null, ballsLeft: null, projected: null },
  batters: [], bowler: null, thisOver: [], firstInnings: null, freeHit: false, recent: [], details: {}, result: null, updatedAt: new Date(0).toISOString(),
}

function overBallLabel(ball: ReturnType<typeof deriveForInnings>['balls'][number]): string {
  if (ball.delivery === 'wide') return `Wd${ball.wideExtraRuns || ''}${ball.wicket ? 'W' : ''}`
  if (ball.delivery === 'noBall') {
    const extras = ball.byeRuns + ball.legByeRuns
    return `Nb${extras > 0 ? `B${extras}` : ball.batRuns > 0 ? String(ball.batRuns) : ''}${ball.wicket ? 'W' : ''}`
  }
  const runs = ball.batRuns + ball.byeRuns + ball.legByeRuns
  if (ball.wicket) return runs === 0 ? 'W' : `${ball.byeRuns > 0 || ball.legByeRuns > 0 ? `B${runs}` : runs}W`
  if (runs === 0) return '·'
  return ball.byeRuns > 0 || ball.legByeRuns > 0 ? `B${runs}` : String(runs)
}

export function buildLiveSnapshot(
  match: Match,
  allInnings: Innings[],
  inningsIndex: number,
  matchStatus: MatchStatus,
  now = new Date(),
): LiveSnapshot {
  try {
    const innings = allInnings[inningsIndex]
    const battingTeam = match.team1.id === innings.battingTeamId ? match.team1 : match.team2
    const bowlingTeam = match.team1.id === innings.bowlingTeamId ? match.team1 : match.team2
    const info = getLiveInfo(match, allInnings, inningsIndex)
    const derived = deriveForInnings(match, allInnings, inningsIndex)
    const summary = getInningsSummary(match, allInnings, inningsIndex)
    const nameFor = (id: string | null | undefined) => [...match.team1.players, ...match.team2.players].find((player) => player.id === id)?.name ?? ''
    const batterIds = [derived.strikerId, derived.nonStrikerId].filter((id): id is string => !!id)
    const lastBall = derived.balls.at(-1)
    const overIndex = lastBall?.over ?? Math.floor(derived.score.legalBalls / 6)
    const bowlerId = innings.currentBowlerId || derived.currentBowlerId
    const bowlerStats = bowlerId ? summary.bowling.find((row) => row.id === bowlerId) : undefined
    const first = inningsIndex === 1 && allInnings[0] ? getInningsSummary(match, allInnings, 0) : null
    const firstTeam = allInnings[0] ? (match.team1.id === allInnings[0].battingTeamId ? match.team1 : match.team2) : null
    const commentary = getCommentary(match, allInnings, inningsIndex)
    const status = matchStatus === 'complete' ? 'complete' : matchStatus === 'innings_break' ? 'innings_break' : 'live'
    const result = status === 'complete' ? getMatchResultFromState(match, allInnings).text : null
    return {
      v: 1,
      title: match.title || `${match.team1.name} vs ${match.team2.name}`,
      team1Name: match.team1.name,
      team2Name: match.team2.name,
      status,
      inningsIndex,
      battingTeamName: battingTeam.name,
      bowlingTeamName: bowlingTeam.name,
      score: { runs: info.runs, wickets: info.wickets, oversDisplay: info.oversDisplay, crr: info.crr, rrr: info.rrr, target: info.target, needRuns: info.needRuns, ballsLeft: info.ballsLeft, projected: info.projected },
      batters: batterIds.map((id) => {
        const row = summary.batting.find((player) => player.id === id)
        return { name: nameFor(id), runs: row?.runs ?? 0, balls: row?.ballsFaced ?? 0, onStrike: id === derived.strikerId }
      }),
      bowler: bowlerId ? { name: nameFor(bowlerId), overs: bowlerStats?.oversDisplay ?? '0.0', runs: bowlerStats?.runs ?? 0, wickets: bowlerStats?.wickets ?? 0 } : null,
      thisOver: derived.balls.filter((ball) => ball.over === overIndex).map(overBallLabel),
      firstInnings: first && firstTeam ? { teamName: firstTeam.name, runs: first.runs, wickets: first.wickets, oversDisplay: first.oversDisplay } : null,
      freeHit: derived.isFreeHitNext,
      recent: commentary.slice(-12).reverse().map((row) => row.text),
      details: { ...(match.details?.venue ? { venue: match.details.venue } : {}), ...(match.details?.playedAt ? { playedOn: playedOn(match.details.playedAt) } : {}) },
      result,
      updatedAt: now.toISOString(),
    }
  } catch {
    return { ...MINIMAL_SNAPSHOT, updatedAt: Number.isNaN(now.getTime()) ? MINIMAL_SNAPSHOT.updatedAt : now.toISOString() }
  }
}

function playedOn(value: string): string {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ''
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  return formatMatchDay(day)
}
