import { useState } from 'react'
import type { ChartData } from '../../engine'
import { Card } from '../ui/Card'
import { ManhattanChart } from './ManhattanChart'
import { WormChart } from './WormChart'

export function MatchCharts({ data }: { data: ChartData | null }) {
  const [selectedInnings, setSelectedInnings] = useState(0)
  if (!data || data.innings.length === 0) return <Card className="p-4 text-center"><p className="text-sm" style={{ color: 'var(--text-3)' }}>No chart data for this match.</p></Card>
  const selected = data.innings[Math.min(selectedInnings, data.innings.length - 1)]!
  return <div className="space-y-3">
    <Card className="p-3">
      <h4 className="text-sm font-semibold mb-2" style={{ color: 'var(--ink)' }}>Runs per over</h4>
      {data.innings.length > 1 && <div className="flex flex-wrap gap-2 mb-2">{data.innings.map((innings, index) => <button key={`${innings.teamName}-${index}`} type="button" className={`toss-btn ${selectedInnings === index ? 'selected' : ''}`} aria-pressed={selectedInnings === index} onClick={() => setSelectedInnings(index)}>Innings {index + 1} - {innings.teamName}</button>)}</div>}
      {selected.overs.length === 0 ? <p className="text-xs py-4 text-center" style={{ color: 'var(--text-3)' }}>No balls yet.</p> : <ManhattanChart overs={selected.overs} totalOvers={data.totalOvers} />}
    </Card>
    <Card className="p-3">
      <h4 className="text-sm font-semibold mb-2" style={{ color: 'var(--ink)' }}>Worm</h4>
      <WormChart innings={data.innings} totalOvers={data.totalOvers} target={data.target} />
    </Card>
  </div>
}
