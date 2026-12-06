import type { Innings, Match } from '../types'
import type { InningsEvent } from './types'
import { deriveForInnings, rulesFromMatch } from './adapter'
import { getInningsSummary } from './views'

export type CommentaryRow =
  | { kind: 'ball'; eventId: string; over: number; label: string; text: string; isWicket: boolean; isBoundary: boolean }
  | { kind: 'over'; over: number; text: string }
  | { kind: 'note'; eventId: string; text: string }

function name(match: Match, playerId?: string): string {
  if (!playerId) return 'Unknown'
  return [...match.team1.players, ...match.team2.players].find((player) => player.id === playerId)?.name ?? playerId
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
function runWord(n: number): string { return n === 0 ? 'no run' : n === 4 ? 'FOUR' : n === 6 ? 'SIX' : n === 1 ? '1 run' : plural(n, 'run') }

export function getCommentary(match: Match, allInnings: Innings[], inningsIndex: number): CommentaryRow[] {
  try {
    const innings = allInnings[inningsIndex]
    if (!innings || !Array.isArray(innings.events)) return []
    const derived = deriveForInnings(match, allInnings, inningsIndex)
    const summary = getInningsSummary(match, allInnings, inningsIndex)
    const balls = new Map(derived.balls.map((ball) => [ball.eventId, ball]))
    const ballOrder = new Map(derived.balls.map((ball, index) => [ball.eventId, index]))
    const finalBallId = [...derived.balls].at(-1)?.eventId
    const lastByOver = new Map<number, typeof derived.balls[number]>()
    for (const ball of derived.balls) lastByOver.set(ball.over, ball)
    const rows: CommentaryRow[] = []
    for (const event of innings.events as InningsEvent[]) {
      if (event.type === 'penalty') { rows.push({ kind: 'note', eventId: event.id, text: `Penalty runs: +${event.runs}` }); continue }
      if (event.type === 'dismissal') { rows.push({ kind: 'note', eventId: event.id, text: `${name(match, event.outId)} ${event.kind === 'retiredOut' ? 'retired out' : 'timed out'}` }); continue }
      if (event.type === 'retiredHurt') { rows.push({ kind: 'note', eventId: event.id, text: `${name(match, event.batterId)} retired hurt` }); continue }
      if (event.type !== 'ball') continue
      const ball = balls.get(event.id)
      if (!ball) continue
      let outcome: string
      if (ball.delivery === 'wide') outcome = ball.wideExtraRuns > 0 ? `wide, ${plural(ball.wideExtraRuns, 'run')}` : 'wide'
      else if (ball.delivery === 'noBall') {
        outcome = 'no ball'
        if (ball.byeRuns) outcome += `, ${plural(ball.byeRuns, 'bye')}`
        else if (ball.legByeRuns) outcome += `, ${plural(ball.legByeRuns, 'leg bye')}`
        else if (ball.batRuns) outcome += `, ${runWord(ball.batRuns)}`
        const currentBallIndex = ballOrder.get(ball.eventId) ?? -1
        if ((rulesFromMatch(match).freeHitAfterNoBall && ball.delivery === 'noBall') || derived.balls.slice(currentBallIndex + 1).some((next) => next.isFreeHit)) outcome += ', free hit next'
      } else if (ball.byeRuns) outcome = plural(ball.byeRuns, 'bye')
      else if (ball.legByeRuns) outcome = plural(ball.legByeRuns, 'leg bye')
      else outcome = runWord(ball.batRuns)
      if (ball.bouncer) outcome += ', bouncer'
      const wicketText = ball.wicket ? summary.batting.find((player) => player.id === ball.wicket?.outId)?.dismissalText ?? 'out' : ''
      if (ball.wicket) outcome = `OUT! ${name(match, ball.wicket.outId)} ${wicketText}${ball.wicket.kind === 'runOut' && ball.totalRuns ? `, ${plural(ball.totalRuns, 'run')} completed` : ''}`
      rows.push({ kind: 'ball', eventId: event.id, over: ball.over, label: `${ball.over + 1}.${ball.ballInOver}`, text: `${name(match, ball.bowlerId)} to ${name(match, ball.strikerId)}, ${outcome}`, isWicket: !!ball.wicket, isBoundary: (ball.delivery === 'legal' || ball.delivery === 'noBall') && (ball.batRuns === 4 || ball.batRuns === 6) })
      if (lastByOver.get(ball.over)?.eventId === ball.eventId && (ball.isLegal && (ball.ballInOver === 6) || (derived.isComplete && ball.eventId === finalBallId))) {
        const overBalls = derived.balls.filter((item) => item.over === ball.over)
        const runs = overBalls.reduce((sum, item) => sum + item.totalRuns, 0)
        const wickets = overBalls.filter((item) => item.wicket).length
        const bowler = [...overBalls].reverse().find((item) => item.isLegal)?.bowlerId ?? ball.bowlerId
        rows.push({ kind: 'over', over: ball.over, text: `${derived.isComplete && ball.eventId === finalBallId && ball.ballInOver !== 6 ? 'End of innings' : `End of over ${ball.over + 1}`} - ${runs} runs, ${wickets} wicket${wickets === 1 ? '' : 's'} - ${name(match, bowler)}` })
      }
    }
    return rows
  } catch { return [] }
}
