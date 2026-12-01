import type { CompletedMatchSummary, PoolPlayer } from '../types'
import { buildStats, formatMatchDay, getMatchDay } from './stats'
import type { CapEntry, PlayerStats } from './types'

export interface HistoryDayGroup {
  day: string
  label: string
  entries: CompletedMatchSummary[]
}

export function formatBattingLine(player: PlayerStats): string {
  const highScore = `${player.batting.highScore}${player.batting.highScoreNotOut ? '*' : ''}`
  const average = player.batting.average === null ? '-' : player.batting.average.toFixed(1)
  const strikeRate = player.batting.strikeRate === null ? '-' : player.batting.strikeRate.toFixed(1)
  return `Inns ${player.batting.innings} - HS ${highScore} - Avg ${average} - SR ${strikeRate} - 4s ${player.batting.fours} - 6s ${player.batting.sixes}`
}

export function formatBowlingLine(player: PlayerStats): string {
  const economy = player.bowling.economy === null ? '-' : player.bowling.economy.toFixed(1)
  const best = player.bowling.best ? `${player.bowling.best.wickets}/${player.bowling.best.runs}` : '-'
  const average = player.bowling.average === null ? '-' : player.bowling.average.toFixed(1)
  return `Ov ${player.bowling.oversDisplay} - Runs ${player.bowling.runs} - Eco ${economy} - Best ${best} - Avg ${average}`
}

export function formatFieldingLine(player: PlayerStats): string {
  return `Ct ${player.fielding.catches} - St ${player.fielding.stumpings} - RO ${player.fielding.runOuts}`
}

export function groupHistoryByDay(history: CompletedMatchSummary[]): HistoryDayGroup[] {
  const groups = new Map<string, CompletedMatchSummary[]>()
  for (const entry of history) {
    const day = getMatchDay(entry)
    const entries = groups.get(day) ?? []
    entries.push(entry)
    groups.set(day, entries)
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a === '' ? 1 : b === '' ? -1 : b.localeCompare(a))
    .map(([day, entries]) => ({
      day,
      label: day ? formatMatchDay(day) : 'Unknown date',
      entries,
    }))
}

export function getDayCaps(
  history: CompletedMatchSummary[],
  pool: PoolPlayer[],
  day: string,
): { orange: CapEntry | null; purple: CapEntry | null } {
  const stats = buildStats(history, pool, { day })
  return { orange: stats.orange, purple: stats.purple }
}

export function formatDayCapsLine(caps: { orange: CapEntry | null; purple: CapEntry | null }): string {
  const parts: string[] = []
  if (caps.orange) parts.push(`Orange Cap: ${caps.orange.name} ${caps.orange.value} ${caps.orange.value === 1 ? 'run' : 'runs'}`)
  if (caps.purple) parts.push(`Purple Cap: ${caps.purple.name} ${caps.purple.value} ${caps.purple.value === 1 ? 'wicket' : 'wickets'}`)
  return parts.join(' - ')
}
