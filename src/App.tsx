import { lazy, Suspense, useEffect, useState } from 'react'
import { getLiveIdFromLocation } from './live/viewer'

const ScorerApp = lazy(() => import('./ScorerApp'))
const LiveViewScreen = lazy(() => import('./components/LiveViewScreen').then((module) => ({ default: module.LiveViewScreen })))

function LoadingScreen() {
  return <div className="min-h-dvh flex items-center justify-center text-xs text-gray-400">Loading...</div>
}

function App() {
  const [hash, setHash] = useState(() => typeof window === 'undefined' ? '' : window.location.hash)
  const liveId = getLiveIdFromLocation(hash)

  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  return <Suspense fallback={<LoadingScreen />}>
    {liveId ? <LiveViewScreen id={liveId} /> : <ScorerApp />}
  </Suspense>
}

export default App
