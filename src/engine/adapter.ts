import type {
  Innings,
  InningsStatus,
  Match,
  Player,
} from '../types'
import { deriveInnings } from './deriveInnings'
import {
  defaultRules,
  type DerivedInnings,
  type InningsContext,
  type MatchRules,
} from './types'

export function rulesFromMatch(match: Match): MatchRules {
  return {
    ...defaultRules,
    overs: match.overs,
    wicketsPerInnings: match.wicketLimit,
    playersPerTeam: match.playersPerTeam,
    jokerEnabled: !!match.joker,
    jokerId: match.joker?.playerId,
    jokerCanBat: match.joker?.canBat ?? defaultRules.jokerCanBat,
    jokerCanBowl: match.joker?.canBowl ?? defaultRules.jokerCanBowl,
    freeHitAfterNoBall: match.rules?.freeHitAfterNoBall ?? defaultRules.freeHitAfterNoBall,
    freeHitAfterWide: match.rules?.freeHitAfterWide ?? defaultRules.freeHitAfterWide,
    wideRuns: match.rules?.wideRuns ?? defaultRules.wideRuns,
    noBallRuns: match.rules?.noBallRuns ?? defaultRules.noBallRuns,
    bouncersPerOver: match.rules?.bouncersPerOver ?? defaultRules.bouncersPerOver,
    bouncerOverLimitIsNoBall: match.rules?.bouncerOverLimitIsNoBall ?? defaultRules.bouncerOverLimitIsNoBall,
    maxOversPerBowler: match.rules?.maxOversPerBowler ?? defaultRules.maxOversPerBowler,
    lastManStands: match.rules?.lastManStands ?? defaultRules.lastManStands,
  }
}

export function getCurrentOverBouncers(
  match: Match,
  allInnings: Innings[],
  inningsIndex: number,
): { count: number; limit: number; limitReached: boolean } {
  const derived = deriveForInnings(match, allInnings, inningsIndex)
  const inn = allInnings[inningsIndex]
  const bowlerId = inn?.currentBowlerId || derived.balls.at(-1)?.bowlerId
  const overIndex = Math.floor(derived.score.legalBalls / 6)
  const count = bowlerId
    ? derived.balls.filter((ball) => ball.over === overIndex && ball.bowlerId === bowlerId && ball.bouncer).length
    : 0
  const limit = rulesFromMatch(match).bouncersPerOver
  return { count, limit, limitReached: limit > 0 && count >= limit }
}

function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`
}

export function getBowlerQuotas(
  match: Match,
  allInnings: Innings[],
  inningsIndex: number,
): Record<string, { legalBalls: number; oversDisplay: string; maxBalls: number; atLimit: boolean }> {
  const innings = allInnings[inningsIndex]
  const derived = deriveForInnings(match, allInnings, inningsIndex)
  const bowlingTeam = match.team1.id === innings?.bowlingTeamId ? match.team1 : match.team2
  const maxBalls = rulesFromMatch(match).maxOversPerBowler * 6
  return Object.fromEntries(bowlingTeam.players.map((player) => {
    const legalBalls = derived.bowling[player.id]?.legalBalls ?? 0
    return [player.id, {
      legalBalls,
      oversDisplay: formatOvers(legalBalls),
      maxBalls,
      atLimit: maxBalls > 0 && legalBalls >= maxBalls,
    }]
  }))
}

export function getBowlingCapacityError(match: Match): string | undefined {
  const maxOvers = rulesFromMatch(match).maxOversPerBowler
  if (maxOvers <= 0) return undefined
  const jokerCanBowl = match.joker?.canBowl ?? true
  const possibleBowlers = [match.team1, match.team2].map((team) => team.players.filter((player) =>
    jokerCanBowl || player.id !== match.joker?.playerId,
  ).length)
  const count = Math.min(...possibleBowlers)
  const coveredOvers = count * maxOvers
  if (coveredOvers >= match.overs) return undefined
  return `With ${count} possible bowlers, a maximum of ${maxOvers} ${maxOvers === 1 ? 'over' : 'overs'} each only covers ${coveredOvers} overs.`
}

export function getBowlerChoices(match: Match, inningsIndex: number): Player[] {
  const bowlingTeam = inningsIndex === 0
    ? (match.team1.id === match.battingFirstId ? match.team2 : match.team1)
    : (match.team1.id === match.battingFirstId ? match.team1 : match.team2)
  return bowlingTeam.players.filter((player) =>
    match.joker?.canBowl !== false || player.id !== match.joker.playerId,
  )
}

export function deriveForInnings(
  match: Match,
  allInnings: Innings[],
  inningsIndex: number,
): DerivedInnings {
  return deriveInnings(allInnings[inningsIndex]?.events ?? [], getInningsContext(match, allInnings, inningsIndex))
}

export function getInningsContext(
  match: Match,
  allInnings: Innings[],
  inningsIndex: number,
): InningsContext {
  const rules = rulesFromMatch(match)
  const currentInnings = allInnings[inningsIndex]
  const battingTeam =
    match.team1.id === currentInnings.battingTeamId ? match.team1 : match.team2
  const battingPlayerIds = battingTeam.players.map((p) => p.id)

  const players: Record<string, { name: string }> = {}
  for (const p of match.team1.players) {
    players[p.id] = { name: p.name }
  }
  for (const p of match.team2.players) {
    players[p.id] = { name: p.name }
  }

  let target: number | undefined = undefined
  if (inningsIndex === 1 && allInnings[0]) {
    const d0 = deriveForInnings(match, allInnings, 0)
    target = d0.score.runs + 1
  }

  return {
    rules,
    battingPlayerIds,
    players,
    target,
  }
}

export function syncInnings(
  innings: Innings,
  match: Match,
  allInnings: Innings[],
  inningsIndex: number,
): Innings {
  const updatedAllInnings = [...allInnings]
  updatedAllInnings[inningsIndex] = innings

  const derived = deriveForInnings(match, updatedAllInnings, inningsIndex)
  const currentBatsmanIds: [string, string] = [
    derived.strikerId ?? '',
    derived.nonStrikerId ?? '',
  ]
  const pendingBatsmanSelection = !(innings.events ?? []).some(
    (e) => e.type === 'openers',
  )
  const status: InningsStatus = derived.isComplete ? 'complete' : 'live'

  const needsNewBowler = derived.needsNewBowler
  const bowlerAlreadySelected =
    needsNewBowler &&
    innings.currentBowlerId !== '' &&
    innings.currentBowlerId !== derived.currentBowlerId &&
    !innings.pendingBowlerSelection

  const currentBowlerId =
    needsNewBowler && !bowlerAlreadySelected ? '' : innings.currentBowlerId
  const pendingBowlerSelection =
    (needsNewBowler && !bowlerAlreadySelected) ||
    (derived.balls.length === 0 && !currentBowlerId) ||
    innings.pendingBowlerSelection

  return {
    ...innings,
    currentBatsmanIds,
    currentBowlerId,
    pendingBatsmanSelection,
    pendingBowlerSelection,
    status,
  }
}
