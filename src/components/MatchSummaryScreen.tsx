import { useState } from 'react'
import { ChevronDown, ChevronUp, Share2, Trophy } from 'lucide-react'
import { Button } from './ui/Button'
import { Card } from './ui/Card'
import { PageTransition } from './ui/PageTransition'
import { BottomSheet } from './ui/BottomSheet'
import { ScorecardScreen } from './ScorecardScreen'
import { useMatchStore } from '../store/matchStore'
import toast from 'react-hot-toast'
import {
  getInningsSummary,
  getMatchResultFromState,
  getPlayerOfTheMatch,
  isTiedMatch,
} from '../engine'
import { getTeamById } from '../utils/cricket'
import { formatMatchDay, getChartEntryData, getMatchDay } from '../stats/stats'
import { buildMatchShareText, buildShareCardLayout, shareCardToBlob } from '../share'
import { ShareSheet } from './ShareSheet'
import { LiveShareSheet } from './LiveShareSheet'
import { MatchCharts } from './charts/MatchCharts'

export function MatchSummaryScreen() {
  const { match, innings, resetToHome, matchHistory, reopenFinishedMatch, startSuperOver, liveShare } = useMatchStore()
  const [expandedInnings, setExpandedInnings] = useState<number | null>(null)
  const [reopenOpen, setReopenOpen] = useState(false)
  const [reopenError, setReopenError] = useState('')
  const [shareOpen, setShareOpen] = useState(false)
  const [liveShareOpen, setLiveShareOpen] = useState(false)
  const [chartsOpen, setChartsOpen] = useState(false)

  if (!match) return null

  const liveShareMatches = liveShare?.matchId === (match as typeof match & { id?: string }).id

  const result = getMatchResultFromState(match, innings)
  const potm = getPlayerOfTheMatch(match, innings)
  const finishedHistoryId = matchHistory.find((entry) =>
    entry.match?.team1.id === match.team1.id && entry.match.team2.id === match.team2.id &&
    JSON.stringify(entry.innings) === JSON.stringify(innings),
  )?.id

  const confirmReopen = () => {
    if (!finishedHistoryId) return
    const result = reopenFinishedMatch(finishedHistoryId)
    if (!result.ok) {
      setReopenError(result.error ?? 'Could not reopen match')
      return
    }
    setReopenOpen(false)
  }
  const finishedEntry = finishedHistoryId ? matchHistory.find((entry) => entry.id === finishedHistoryId) : undefined
  const shareText = finishedEntry ? buildMatchShareText(finishedEntry, useMatchStore.getState().playerPool) : ''
  const safe = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'team'
  const shareFilename = `overbook-${safe(match.team1.name)}-v-${safe(match.team2.name)}-${getMatchDay(finishedEntry ?? { date: match.details?.playedAt ?? new Date().toISOString() } as never)}.png`
  const getShareImage = async () => {
    if (!finishedEntry) throw new Error('Match history entry is not available')
    return shareCardToBlob(buildShareCardLayout(finishedEntry, useMatchStore.getState().playerPool))
  }
  const beginSuperOver = () => {
    if (!finishedHistoryId) return
    const started = startSuperOver(finishedHistoryId)
    if (!started.ok) toast.error(started.error ?? 'Could not start Super Over')
  }

  const shareScore = async () => {
    const team1Idx = innings.findIndex((i) => i.battingTeamId === match.team1.id)
    const team2Idx = innings.findIndex((i) => i.battingTeamId === match.team2.id)
    const team1Summary = team1Idx >= 0 ? getInningsSummary(match, innings, team1Idx) : null
    const team2Summary = team2Idx >= 0 ? getInningsSummary(match, innings, team2Idx) : null

    const text = [
      match.title || 'Box Cricket Match',
      `${match.team1.name}: ${team1Summary ? `${team1Summary.runs}/${team1Summary.wickets}` : '-'}`,
      `${match.team2.name}: ${team2Summary ? `${team2Summary.runs}/${team2Summary.wickets}` : '-'}`,
      result.text,
      `Player of the Match: ${potm.name} - ${potm.stat} (${potm.points} pts)`,
    ].join('\n')

    if (navigator.share) {
      try {
        await navigator.share({ title: 'Overbook', text })
      } catch {
        /* cancelled */
      }
    } else {
      await navigator.clipboard.writeText(text)
    }
  }

  return (
    <PageTransition>
      <div className="summary-winner text-center mb-6">
        <div className="confetti" aria-hidden="true">
          {Array.from({ length: 12 }).map((_, i) => (
            <i
              key={i}
              style={{ left: `${7 + i * 8}%`, animationDelay: `${i * 0.1}s` }}
            />
          ))}
        </div>
        <Trophy
          className="w-9 h-9 mx-auto mb-3"
          style={{ color: 'var(--on-ink)', opacity: 0.8 }}
        />
        <p className="team-label mb-2">
          {result.winnerName ? result.winnerName : 'Final result'}
        </p>
        {match.superOverOf && <span className="text-[10px] font-bold tracking-wider text-gray-500">SUPER OVER</span>}
        <p className="result-title">{result.text.toUpperCase()}</p>
      </div>

      <Card className="potm-card mb-4">
        <p
          className="text-xs font-medium uppercase mb-2"
          style={{ color: 'var(--text-4)' }}
        >
          Player of the Match: {potm.name} - {potm.stat} ({potm.points} pts)
        </p>
        <p className="font-bold text-lg" style={{ color: 'var(--ink)' }}>
          {potm.name}
        </p>
        <p className="text-sm" style={{ color: 'var(--text-3)' }}>
          {potm.teamName}
        </p>
        {match.details && <p className="text-xs text-gray-500 mt-2">{[formatMatchDay(getMatchDay({ date: match.details.playedAt ?? new Date().toISOString() } as never)), match.details.venue, match.details.umpire ? `Umpire: ${match.details.umpire}` : '', match.details.scorer ? `Scorer: ${match.details.scorer}` : ''].filter(Boolean).join(' - ')}</p>}
      </Card>

      {innings.map((inn, i) => {
        const team = getTeamById(match, inn.battingTeamId)
        const summary = getInningsSummary(match, innings, i)
        const expanded = expandedInnings === i
        return (
          <Card key={i} className="mb-3 p-0 overflow-hidden">
            <button
              type="button"
              onClick={() => setExpandedInnings(expanded ? null : i)}
              className="w-full flex items-center justify-between p-4 text-left btn-press"
            >
              <div>
                <p className="font-semibold" style={{ color: 'var(--ink)' }}>
                  {team.name}
                </p>
                <p className="text-sm" style={{ color: 'var(--text-3)' }}>
                  {summary.runs} / {summary.wickets} — Innings {i + 1}
                </p>
              </div>
              {expanded ? (
                <ChevronUp size={18} style={{ color: 'var(--text-4)' }} />
              ) : (
                <ChevronDown size={18} style={{ color: 'var(--text-4)' }} />
              )}
            </button>
            {expanded && (
              <div style={{ borderTop: '1px solid var(--line)' }}>
                <ScorecardScreen embedded inningsIndex={i} />
              </div>
            )}
          </Card>
        )
      })}

      <div className="flex flex-col gap-3 mt-4 pb-4">
        <Button fullWidth onClick={resetToHome}>
          New Match
        </Button>
        <Button
          fullWidth
          variant="secondary"
          onClick={shareScore}
          className="flex items-center justify-center gap-2"
        >
          <Share2 size={16} /> Share Score
        </Button>
        {finishedEntry && <Button fullWidth variant="secondary" onClick={() => setShareOpen(true)}>Share</Button>}
        {finishedEntry && <Button fullWidth variant="secondary" onClick={() => setChartsOpen(true)}>Charts</Button>}
        {liveShareMatches && <Button fullWidth variant="secondary" onClick={() => setLiveShareOpen(true)}>Live link</Button>}
        {finishedHistoryId && <Button fullWidth variant="secondary" onClick={() => { setReopenError(''); setReopenOpen(true) }}>Reopen match</Button>}
        {finishedEntry && isTiedMatch(finishedEntry) && <Button fullWidth variant="secondary" onClick={beginSuperOver}>Start Super Over</Button>}
      </div>
      <BottomSheet open={reopenOpen} onClose={() => setReopenOpen(false)} title="Reopen match">
        <p className="text-sm mb-4" style={{ color: 'var(--text-5)' }}>Reopen this match? The last ball will be undone so you can fix it. It is removed from History until you finish it again.</p>
        {reopenError && <p className="text-sm text-red-600 mb-3">{reopenError}</p>}
        <div className="flex gap-2">
          <Button fullWidth onClick={confirmReopen}>Reopen</Button>
          <Button fullWidth variant="secondary" onClick={() => setReopenOpen(false)}>Cancel</Button>
        </div>
      </BottomSheet>
      {finishedEntry && <ShareSheet open={shareOpen} onClose={() => setShareOpen(false)} title="Share match" text={shareText} getImage={getShareImage} filename={shareFilename} />}
      {finishedEntry && <BottomSheet open={chartsOpen} onClose={() => setChartsOpen(false)} title="Match charts"><MatchCharts data={getChartEntryData(finishedEntry)} /></BottomSheet>}
      {liveShareMatches && <LiveShareSheet open={liveShareOpen} onClose={() => setLiveShareOpen(false)} />}
    </PageTransition>
  )
}
