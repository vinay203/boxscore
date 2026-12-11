import { useEffect, useState } from 'react'
import { ChevronRight, History, Users, BarChart3, Sun, Moon } from 'lucide-react'
import { Button } from './ui/Button'
import { BottomSheet } from './ui/BottomSheet'
import { Card } from './ui/Card'
import { PageTransition } from './ui/PageTransition'
import { useMatchStore } from '../store/matchStore'
import { getBackupReminder } from '../settings/backupReminder'
import { downloadHistoryBackup } from '../settings/backupDownload'
import { SettingsSheet } from './SettingsSheet'
import toast from 'react-hot-toast'

export function HomeScreen() {
  const {
    startNewMatch,
    matchHistory,
    playerPool,
    showResumePrompt,
    resumeMatch,
    dismissResumePrompt,
    setScreen,
    setSelectedHistoryMatchId,
    discardCurrentMatch,
    hasResumableMatch,
    settings,
    updateSettings,
    exportHistoryBackup,
    markBackupDone,
    snoozeBackupReminder,
  } = useMatchStore()
  const [inProgressSheetOpen, setInProgressSheetOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [prefersDark, setPrefersDark] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  const lastMatch = matchHistory[0]
  const backupReminder = getBackupReminder(matchHistory, settings)
  const activeTheme = settings.theme === 'system' ? (prefersDark ? 'dark' : 'light') : settings.theme

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (event: MediaQueryListEvent) => setPrefersDark(event.matches)
    if (media.addEventListener) {
      media.addEventListener('change', onChange)
      return () => media.removeEventListener('change', onChange)
    }
    media.addListener(onChange)
    return () => media.removeListener(onChange)
  }, [])

  const exportBackup = () => {
    if (!downloadHistoryBackup(exportHistoryBackup())) {
      toast.error('Could not export backup')
      return
    }
    markBackupDone()
    toast.success('Backup exported')
  }

  const handleOpenLastMatch = () => {
    if (!lastMatch) return
    setSelectedHistoryMatchId(lastMatch.id)
    setScreen('history')
  }

  const handleNewMatchClick = () => {
    if (hasResumableMatch()) {
      setInProgressSheetOpen(true)
    } else {
      startNewMatch()
    }
  }

  const handleResume = () => {
    setInProgressSheetOpen(false)
    resumeMatch()
  }

  const handleDiscardAndStartNew = () => {
    setInProgressSheetOpen(false)
    discardCurrentMatch()
    startNewMatch()
  }

  return (
    <>
      <PageTransition className="home-screen justify-between">
        <button
          type="button"
          className="theme-toggle"
          aria-label={`Switch to ${activeTheme === 'dark' ? 'light' : 'dark'} mode`}
          onClick={() => updateSettings({ theme: activeTheme === 'dark' ? 'light' : 'dark' })}
        >
          {activeTheme === 'dark' ? <Moon size={17} /> : <Sun size={17} />}
        </button>
        <div className="flex-1 flex flex-col items-center justify-center text-center gap-3">
          <div className="brand-mark" aria-hidden="true">
            <svg width="52" height="52" viewBox="0 0 56 56" fill="none">
              <path d="M18 19h20M20 20v24M28 20v24M36 20v24M16 47h24" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
              <circle cx="42" cy="14" r="3" fill="currentColor" />
            </svg>
          </div>
          <h1 className="home-title mt-4">Overbook</h1>
          <p style={{ color: 'var(--text-subtle)', fontSize: '15px' }}>Score smarter, play harder</p>
        </div>

        <div className="home-actions flex flex-col gap-3 pb-2">
          {showResumePrompt && (
            <Card className="mb-2">
              <p className="text-sm font-medium mb-3" style={{ color: 'var(--ink)' }}>You have a match in progress</p>
              <div className="flex gap-2">
                <Button fullWidth onClick={resumeMatch}>Resume</Button>
                <Button fullWidth variant="secondary" onClick={dismissResumePrompt}>Dismiss</Button>
              </div>
            </Card>
          )}
          {backupReminder.show && <Card className="mb-1 border-gray-200 bg-gray-50 p-3">
            <p className="text-xs text-gray-600">{backupReminder.message}</p>
            <div className="mt-2 flex gap-3">
              <button type="button" onClick={exportBackup} className="text-xs font-medium text-gray-700 underline underline-offset-2 btn-press">Export</button>
              <button type="button" onClick={() => snoozeBackupReminder()} className="text-xs font-medium text-gray-400 btn-press">Later</button>
            </div>
          </Card>}
          <Button fullWidth onClick={handleNewMatchClick}>New Match</Button>
          <Button fullWidth variant="secondary" onClick={() => { setSelectedHistoryMatchId(null); setScreen('history') }} className="flex items-center justify-center gap-2">
            <History size={16} /> Match History
          </Button>
          <Button fullWidth variant="secondary" onClick={() => setScreen('players')} className="flex items-center justify-center gap-2">
            <Users size={16} /> Players ({playerPool.length})
          </Button>
          <Button fullWidth variant="secondary" onClick={() => setScreen('stats')} className="flex items-center justify-center gap-2">
            <BarChart3 size={16} /> Stats
          </Button>
          {lastMatch && (
            <button
              type="button"
              onClick={handleOpenLastMatch}
              className="w-full text-left p-0 border-0 bg-transparent block btn-press group mt-1"
            >
              <Card className="mt-2 text-left hover:border-gray-300 transition-all">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="section-label mb-1">Last Match</p>
                    <p className="font-semibold text-sm" style={{ color: 'var(--ink)' }}>{lastMatch.resultText}</p>
                    <p className="text-xs mt-1" style={{ color: 'var(--text-subtle)' }}>{lastMatch.team1Name} {lastMatch.team1Score} vs {lastMatch.team2Name} {lastMatch.team2Score}</p>
                  </div>
                  <div className="text-gray-300 group-hover:text-gray-700 transition-colors">
                    <ChevronRight size={18} />
                  </div>
                </div>
              </Card>
            </button>
          )}
          <p className="version">Overbook v1.0</p>
          <button type="button" onClick={() => setSettingsOpen(true)} className="text-xs text-gray-400 hover:text-gray-700 btn-press">Settings</button>
        </div>
      </PageTransition>

      <BottomSheet
        open={inProgressSheetOpen}
        onClose={() => setInProgressSheetOpen(false)}
        title="A match is in progress"
      >
        <div className="flex flex-col gap-2 pt-2">
          <Button fullWidth onClick={handleResume}>
            Resume
          </Button>
          <Button fullWidth variant="secondary" onClick={handleDiscardAndStartNew}>
            Discard and start new
          </Button>
        </div>
      </BottomSheet>
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  )
}
