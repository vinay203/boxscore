import { getInningsSummary, getPlayerOfTheMatch } from '../engine'
import { formatMatchDay, getMatchDay, getMatchInnings } from '../stats'
import type { CompletedMatchSummary, PoolPlayer } from '../types'

export type ShareItem =
  | { type: 'rect'; x: number; y: number; w: number; h: number; fill: string }
  | { type: 'text'; x: number; y: number; text: string; size: number; weight: 'normal' | 'bold'; color: string; align: 'left' | 'center' | 'right' }

function trimName(name: string, size: number, maxWidth = 480): string {
  const limit = Math.max(1, Math.floor(maxWidth / (size * 0.55)))
  return name.length > limit ? `${name.slice(0, Math.max(1, limit - 3))}...` : name
}

export function buildShareCardLayout(entry: CompletedMatchSummary, pool: PoolPlayer[]): { width: number; height: number; items: ShareItem[] } {
  void pool
  const items: ShareItem[] = []
  const width = 1080
  const addText = (x: number, y: number, text: string, size: number, weight: 'normal' | 'bold' = 'normal', color = '#111111', align: 'left' | 'center' | 'right' = 'left') => items.push({ type: 'text', x, y, text, size, weight, color, align })
  const rect = (x: number, y: number, w: number, h: number, fill: string) => items.push({ type: 'rect', x, y, w, h, fill })
  try {
    const match = entry?.match
    const innings = getMatchInnings(entry)
    let y = 0
    rect(0, 0, width, 150, '#111111')
    addText(60, 66, trimName(`🏏 ${entry.title || `${entry.team1Name} vs ${entry.team2Name}`}${entry.isSuperOver ? ' (Super Over)' : ''}`, 40, 960), 40, 'bold', '#ffffff')
    const date = formatMatchDay(getMatchDay(entry))
    if (date || match?.details?.venue) addText(60, 112, trimName([date, match?.details?.venue].filter(Boolean).join(' - '), 22, 950), 22, 'normal', '#dddddd')
    y = 190
    if (match && innings) {
      innings.forEach((inn, i) => {
        const team = inn.battingTeamId === match.team1.id ? match.team1 : match.team2
        const summary = getInningsSummary(match, innings, i)
        addText(60, y, trimName(team.name, 30), 30, 'bold')
        addText(1020, y, `${summary.runs}/${summary.wickets} (${summary.oversDisplay})`, 30, 'bold', '#111111', 'right')
        y += 58
      })
    }
    addText(width / 2, y + 8, trimName(entry?.resultText ?? '', 28, 960), 28, 'bold', '#111111', 'center')
    y += 48
    const potm = entry?.potm ?? (match && innings ? getPlayerOfTheMatch(match, innings) : null)
    if (potm) {
      rect(60, y, 960, 76, '#111111'); rect(62, y + 2, 956, 72, '#ffffff')
      addText(80, y + 30, `Player of the Match: ${potm.name}`, 20, 'bold')
      addText(1000, y + 30, potm.stat, 18, 'normal', '#444444', 'right')
      y += 96
    }
    if (match && innings) {
      innings.forEach((inn, i) => {
        const team = inn.battingTeamId === match.team1.id ? match.team1 : match.team2
        const rows = getInningsSummary(match, innings, i).batting.filter((r) => r.status !== 'didNotBat').sort((a, b) => b.runs - a.runs || a.ballsFaced - b.ballsFaced).slice(0, 3)
        if (!rows.length) return
        addText(60, y, `${team.name} batting`, 22, 'bold'); y += 34
        for (const row of rows) {
          const player = team.players.find((p) => p.id === row.id)
          const name = `${player?.name ?? row.name}${row.id === match.joker?.playerId ? ' (J)' : ''}`
          addText(80, y, trimName(`${name}${row.status === 'batting' || row.status === 'retiredHurt' ? ' *' : ''}`, 18), 18)
          addText(1000, y, `${row.runs} (${row.ballsFaced})`, 18, 'normal', '#111111', 'right'); y += 30
        }
        y += 14
      })
      innings.forEach((inn, i) => {
        const team = inn.bowlingTeamId === match.team1.id ? match.team1 : match.team2
        const rows = getInningsSummary(match, innings, i).bowling.sort((a, b) => b.wickets - a.wickets || a.runs - b.runs).slice(0, 2)
        if (!rows.length) return
        addText(60, y, `${team.name} bowling`, 22, 'bold'); y += 34
        for (const row of rows) {
          const player = team.players.find((p) => p.id === row.id)
          addText(80, y, trimName(`${player?.name ?? row.name}${row.id === match.joker?.playerId ? ' (J)' : ''}`, 18), 18)
          addText(1000, y, `${row.wickets}/${row.runs} (${row.oversDisplay})`, 18, 'normal', '#111111', 'right'); y += 30
        }
        y += 14
      })
    }
    const contentHeight = y + 60
    rect(60, contentHeight - 48, 960, 1, '#dddddd')
    addText(width / 2, contentHeight - 18, 'Scored with BoxScore', 14, 'normal', '#888888', 'center')
    items.unshift({ type: 'rect', x: 0, y: 0, w: width, h: contentHeight, fill: '#ffffff' })
    return { width, height: contentHeight, items }
  } catch {
    const height = 260
    rect(0, 0, width, height, '#ffffff'); rect(0, 0, width, 120, '#111111')
    addText(50, 70, trimName(`🏏 ${entry?.title || `${entry?.team1Name ?? ''} vs ${entry?.team2Name ?? ''}`}`, 30), 30, 'bold', '#ffffff')
    addText(width / 2, 200, 'Scored with BoxScore', 14, 'normal', '#888888', 'center')
    return { width, height, items }
  }
}

export function renderShareCard(canvas: HTMLCanvasElement | OffscreenCanvas, layout: { width: number; height: number; items: ShareItem[] }): void {
  canvas.width = layout.width; canvas.height = layout.height
  const context = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!context) return
  context.clearRect(0, 0, layout.width, layout.height)
  for (const item of layout.items) {
    if (item.type === 'rect') { context.fillStyle = item.fill; context.fillRect(item.x, item.y, item.w, item.h); continue }
    context.fillStyle = item.color; context.font = `${item.weight} ${item.size}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`; context.textAlign = item.align; context.textBaseline = 'middle'; context.fillText(item.text, item.x, item.y)
  }
}

export function shareCardToBlob(layout: { width: number; height: number; items: ShareItem[] }): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      const canvas = document.createElement('canvas')
      renderShareCard(canvas, layout)
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not create image')), 'image/png')
    } catch (error) { reject(error) }
  })
}
