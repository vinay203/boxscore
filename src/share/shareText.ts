import { getInningsSummary, getPlayerOfTheMatch } from '../engine'
import { getMatchInnings, getMatchDay, formatMatchDay, buildStats } from '../stats'
import type { CompletedMatchSummary, PoolPlayer, Player } from '../types'

function playerName(player: Player, entry: CompletedMatchSummary): string {
  return `${player.name}${player.id === entry.match?.joker?.playerId ? ' (J)' : ''}`
}

export function buildMatchShareText(entry: CompletedMatchSummary, pool: PoolPlayer[]): string {
  try {
    void pool
    if (!entry) return ''
    const match = entry.match
    const innings = getMatchInnings(entry)
    const lines: string[] = []
    lines.push(`🏏 ${entry.title || `${entry.team1Name} vs ${entry.team2Name}`}${entry.isSuperOver ? ' (Super Over)' : ''}`)
    const date = formatMatchDay(getMatchDay(entry))
    if (date || match?.details?.venue) lines.push([date, match?.details?.venue].filter(Boolean).join(' - '))
    if (match && innings) {
      innings.forEach((inn, i) => {
        const team = inn.battingTeamId === match.team1.id ? match.team1 : match.team2
        const summary = getInningsSummary(match, innings, i)
        lines.push(`${team.name} ${summary.runs}/${summary.wickets} (${summary.oversDisplay} ov)`)
      })
    }
    if (entry.resultText) lines.push(entry.resultText)
    if (entry.potm?.name || match && innings) {
      const potm = entry.potm ?? getPlayerOfTheMatch(match!, innings!)
      lines.push(`Player of the Match: ${potm.name} - ${potm.stat}`)
    }
    if (match && innings) {
      innings.forEach((inn, i) => {
        const team = inn.battingTeamId === match.team1.id ? match.team1 : match.team2
        const rows = getInningsSummary(match, innings, i).batting.filter((row) => row.status !== 'didNotBat')
          .sort((a, b) => b.runs - a.runs || a.ballsFaced - b.ballsFaced).slice(0, 3)
          .map((row) => {
            const player = team.players.find((item) => item.id === row.id)
            return `${player ? playerName(player, entry) : row.name} ${row.runs}${row.status === 'batting' || row.status === 'retiredHurt' ? '*' : ''} (${row.ballsFaced})`
          })
        if (rows.length) lines.push(`${team.name} batting: ${rows.join(', ')}`)
      })
      innings.forEach((inn, i) => {
        const team = inn.bowlingTeamId === match.team1.id ? match.team1 : match.team2
        const rows = getInningsSummary(match, innings, i).bowling.sort((a, b) => b.wickets - a.wickets || a.runs - b.runs).slice(0, 2)
          .map((row) => {
            const player = team.players.find((item) => item.id === row.id)
            return `${player ? playerName(player, entry) : row.name} ${row.wickets}/${row.runs} (${row.oversDisplay})`
          })
        if (rows.length) lines.push(`${team.name} bowling: ${rows.join(', ')}`)
      })
    }
    lines.push('Scored with Overbook')
    return lines.join('\n')
  } catch {
    return entry?.team1Name && entry.team2Name
      ? [`🏏 ${entry.title || `${entry.team1Name} vs ${entry.team2Name}`}${entry.isSuperOver ? ' (Super Over)' : ''}`, entry.resultText, 'Scored with Overbook'].filter(Boolean).join('\n')
      : ''
  }
}

export function buildDayShareText(history: CompletedMatchSummary[], pool: PoolPlayer[], day: string): string {
  try {
    const matches = history.filter((entry) => getMatchDay(entry) === day)
    if (!matches.length) return ''
    const lines = [`🏏 ${formatMatchDay(day)}`]
    matches.forEach((entry, index) => {
      const innings = getMatchInnings(entry) ?? []
      const scores = innings.map((inn, idx) => {
        const match = entry.match!
        const team = inn.battingTeamId === match.team1.id ? match.team1 : match.team2
        const summary = getInningsSummary(match, innings, idx)
        return `${team.name} ${summary.runs}/${summary.wickets}`
      })
      lines.push(`${index + 1}. ${scores.join(' v ')} - ${entry.resultText}${entry.isSuperOver ? ' (Super Over)' : ''}`)
    })
    const stats = buildStats(history, pool, { day })
    if (stats.orange) lines.push(`Orange Cap: ${stats.orange.name} ${stats.orange.value} ${stats.orange.value === 1 ? 'run' : 'runs'}`)
    if (stats.purple) lines.push(`Purple Cap: ${stats.purple.name} ${stats.purple.value} ${stats.purple.value === 1 ? 'wicket' : 'wickets'}`)
    lines.push('Scored with Overbook')
    return lines.join('\n')
  } catch { return '' }
}
