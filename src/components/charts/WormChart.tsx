import type { WormPoint } from '../../engine'
import { buildTicks, niceMax, scaleLinear } from '../../engine'

const WIDTH = 360
const HEIGHT = 224
const LEFT = 39
const RIGHT = 350
const TOP = 14
const BOTTOM = 178

interface WormInnings { teamName: string; worm: WormPoint[] }

export function WormChart({ innings, totalOvers, target }: { innings: WormInnings[]; totalOvers: number; target: number | null }) {
  const maxOvers = Math.max(1, totalOvers)
  const highest = Math.max(target ?? 0, ...innings.flatMap((item) => item.worm.map((point) => point.y)))
  const maxRuns = niceMax(highest)
  const x = scaleLinear(0, maxOvers, LEFT, RIGHT)
  const y = scaleLinear(0, maxRuns, BOTTOM, TOP)
  const tickStep = maxOvers > 10 ? 2 : 1
  const xTicks = Array.from({ length: Math.floor(maxOvers / tickStep) + 1 }, (_, index) => index * tickStep)
  if (!xTicks.includes(maxOvers)) xTicks.push(maxOvers)
  const ariaSummary = innings.map((item) => `${item.teamName} ${item.worm.at(-1)?.y ?? 0} runs`).join(', ')

  return <div>
    <svg className="match-chart-svg" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`Worm chart: ${ariaSummary}`}>
      <title>Match worm chart</title>
      {buildTicks(maxRuns).map((value) => <g key={value}>
        <line x1={LEFT} x2={RIGHT} y1={y(value)} y2={y(value)} className="chart-grid" />
        <text x={LEFT - 7} y={y(value) + 3} textAnchor="end" className="chart-label">{Math.round(value)}</text>
      </g>)}
      {xTicks.map((value) => <g key={value}>
        <line x1={x(value)} x2={x(value)} y1={BOTTOM} y2={BOTTOM + 3} className="chart-axis" />
        <text x={x(value)} y={BOTTOM + 16} textAnchor="middle" className="chart-label">{value}</text>
      </g>)}
      {target !== null && <g>
        <line x1={LEFT} x2={RIGHT} y1={y(target)} y2={y(target)} className="chart-target" />
        <text x={RIGHT - 2} y={y(target) - 4} textAnchor="end" className="chart-label">Target {target}</text>
      </g>}
      {innings.map((item, index) => {
        const points = item.worm
        const path = points.map((point, pointIndex) => `${pointIndex === 0 ? 'M' : 'L'} ${x(point.x)} ${y(point.y)}`).join(' ')
        return <g key={`${item.teamName}-${index}`}>
          <path d={path} className={index === 0 ? 'worm-line worm-line--first' : 'worm-line worm-line--second'} />
          {points.filter((point) => point.wicket).map((point, pointIndex) => <circle key={pointIndex} cx={x(point.x)} cy={y(point.y)} r="3" className={index === 0 ? 'worm-wicket worm-wicket--first' : 'worm-wicket worm-wicket--second'} />)}
        </g>
      })}
      <text x={(LEFT + RIGHT) / 2} y={HEIGHT - 2} textAnchor="middle" className="chart-axis-title">Overs</text>
    </svg>
    <div className="chart-legend">
      {innings.map((item, index) => <span key={`${item.teamName}-${index}`} className="chart-legend-item">
        <i className={index === 0 ? 'chart-legend-line chart-legend-line--first' : 'chart-legend-line chart-legend-line--second'} />
        {index === 0 ? 'solid line' : 'dashed line'} - {item.teamName}
      </span>)}
    </div>
  </div>
}
