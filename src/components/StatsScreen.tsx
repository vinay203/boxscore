import { useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import type { PlayerStats } from '../stats'
import {
  buildStats,
  formatBattingLine,
  formatBowlingLine,
  formatFieldingLine,
  formatMatchDay,
  sortBatting,
  sortBowling,
  sortFielding,
} from '../stats'
import type { PlayerRole } from '../types'
import { useMatchStore } from '../store/matchStore'
import { BottomSheet } from './ui/BottomSheet'
import { Card } from './ui/Card'
import { PageTransition } from './ui/PageTransition'
import { ShareSheet } from './ShareSheet'
import { buildDayShareText } from '../share'
import { getMatchDay } from '../stats'

type Period = 'day' | 'all'
type StatTab = 'batting' | 'bowling' | 'fielding'

const roleLabels: Record<PlayerRole, string> = {
  batsman: 'Batsman',
  bowler: 'Bowler',
  allrounder: 'All-rounder',
  wicketkeeper: 'Wicketkeeper',
}

function statValue(value: number | null): string {
  return value === null ? '-' : value.toFixed(1)
}

function ProfileMetric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 border-b border-gray-100 last:border-0">
      <span className="text-xs text-gray-500">{label}</span>
      <span className="text-xs font-semibold text-gray-900 text-right">{value}</span>
    </div>
  )
}

function ProfileBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-4">
      <h4 className="text-sm font-semibold text-gray-900 mb-1">{title}</h4>
      <div>{children}</div>
    </div>
  )
}

export function StatsScreen() {
  const { matchHistory, playerPool, setScreen } = useMatchStore()
  const allStats = useMemo(() => buildStats(matchHistory, playerPool), [matchHistory, playerPool])
  const [period, setPeriod] = useState<Period>('day')
  const dayListKey = allStats.days.join('|')
  const [daySelection, setDaySelection] = useState(() => ({ day: allStats.days[0] ?? '', listKey: dayListKey }))
  const selectedDay = daySelection.listKey === dayListKey ? daySelection.day : allStats.days[0] ?? ''
  const [tab, setTab] = useState<StatTab>('batting')
  const [selectedPlayer, setSelectedPlayer] = useState<PlayerStats | null>(null)
  const [shareDayOpen, setShareDayOpen] = useState(false)
  const selectedDayText = selectedDay ? buildDayShareText(matchHistory, playerPool, selectedDay) : ''

  const stats = useMemo(() => period === 'day' && selectedDay
    ? buildStats(matchHistory, playerPool, { day: selectedDay })
    : period === 'day'
      ? { ...allStats, players: [], orange: null, purple: null }
      : allStats,
  [period, selectedDay, matchHistory, playerPool, allStats])

  const rows = useMemo(() => {
    if (tab === 'batting') return sortBatting(stats.players.filter((player) => player.batting.innings > 0))
    if (tab === 'bowling') return sortBowling(stats.players.filter((player) => player.bowling.innings > 0))
    return sortFielding(stats.players.filter((player) =>
      player.fielding.catches + player.fielding.stumpings + player.fielding.runOuts > 0,
    ))
  }, [tab, stats.players])

  const profile = selectedPlayer
    ? stats.players.find((player) => player.key === selectedPlayer.key) ?? null
    : null
  const poolPlayer = profile?.poolId ? playerPool.find((player) => player.id === profile.poolId) : undefined
  const scopeLabel = period === 'all' ? 'All time' : formatMatchDay(selectedDay)

  const mainValue = (player: PlayerStats): number => tab === 'batting'
    ? player.batting.runs
    : tab === 'bowling'
      ? player.bowling.wickets
      : player.fielding.catches + player.fielding.stumpings + player.fielding.runOuts

  const line = (player: PlayerStats): string => tab === 'batting'
    ? formatBattingLine(player)
    : tab === 'bowling'
      ? formatBowlingLine(player)
      : formatFieldingLine(player)

  return (
    <>
      <PageTransition className="pb-10">
        <button type="button" onClick={() => setScreen('home')} className="back-button mb-4 btn-press">
          <ArrowLeft size={16} /> Back
        </button>

        <div className="mb-4">
          <h1 className="text-2xl font-bold" style={{ color: 'var(--ink)' }}>Stats</h1>
          <p className="text-xs text-gray-400 mt-0.5">{matchHistory.length} finished match{matchHistory.length === 1 ? '' : 'es'}</p>
        </div>

        {matchHistory.length === 0 ? (
          <Card className="text-center py-8 px-4">
            <p className="text-sm text-gray-500">No finished matches yet. Stats appear after your first match.</p>
          </Card>
        ) : (
          <>
            <div className="flex gap-2 mb-3">
              {([['day', 'By Day'], ['all', 'All Time']] as const).map(([value, label]) => (
                <button key={value} type="button" onClick={() => setPeriod(value)} className={`toss-btn ${period === value ? 'selected' : ''}`} style={{ padding: '8px 12px', fontSize: '12px' }}>
                  {label}
                </button>
              ))}
            </div>

            {period === 'day' && allStats.days.length > 0 && (
              <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex gap-2 overflow-x-auto pb-2 min-w-0">
                {allStats.days.map((day) => (
                  <button key={day} type="button" onClick={() => setDaySelection({ day, listKey: dayListKey })} className={`toss-btn whitespace-nowrap ${selectedDay === day ? 'selected' : ''}`} style={{ padding: '8px 12px', fontSize: '12px' }}>
                    {formatMatchDay(day)}
                  </button>
                ))}
              </div>
              {selectedDay && matchHistory.some((entry) => getMatchDay(entry) === selectedDay) && <button type="button" onClick={() => setShareDayOpen(true)} className="text-xs text-gray-500 whitespace-nowrap">Share day</button>}
              </div>
            )}

            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3 mb-4">
              <Card className="p-3 min-w-0">
                <p className="text-xs font-semibold text-gray-500 flex items-center gap-1.5"><span className="w-[10px] h-[10px] rounded-full bg-[#F97316]" />Orange Cap</p>
                <p className="text-base font-bold text-gray-900 mt-2 truncate">{stats.orange?.name ?? '-'}</p>
                <p className="text-[11px] text-gray-400 mt-0.5">{stats.orange?.detail ?? 'No runs yet'}</p>
              </Card>
              <Card className="p-3 min-w-0">
                <p className="text-xs font-semibold text-gray-500 flex items-center gap-1.5"><span className="w-[10px] h-[10px] rounded-full bg-[#7C3AED]" />Purple Cap</p>
                <p className="text-base font-bold text-gray-900 mt-2 truncate">{stats.purple?.name ?? '-'}</p>
                <p className="text-[11px] text-gray-400 mt-0.5">{stats.purple?.detail ?? 'No wickets yet'}</p>
              </Card>
            </div>

            <div className="flex gap-2 mb-3">
              {(['batting', 'bowling', 'fielding'] as const).map((value) => (
                <button key={value} type="button" onClick={() => setTab(value)} className={`toss-btn ${tab === value ? 'selected' : ''}`} style={{ padding: '8px 12px', fontSize: '12px' }}>
                  {value[0]!.toUpperCase() + value.slice(1)}
                </button>
              ))}
            </div>

            {rows.length === 0 ? (
              <Card className="text-center py-6 px-4"><p className="text-sm text-gray-500">Nothing here yet.</p></Card>
            ) : (
              <div className="space-y-2">
                {rows.map((player, index) => (
                  <button key={player.key} type="button" onClick={() => setSelectedPlayer(player)} className="w-full text-left p-0 border-0 bg-transparent block btn-press">
                    <Card className="p-3 flex items-start gap-3">
                      <span className={`text-xs text-gray-400 pt-0.5 ${index < 3 ? 'font-semibold' : ''}`}>{index + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className={`block text-sm text-gray-900 truncate ${index < 3 ? 'font-bold' : 'font-medium'}`}>{player.name}</span>
                        <span className="block text-[10px] text-gray-400 mt-0.5 truncate">{line(player)}</span>
                      </span>
                      <span className={`text-sm text-gray-900 ${index < 3 ? 'font-bold' : 'font-semibold'}`}>{mainValue(player)}</span>
                    </Card>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </PageTransition>
      <ShareSheet open={shareDayOpen} onClose={() => setShareDayOpen(false)} title="Share match day" text={selectedDayText} />

      <BottomSheet open={!!profile} onClose={() => setSelectedPlayer(null)} title="Player profile">
        {profile && (
          <div className="max-h-[65vh] overflow-y-auto pr-1">
            <h3 className="text-base font-bold text-gray-900">{profile.name}</h3>
            <p className="text-xs text-gray-400 mt-0.5">{scopeLabel}</p>
            {poolPlayer?.role && <p className="text-xs text-gray-500 mt-1">{roleLabels[poolPlayer.role]}</p>}
            <div className="mt-3">
              <ProfileMetric label="Matches played" value={profile.matches} />
              <ProfileMetric label="Player of the Match" value={profile.potm} />
            </div>
            <ProfileBlock title="Batting">
              <ProfileMetric label="Innings" value={profile.batting.innings} />
              <ProfileMetric label="Runs" value={profile.batting.runs} />
              <ProfileMetric label="Balls" value={profile.batting.balls} />
              <ProfileMetric label="4s" value={profile.batting.fours} />
              <ProfileMetric label="6s" value={profile.batting.sixes} />
              <ProfileMetric label="High score" value={`${profile.batting.highScore}${profile.batting.highScoreNotOut ? '*' : ''}`} />
              <ProfileMetric label="Average" value={statValue(profile.batting.average)} />
              <ProfileMetric label="Strike rate" value={statValue(profile.batting.strikeRate)} />
              <ProfileMetric label="Not outs" value={profile.batting.notOuts} />
              <ProfileMetric label="50s" value={profile.batting.fifties} />
              <ProfileMetric label="100s" value={profile.batting.hundreds} />
            </ProfileBlock>
            <ProfileBlock title="Bowling">
              <ProfileMetric label="Innings" value={profile.bowling.innings} />
              <ProfileMetric label="Overs" value={profile.bowling.oversDisplay} />
              <ProfileMetric label="Runs" value={profile.bowling.runs} />
              <ProfileMetric label="Wickets" value={profile.bowling.wickets} />
              <ProfileMetric label="Maidens" value={profile.bowling.maidens} />
              <ProfileMetric label="Best" value={profile.bowling.best ? `${profile.bowling.best.wickets}/${profile.bowling.best.runs}` : '-'} />
              <ProfileMetric label="Economy" value={statValue(profile.bowling.economy)} />
              <ProfileMetric label="Average" value={statValue(profile.bowling.average)} />
              <ProfileMetric label="Strike rate" value={statValue(profile.bowling.strikeRate)} />
              <ProfileMetric label="3-wicket hauls" value={profile.bowling.threeWickets} />
              <ProfileMetric label="Wides" value={profile.bowling.wides} />
              <ProfileMetric label="No-balls" value={profile.bowling.noBalls} />
              <ProfileMetric label="Bouncers" value={profile.bowling.bouncers} />
            </ProfileBlock>
            <ProfileBlock title="Fielding">
              <ProfileMetric label="Catches" value={profile.fielding.catches} />
              <ProfileMetric label="Stumpings" value={profile.fielding.stumpings} />
              <ProfileMetric label="Run-outs" value={profile.fielding.runOuts} />
            </ProfileBlock>
          </div>
        )}
      </BottomSheet>
    </>
  )
}
