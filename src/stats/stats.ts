import { deriveForInnings, getChartData, getInningsSummary } from '../engine'
import { migrateLegacyInnings } from '../store/persistence'
import type { PoolPlayer, Player, Innings, Match, CompletedMatchSummary } from '../types'
import type { CapEntry, PlayerStats, StatsResult } from './types'

const PLACEHOLDER_NAME = /^Player \d+$/i

function poolPlayer(player: Player, pool: PoolPlayer[]): PoolPlayer | undefined {
  return player.poolId ? pool.find((candidate) => candidate.id === player.poolId) : undefined
}

export function playerKey(player: Player, pool: PoolPlayer[]): string {
  const linked = poolPlayer(player, pool)
  return linked ? linked.id : `name:${player.name.trim().toLocaleLowerCase()}`
}

function isPlaceholder(player: Player): boolean {
  return !player.poolId && PLACEHOLDER_NAME.test(player.name.trim())
}

function blankPlayerStats(key: string, name: string, poolId?: string): PlayerStats {
  return {
    key,
    name,
    ...(poolId ? { poolId } : {}),
    matches: 0,
    batting: {
      innings: 0, notOuts: 0, runs: 0, balls: 0, fours: 0, sixes: 0,
      highScore: 0, highScoreNotOut: false, fifties: 0, hundreds: 0,
      average: null, strikeRate: null,
    },
    bowling: {
      innings: 0, legalBalls: 0, oversDisplay: '0.0', runs: 0, wickets: 0,
      maidens: 0, wides: 0, noBalls: 0, bouncers: 0, best: null,
      economy: null, average: null, strikeRate: null, threeWickets: 0,
    },
    fielding: { catches: 0, stumpings: 0, runOuts: 0 },
    potm: 0,
  }
}

function makeStats(player: Player, pool: PoolPlayer[]): PlayerStats | null {
  if (isPlaceholder(player)) return null
  const linked = poolPlayer(player, pool)
  return blankPlayerStats(
    playerKey(player, pool),
    linked?.name ?? player.name,
    linked?.id,
  )
}

function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function usableMatch(match: unknown): match is Match {
  if (!isRecord(match)) return false
  const team1 = match.team1
  const team2 = match.team2
  const validTeam = (team: unknown) => isRecord(team) && typeof team.id === 'string' && typeof team.name === 'string' &&
    Array.isArray(team.players) && team.players.every((player) => isRecord(player) &&
      typeof player.id === 'string' && typeof player.name === 'string')
  return Number.isFinite(match.overs) && Number.isFinite(match.wicketLimit) &&
    Number.isFinite(match.playersPerTeam) && validTeam(team1) && validTeam(team2)
}

function usableInnings(innings: unknown, teamIds: Set<string>): innings is Innings {
  if (!isRecord(innings) || typeof innings.battingTeamId !== 'string' ||
    typeof innings.bowlingTeamId !== 'string' || !teamIds.has(innings.battingTeamId) ||
    !teamIds.has(innings.bowlingTeamId)) return false
  if (innings.events !== undefined && !Array.isArray(innings.events)) return false
  if (innings.balls !== undefined && !Array.isArray(innings.balls)) return false
  if (Array.isArray(innings.balls) && innings.balls.some((ball) => !isRecord(ball) ||
    typeof ball.batsmanId !== 'string' || typeof ball.bowlerId !== 'string' ||
    !Number.isFinite(ball.runs))) return false
  if (Array.isArray(innings.events) && innings.events.some((event) => {
    if (!isRecord(event) || typeof event.type !== 'string') return true
    if (event.type === 'ball') {
      const wicket = event.wicket
      return typeof event.bowlerId !== 'string' || !['legal', 'wide', 'noBall'].includes(String(event.delivery)) ||
        !Number.isFinite(event.batRuns) || !Number.isFinite(event.byeRuns) ||
        !Number.isFinite(event.legByeRuns) || !Number.isFinite(event.wideExtraRuns) ||
        (wicket !== undefined && (!isRecord(wicket) || typeof wicket.kind !== 'string' || typeof wicket.outId !== 'string'))
    }
    if (event.type === 'openers') return typeof event.strikerId !== 'string' || typeof event.nonStrikerId !== 'string'
    if (event.type === 'retiredHurt') return typeof event.batterId !== 'string'
    if (event.type === 'dismissal') return typeof event.outId !== 'string' || typeof event.kind !== 'string'
    if (event.type === 'penalty') return typeof event.runs !== 'number' || !Number.isFinite(event.runs)
    return !['swapEnds', 'endInnings'].includes(event.type)
  })) return false
  return true
}

export function getMatchInnings(entry: CompletedMatchSummary): Innings[] | null {
  try {
    if (!usableMatch(entry.match) || !Array.isArray(entry.innings) || entry.innings.length === 0) return null
    const match = entry.match
    const teamIds = new Set([match.team1.id, match.team2.id])
    if (!entry.innings.every((innings) => usableInnings(innings, teamIds))) return null
    const innings = entry.innings.map((item, index) => {
      const current = item as Innings
      const withEvents = Array.isArray(current.events)
        ? current
        : migrateLegacyInnings(current, match, entry.innings!, index)
      return { ...withEvents, events: [...(withEvents.events ?? [])] }
    })
    return innings.every((innings) => Array.isArray(innings.events)) ? innings : null
  } catch {
    return null
  }
}

export function getChartEntryData(entry: CompletedMatchSummary) {
  try {
    const innings = getMatchInnings(entry)
    return entry.match && innings ? getChartData(entry.match, innings) : null
  } catch {
    return null
  }
}

export function getMatchDay(entry: CompletedMatchSummary): string {
  const date = new Date(entry?.date)
  if (!Number.isFinite(date.getTime())) return ''
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function formatMatchDay(day: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!match) return ''
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  if (date.getFullYear() !== Number(match[1]) || date.getMonth() !== Number(match[2]) - 1 || date.getDate() !== Number(match[3])) return ''
  const parts = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  }).formatToParts(date)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? ''
  return `${part('weekday')} ${part('day')} ${part('month')} ${part('year')}`
}

function compareName(a: PlayerStats, b: PlayerStats): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
}

export function sortBatting(players: PlayerStats[]): PlayerStats[] {
  return [...players].sort((a, b) =>
    b.batting.runs - a.batting.runs ||
    (b.batting.strikeRate ?? -Infinity) - (a.batting.strikeRate ?? -Infinity) ||
    compareName(a, b),
  )
}

export function sortBowling(players: PlayerStats[]): PlayerStats[] {
  return [...players].sort((a, b) =>
    b.bowling.wickets - a.bowling.wickets ||
    (a.bowling.economy ?? Infinity) - (b.bowling.economy ?? Infinity) ||
    compareName(a, b),
  )
}

export function sortFielding(players: PlayerStats[]): PlayerStats[] {
  const dismissals = (player: PlayerStats) => player.fielding.catches + player.fielding.stumpings + player.fielding.runOuts
  return [...players].sort((a, b) => dismissals(b) - dismissals(a) || compareName(a, b))
}

function mergePlayer(target: PlayerStats, source: PlayerStats): void {
  target.matches += source.matches
  target.potm += source.potm
  target.batting.innings += source.batting.innings
  target.batting.notOuts += source.batting.notOuts
  target.batting.runs += source.batting.runs
  target.batting.balls += source.batting.balls
  target.batting.fours += source.batting.fours
  target.batting.sixes += source.batting.sixes
  target.batting.fifties += source.batting.fifties
  target.batting.hundreds += source.batting.hundreds
  if (source.batting.innings > 0 && (
    source.batting.highScore > target.batting.highScore ||
    (source.batting.highScore === target.batting.highScore && source.batting.highScoreNotOut && !target.batting.highScoreNotOut)
  )) {
    target.batting.highScore = source.batting.highScore
    target.batting.highScoreNotOut = source.batting.highScoreNotOut
  }
  target.bowling.innings += source.bowling.innings
  target.bowling.legalBalls += source.bowling.legalBalls
  target.bowling.runs += source.bowling.runs
  target.bowling.wickets += source.bowling.wickets
  target.bowling.maidens += source.bowling.maidens
  target.bowling.wides += source.bowling.wides
  target.bowling.noBalls += source.bowling.noBalls
  target.bowling.bouncers += source.bowling.bouncers
  target.bowling.threeWickets += source.bowling.threeWickets
  if (source.bowling.best && (!target.bowling.best ||
    source.bowling.best.wickets > target.bowling.best.wickets ||
    (source.bowling.best.wickets === target.bowling.best.wickets && source.bowling.best.runs < target.bowling.best.runs))) {
    target.bowling.best = { ...source.bowling.best }
  }
  target.fielding.catches += source.fielding.catches
  target.fielding.stumpings += source.fielding.stumpings
  target.fielding.runOuts += source.fielding.runOuts
}

function finalize(players: PlayerStats[]): void {
  for (const player of players) {
    const dismissals = player.batting.innings - player.batting.notOuts
    player.batting.average = dismissals > 0 ? player.batting.runs / dismissals : null
    player.batting.strikeRate = player.batting.balls > 0 ? player.batting.runs / player.batting.balls * 100 : null
    player.bowling.oversDisplay = formatOvers(player.bowling.legalBalls)
    player.bowling.economy = player.bowling.legalBalls > 0
      ? player.bowling.runs / (player.bowling.legalBalls / 6)
      : null
    player.bowling.average = player.bowling.wickets > 0 ? player.bowling.runs / player.bowling.wickets : null
    player.bowling.strikeRate = player.bowling.wickets > 0 ? player.bowling.legalBalls / player.bowling.wickets : null
  }
}

function makeOrange(player: PlayerStats): CapEntry {
  return {
    key: player.key,
    name: player.name,
    value: player.batting.runs,
    detail: `${player.batting.runs} ${player.batting.runs === 1 ? 'run' : 'runs'}, SR ${player.batting.strikeRate?.toFixed(1) ?? '—'}`,
  }
}

function makePurple(player: PlayerStats): CapEntry {
  return {
    key: player.key,
    name: player.name,
    value: player.bowling.wickets,
    detail: `${player.bowling.wickets} ${player.bowling.wickets === 1 ? 'wicket' : 'wickets'}, eco ${player.bowling.economy?.toFixed(1) ?? '—'}`,
  }
}

export function buildStats(
  history: CompletedMatchSummary[],
  pool: PoolPlayer[],
  filter?: { day?: string },
): StatsResult {
  const days = [...new Set(history.map(getMatchDay).filter(Boolean))].sort((a, b) => b.localeCompare(a))
  const allPlayers = new Map<string, PlayerStats>()

  for (const entry of history) {
    const day = getMatchDay(entry)
    if (filter?.day !== undefined && (!day || day !== filter.day)) continue
    if (entry.isSuperOver) continue
    const innings = getMatchInnings(entry)
    const match = entry.match
    if (!innings || !match) continue

    const localPlayers = new Map<string, PlayerStats>()
    const playerById = new Map<string, Player>()
    const ensure = (player: Player): PlayerStats | null => {
      const fresh = makeStats(player, pool)
      if (!fresh) return null
      const old = localPlayers.get(fresh.key)
      if (old) {
        if (fresh.poolId) {
          old.poolId = fresh.poolId
          old.name = fresh.name
        }
        return old
      }
      localPlayers.set(fresh.key, fresh)
      return fresh
    }

    try {
      const squadKeys = new Set<string>()
      for (const player of [...match.team1.players, ...match.team2.players]) {
        playerById.set(player.id, player)
        const stats = ensure(player)
        if (stats) squadKeys.add(stats.key)
      }
      for (const key of squadKeys) localPlayers.get(key)!.matches = 1

      for (let index = 0; index < innings.length; index++) {
        const summary = getInningsSummary(match, innings, index)
        const derived = deriveForInnings(match, innings, index)
        for (const row of summary.batting) {
          const player = playerById.get(row.id)
          if (!player) continue
          const stats = ensure(player)
          if (!stats || row.status === 'didNotBat') continue
          const notOut = row.status === 'batting' || row.status === 'retiredHurt'
          stats.batting.innings += 1
          if (notOut) stats.batting.notOuts += 1
          stats.batting.runs += row.runs
          stats.batting.balls += row.ballsFaced
          stats.batting.fours += row.fours
          stats.batting.sixes += row.sixes
          if (row.runs >= 100) stats.batting.hundreds += 1
          else if (row.runs >= 50) stats.batting.fifties += 1
          if (row.runs > stats.batting.highScore ||
            (row.runs === stats.batting.highScore && notOut && !stats.batting.highScoreNotOut)) {
            stats.batting.highScore = row.runs
            stats.batting.highScoreNotOut = notOut
          }
        }

        for (const row of summary.bowling) {
          const player = playerById.get(row.id)
          if (!player) continue
          const stats = ensure(player)
          if (!stats) continue
          stats.bowling.innings += 1
          stats.bowling.legalBalls += derived.bowling[row.id]?.legalBalls ?? 0
          stats.bowling.runs += row.runs
          stats.bowling.wickets += row.wickets
          stats.bowling.maidens += row.maidens
          stats.bowling.wides += row.wides
          stats.bowling.noBalls += row.noBalls
          stats.bowling.bouncers += row.bouncers
          if (row.wickets >= 3) stats.bowling.threeWickets += 1
          if (!stats.bowling.best || row.wickets > stats.bowling.best.wickets ||
            (row.wickets === stats.bowling.best.wickets && row.runs < stats.bowling.best.runs)) {
            stats.bowling.best = { wickets: row.wickets, runs: row.runs }
          }
        }

        for (const ball of derived.balls) {
          const wicket = ball.wicket
          if (!wicket?.fielderId) continue
          const player = playerById.get(wicket.fielderId)
          if (!player) continue
          const stats = ensure(player)
          if (!stats) continue
          if (wicket.kind === 'caught') stats.fielding.catches += 1
          else if (wicket.kind === 'stumped') stats.fielding.stumpings += 1
          else if (wicket.kind === 'runOut') stats.fielding.runOuts += 1
        }
      }

      const potmName = entry.potm?.name?.trim()
      if (potmName && !PLACEHOLDER_NAME.test(potmName)) {
        const wanted = potmName.toLocaleLowerCase()
        const player = [...match.team1.players, ...match.team2.players].find((candidate) =>
          candidate.name.trim().toLocaleLowerCase() === wanted && !isPlaceholder(candidate),
        )
        const stats = player ? ensure(player) : null
        if (stats) stats.potm += 1
      }

      for (const [key, player] of localPlayers) {
        const existing = allPlayers.get(key)
        if (existing) mergePlayer(existing, player)
        else allPlayers.set(key, player)
      }
    } catch {
      // A damaged history entry is excluded without affecting other matches.
    }
  }

  const players = [...allPlayers.values()]
  finalize(players)
  const orangeLeader = sortBatting(players).find((player) => player.batting.runs > 0)
  const purpleLeader = sortBowling(players).find((player) => player.bowling.wickets > 0)
  return {
    players,
    orange: orangeLeader ? makeOrange(orangeLeader) : null,
    purple: purpleLeader ? makePurple(purpleLeader) : null,
    days,
  }
}
