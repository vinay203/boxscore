import { useEffect, useState } from 'react'
import { fetchLive } from '../live/client'
import { createPoller, describeUpdated, getViewerModel } from '../live/viewer'
import type { LiveSnapshot } from '../live/snapshot'
import { Card } from './ui/Card'
import { PageTransition } from './ui/PageTransition'

interface Props { id: string }

function dotClass(label: string): string {
  if (label.startsWith('Wd')) return 'wide'
  if (label.startsWith('Nb')) return 'noball'
  if (label.endsWith('W')) return 'wicket'
  if (label === '·') return 'dot'
  if (label === '4') return 'four'
  if (label === '6') return 'six'
  return 'runs'
}

function OpenOverbook() {
  return <a href="/" onClick={(event) => { event.preventDefault(); window.location.hash = '' }} className="text-xs font-medium text-gray-500 underline underline-offset-2">Open Overbook</a>
}

export function LiveViewScreen({ id }: Props) {
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null)
  const [updatedAt, setUpdatedAt] = useState('')
  const [failed, setFailed] = useState(false)
  const [notFound, setNotFound] = useState(false)
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const poller = createPoller({
      intervalMs: 4000,
      isVisible: () => document.visibilityState === 'visible',
      onVisibilityChange: (listener) => {
        document.addEventListener('visibilitychange', listener)
        return () => document.removeEventListener('visibilitychange', listener)
      },
      fetchOnce: async () => {
        const result = await fetchLive(globalThis.fetch.bind(globalThis), id)
        if (result.ok) {
          setSnapshot(result.snapshot)
          setUpdatedAt(result.updatedAt)
          setFailed(false)
          setNotFound(false)
          return { ok: true }
        }
        setFailed(true)
        if (result.notFound) setNotFound(true)
        return { ok: false, ...(result.notFound ? { notFound: true } : {}) }
      },
    })
    poller.start()
    return () => poller.stop()
  }, [id])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  if (notFound) return <div className="app-shell"><PageTransition className="justify-center gap-4"><Card><p className="text-sm text-gray-700">This live link was not found or has expired.</p><OpenOverbook /></Card></PageTransition></div>
  if (!snapshot) return <div className="app-shell"><PageTransition className="justify-center gap-4"><Card><p className="text-sm text-gray-600">Loading live score...</p>{failed && <p className="mt-2 text-xs font-medium text-gray-600">Connection lost - retrying...</p>}<div className="mt-3"><OpenOverbook /></div></Card></PageTransition></div>

  const model = getViewerModel(snapshot)
  const live = model.statusLabel === 'LIVE'
  return <div className="app-shell"><PageTransition className="gap-4">
    <header className="mb-1">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold text-heading">{model.title}</h1>
          {model.subtitle && <p className="mt-1 text-xs text-gray-500">{model.subtitle}</p>}
        </div>
        <span className={`shrink-0 rounded-full border px-3 py-1 text-[10px] font-bold tracking-wider ${live ? 'border-black bg-black text-white' : 'border-gray-300 bg-white text-gray-500'}`}>{model.statusLabel}</span>
      </div>
    </header>

    <section className="score-header mb-0">
      <p className="score-line">{model.battingLine}</p>
      <p className="score-overs">{model.oversLine}</p>
      {model.rateLine && <p className="mt-2 text-xs text-gray-400">{model.rateLine}</p>}
    </section>
    {model.firstInningsLine && <p className="px-1 text-sm font-medium text-gray-600">{model.firstInningsLine}</p>}
    {failed && <p className="px-1 text-xs font-medium text-gray-600">Connection lost - retrying...</p>}

    <Card>
      <p className="section-label">Batters</p>
      {model.batters.length ? model.batters.map((batter, index) => <p key={`${index}-${batter}`} className="py-1 text-sm font-medium text-gray-800">{batter}</p>) : <p className="text-sm text-gray-400">No batter data</p>}
      {model.bowlerLine && <p className="mt-3 border-t border-gray-100 pt-3 text-sm text-gray-600">{model.bowlerLine}</p>}
    </Card>

    <Card>
      <p className="section-label">This over</p>
      <div className="over-strip">
        {model.thisOver.map((ball, index) => <span key={`${index}-${ball}`} className={`ball-dot ${dotClass(ball)}${ball.length > 2 ? ' ball-dot--long' : ''}`}>{ball}</span>)}
        {model.freeHit && <span className="target-pill mt-0 self-center" style={{ background: 'var(--ink)', borderColor: 'var(--ink)', color: 'var(--on-ink)' }}>FREE HIT</span>}
      </div>
    </Card>

    {model.statusLabel === 'FINAL' && model.result && <p className="px-1 text-sm font-bold text-gray-900">{model.result}</p>}
    <Card>
      <p className="section-label">Recent balls</p>
      {model.recent.length ? <div className="space-y-2">{model.recent.map((line, index) => <p key={`${index}-${line}`} className="text-sm text-gray-600">{line}</p>)}</div> : <p className="text-sm text-gray-400">No recent balls</p>}
    </Card>
    <footer className="flex items-center justify-between px-1 pb-2 text-xs text-gray-400">
      <span>Updated {describeUpdated(updatedAt, now)}</span>
      <OpenOverbook />
    </footer>
  </PageTransition></div>
}
