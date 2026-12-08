import { useEffect, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { Toaster } from 'react-hot-toast'
import { HomeScreen } from './components/HomeScreen'
import { MatchSetupScreen } from './components/MatchSetupScreen'
import { LiveScorerScreen } from './components/LiveScorerScreen'
import { MatchSummaryScreen } from './components/MatchSummaryScreen'
import { MatchHistoryScreen } from './components/MatchHistoryScreen'
import { PlayersScreen } from './components/PlayersScreen'
import { StatsScreen } from './components/StatsScreen'
import { useMatchStore } from './store/matchStore'
import { startLivePublisher } from './live/publisher'
import { getLiveIdFromLocation } from './live/viewer'
import { LiveViewScreen } from './components/LiveViewScreen'

function App() {
  const { screen, initApp } = useMatchStore()
  const [hash, setHash] = useState(() => typeof window === 'undefined' ? '' : window.location.hash)
  const liveId = getLiveIdFromLocation(hash)

  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  useEffect(() => {
    if (liveId) return
    initApp()
    return startLivePublisher()
  }, [initApp, liveId])

  if (liveId) return <LiveViewScreen id={liveId} />

  return (
    <div className="app-shell">
      <AnimatePresence mode="wait">
        {screen === 'home' && <HomeScreen key="home" />}
        {screen === 'history' && <MatchHistoryScreen key="history" />}
        {screen === 'players' && <PlayersScreen key="players" />}
        {screen === 'stats' && <StatsScreen key="stats" />}
        {screen === 'setup' && <MatchSetupScreen key="setup" />}
        {screen === 'live' && <LiveScorerScreen key="live" />}
        {screen === 'summary' && <MatchSummaryScreen key="summary" />}
      </AnimatePresence>
      <Toaster
        position="top-center"
        toastOptions={{
          style: {
            borderRadius: '12px',
            fontFamily: 'Inter, sans-serif',
            fontSize: '14px',
          },
        }}
      />
    </div>
  )
}

export default App
