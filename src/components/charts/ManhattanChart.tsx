import type { OverPoint } from '../../engine'
import { buildTicks, niceMax } from '../../engine'

const WIDTH = 360
const HEIGHT = 218
const LEFT = 38
const RIGHT = 350
const TOP = 14
const BOTTOM = 178

export function ManhattanChart({ overs, totalOvers }: { overs: OverPoint[]; totalOvers: number }) {
  const maxRuns = niceMax(Math.max(0, ...overs.map((over) => over.runs)))
  const maxWickets = Math.max(0, ...overs.map((over) => over.wickets))
  const plotTop = TOP + maxWickets * 9 + 10
  const scale = (value: number) => BOTTOM - value / maxRuns * (BOTTOM - plotTop)
  const count = Math.max(0, totalOvers, overs.length)
  const slot = (RIGHT - LEFT) / Math.max(1, count)
  const barWidth = Math.max(1, Math.min(18, slot * 0.58))
  const overByNumber = new Map(overs.map((over) => [over.over, over]))
  const ariaSummary = Array.from({ length: count }, (_, index) => {
    const over = overByNumber.get(index + 1)
    return `over ${index + 1}, ${over?.runs ?? 0} runs${over?.wickets ? `, ${over.wickets} ${over.wickets === 1 ? 'wicket' : 'wickets'}` : ''}`
  }).join('; ')

  return <svg className="match-chart-svg" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`Runs per over: ${ariaSummary}`}>
    <title>Runs per over</title>
    {buildTicks(maxRuns).map((value) => <g key={value}>
      <line x1={LEFT} x2={RIGHT} y1={scale(value)} y2={scale(value)} className="chart-grid" />
      <text x={LEFT - 7} y={scale(value) + 3} textAnchor="end" className="chart-label">{Math.round(value)}</text>
    </g>)}
    {Array.from({ length: count }, (_, index) => {
      const overNo = index + 1
      const over = overByNumber.get(overNo)
      const x = LEFT + slot * index + slot / 2
      const y = scale(over?.runs ?? 0)
      return <g key={overNo}>
        {over && over.runs > 0
          ? <rect x={x - barWidth / 2} y={y} width={barWidth} height={Math.max(1, BOTTOM - y)} rx="2" className="chart-bar" />
          : <line x1={x - barWidth / 2} x2={x + barWidth / 2} y1={BOTTOM} y2={BOTTOM} className="chart-empty-over" />}
        {over && over.runs > 0 && <text x={x} y={y - 7 - over.wickets * 7} textAnchor="middle" className="chart-value">{over.runs}</text>}
        {over && Array.from({ length: over.wickets }, (_, wicketIndex) => <circle key={wicketIndex} cx={x} cy={y - 2 - wicketIndex * 7} r="3.5" className="chart-wicket" />)}
        <text x={x} y={BOTTOM + 17} textAnchor="middle" className="chart-label">{overNo}</text>
      </g>
    })}
    <text x={(LEFT + RIGHT) / 2} y={HEIGHT - 5} textAnchor="middle" className="chart-axis-title">Over</text>
  </svg>
}
