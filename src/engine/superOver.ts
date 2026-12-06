import { deriveForInnings } from './adapter'
import { migrateLegacyInnings } from '../store/persistence'
import type { SetupDraft } from '../store/matchStore'
import type { CompletedMatchSummary, PoolPlayer } from '../types'

export function isTiedMatch(entry: CompletedMatchSummary): boolean {
  try {
    if (!entry || !entry.match) return false
    const match = entry.match
    if (!match || !Array.isArray(entry.innings) || entry.innings.length < 2) return false
    const innings = entry.innings.slice(0, 2).map((item, index) =>
      Array.isArray(item.events) ? item : migrateLegacyInnings(item, match, entry.innings!, index),
    )
    if (innings.some((item) => !Array.isArray(item.events))) return false
    const first = deriveForInnings(entry.match, innings, 0)
    const second = deriveForInnings(entry.match, innings, 1)
    return second.isComplete && first.score.runs === second.score.runs
  } catch {
    return false
  }
}

export function buildSuperOverDraft(entry: CompletedMatchSummary, pool: PoolPlayer[]): Partial<SetupDraft> {
  const match = entry.match!
  const jokerId = match.joker?.playerId
  const squad = (team: typeof match.team1) => team.players.filter((player) => player.id !== jokerId)
  const team1Players = squad(match.team1)
  const team2Players = squad(match.team2)
  const playersPerTeam = Math.min(11, Math.max(3, team1Players.length, team2Players.length))
  const namesAndRoles = (players: typeof team1Players) => ({
    names: Array.from({ length: playersPerTeam }, (_, index) => {
      const player = players[index]
      if (!player) return ''
      return !player.poolId && /^Player \d+$/i.test(player.name.trim()) ? '' : player.name
    }),
    roles: Array.from({ length: playersPerTeam }, (_, index) => players[index]?.role ?? null),
  })
  const first = namesAndRoles(team1Players)
  const second = namesAndRoles(team2Players)
  const captainIndex = (team: typeof match.team1, players: typeof team1Players) => {
    if (!team.captainId) return null
    const index = players.findIndex((player) => player.id === team.captainId)
    return index >= 0 ? index : null
  }
  const firstBatting = entry.innings?.[0]?.battingTeamId
  const secondTeamBatted = firstBatting === match.team1.id ? 2 : 1
  void pool
  const jokerPlayer = jokerId
    ? [...match.team1.players, ...match.team2.players].find((player) => player.id === jokerId)
    : undefined
  const rules = match.rules ?? {}
  return {
    overs: 1,
    wicketLimit: 2,
    playersPerTeam,
    team1Name: match.team1.name,
    team1Players: first.names,
    team1Roles: first.roles,
    team2Name: match.team2.name,
    team2Players: second.names,
    team2Roles: second.roles,
    team1CaptainIndex: captainIndex(match.team1, team1Players),
    team2CaptainIndex: captainIndex(match.team2, team2Players),
    tossWinnerTeam: secondTeamBatted as 1 | 2,
    tossChoice: 'bat',
    jokerName: jokerPlayer?.name ?? '',
    jokerCanBat: match.joker?.canBat ?? true,
    jokerCanBowl: match.joker?.canBowl ?? true,
    freeHitAfterNoBall: rules.freeHitAfterNoBall ?? true,
    freeHitAfterWide: rules.freeHitAfterWide ?? false,
    wideRuns: rules.wideRuns ?? 1,
    noBallRuns: rules.noBallRuns ?? 1,
    lastManStands: false,
    bouncersPerOver: rules.bouncersPerOver ?? 2,
    bouncerOverLimitIsNoBall: rules.bouncerOverLimitIsNoBall ?? false,
    maxOversPerBowler: 0,
  }
}
