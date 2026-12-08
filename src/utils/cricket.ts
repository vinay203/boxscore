import type { Match, Player, Team } from '../types'
import { areHapticsEnabled } from '../settings/settings'

export function generateId(): string {
  return crypto.randomUUID()
}

export function getTeamById(match: Match, teamId: string): Team {
  return match.team1.id === teamId ? match.team1 : match.team2
}

export function getPlayerById(team: Team, playerId: string): Player | undefined {
  return team.players.find((p) => p.id === playerId)
}

export function getPlayerName(match: Match, teamId: string, playerId: string): string {
  const team = getTeamById(match, teamId)
  return getPlayerById(team, playerId)?.name ?? 'Unknown'
}

export const VIBRATION_PATTERNS = {
  boundary: [15, 40, 15],
  wicket: [60],
} as const

export type NamedVibrationPattern = keyof typeof VIBRATION_PATTERNS

export function vibrate(pattern: NamedVibrationPattern | 'tap' = 'tap'): void {
  if (!areHapticsEnabled() || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
  try {
    navigator.vibrate(pattern === 'tap' ? 30 : [...VIBRATION_PATTERNS[pattern]])
  } catch { /* Haptics are optional and must never interrupt scoring. */ }
}
