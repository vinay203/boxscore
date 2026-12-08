import { lazy, Suspense, useEffect } from 'react'
import { AnimatePresence } from 'framer-motion'
import { Toaster } from 'react-hot-toast'
import { HomeScreen } from './components/HomeScreen'
import { MatchSetupScreen } from './components/MatchSetupScreen'
import { LiveScorerScreen } from './components/LiveScorerScreen'
import { MatchSummaryScreen } from './components/MatchSummaryScreen'
import { useMatchStore } from './store/matchStore'
import { startLivePublisher } from './live/publisher'

const MatchHistoryScreen = lazy(() => import('./components/MatchHistoryScreen').then((module) => ({ default: module.MatchHistoryScreen })))
const PlayersScreen = lazy(() => import('./components/PlayersScreen').then((module) => ({ default: module.PlayersScreen })))
const StatsScreen = lazy(() => import('./components/StatsScreen').then((module) => ({ default: module.StatsScreen })))

function LoadingScreen() {
  return <div className="min-h-48 flex items-center justify-center text-xs text-gray-400">Loading...</div>
}

export default function ScorerApp() {
  const { screen, initApp } = useMatchStore()

  useEffect(() => {
    initApp()
    return startLivePublisher()
  }, [initApp])

  return (
    <div className="app-shell">
      <AnimatePresence mode="wait">
        <Suspense key={screen} fallback={<LoadingScreen />}>
          {screen === 'home' && <HomeScreen key="home" />}
          {screen === 'history' && <MatchHistoryScreen key="history" />}
          {screen === 'players' && <PlayersScreen key="players" />}
          {screen === 'stats' && <StatsScreen key="stats" />}
          {screen === 'setup' && <MatchSetupScreen key="setup" />}
          {screen === 'live' && <LiveScorerScreen key="live" />}
          {screen === 'summary' && <MatchSummaryScreen key="summary" />}
        </Suspense>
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
