import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ShareEnvironment } from '../shareActions'
import { buildDayShareText, buildMatchShareText } from '../shareText'
import { buildShareCardLayout } from '../shareCard'
import { copyTextAction, shareImageAction, shareTextAction } from '../shareActions'
import { useMatchStore } from '../../store/matchStore'

const storage: Record<string, string> = {}
globalThis.localStorage = {
  getItem: (key: string) => storage[key] ?? null,
  setItem: (key: string, value: string) => { storage[key] = value },
  removeItem: (key: string) => { delete storage[key] },
  clear: () => { for (const key of Object.keys(storage)) delete storage[key] },
  length: 0,
  key: () => null,
} as unknown as Storage

function createEnv(overrides: Partial<ShareEnvironment> = {}): ShareEnvironment {
  return {
    open: vi.fn(), createTextarea: () => ({ value: '', style: {}, select: vi.fn() } as unknown as HTMLTextAreaElement),
    appendTextarea: vi.fn(), removeTextarea: vi.fn(), execCommand: vi.fn(() => true),
    createObjectURL: vi.fn(() => 'blob:test'), revokeObjectURL: vi.fn(), createAnchor: () => ({ click: vi.fn(), href: '', download: '' } as unknown as HTMLAnchorElement),
    ...overrides,
  }
}

function finishMatch() {
  useMatchStore.getState().updateSetupDraft({ title: 'Cup Final', overs: 2, wicketLimit: 2, playersPerTeam: 3, team1Name: 'Lions', team1Players: ['Lee', 'Kim', 'Ray'], team2Name: 'Tigers', team2Players: ['Arun', 'Vic', 'Dee'], tossWinnerTeam: 1, tossChoice: 'bat', playedAt: new Date(2026, 11, 5, 12).toISOString(), venue: 'Oval' })
  useMatchStore.getState().startMatch()
  let match = useMatchStore.getState().match!
  useMatchStore.getState().selectOpeningBatsmen(match.team1.players[0]!.id, match.team1.players[1]!.id)
  useMatchStore.getState().selectBowler(match.team2.players[0]!.id)
  useMatchStore.getState().recordRun(1)
  useMatchStore.getState().endInningsEarly()
  useMatchStore.getState().startSecondInnings()
  match = useMatchStore.getState().match!
  useMatchStore.getState().selectOpeningBatsmen(match.team2.players[0]!.id, match.team2.players[1]!.id)
  useMatchStore.getState().selectBowler(match.team1.players[0]!.id)
  useMatchStore.getState().recordRun(2)
  return useMatchStore.getState().matchHistory[0]!
}

describe('share helpers and actions', () => {
  beforeEach(() => { for (const key of Object.keys(storage)) delete storage[key]; useMatchStore.setState(useMatchStore.getInitialState()) })

  it('builds match and day share text from a finished store match', () => {
    const entry = finishMatch()
    const text = buildMatchShareText(entry, [])
    expect(text.split('\n')).toEqual(expect.arrayContaining([
      '🏏 Cup Final', 'Sat 5 Dec 2026 - Oval', 'Lions 1/0 (0.1 ov)', 'Tigers 2/0 (0.1 ov)',
      'Player of the Match: Arun - 2 runs', 'Scored with BoxScore',
    ]))
    expect(text.split('\n').find((line) => line.startsWith('Lions batting:'))).toBe('Lions batting: Lee 1* (1), Kim 0* (0)')
    expect(buildDayShareText([entry], [], '2026-12-05')).toContain('1. Lions 1/0 v Tigers 2/0 - Tigers won by 2 wickets')
    expect(buildDayShareText([entry], [], 'unknown')).toBe('')
    const card = buildShareCardLayout(entry, [])
    expect(card).toMatchObject({ width: 1080 })
    expect(card.items.find((item) => item.type === 'text')?.text).toBe('Cup Final')
    expect(buildShareCardLayout({ id: 'bad', date: 'bad', winnerName: '', resultText: '', team1Name: '', team1Score: '', team2Name: '', team2Score: '' }, [])).toMatchObject({ width: 1080 })
  })

  it('uses share, cancel, WhatsApp, clipboard fallback, and image download paths', async () => {
    const share = vi.fn(async () => undefined)
    expect(await shareTextAction('hello', createEnv({ share }))).toEqual({ ok: true, method: 'share' })
    expect(await shareTextAction('hello world', createEnv())).toEqual({ ok: true, method: 'whatsapp' })
    const env = createEnv({ open: vi.fn() }); await shareTextAction('a b', env)
    expect(env.open).toHaveBeenCalledWith('https://wa.me/?text=a%20b', '_blank')
    expect(await shareTextAction('x', createEnv({ share: vi.fn(async () => { throw Object.assign(new Error(), { name: 'AbortError' }) }) }))).toEqual({ ok: false, method: 'cancelled' })
    expect(await copyTextAction('copy', createEnv({ clipboardWriteText: vi.fn(async () => undefined) }))).toEqual({ ok: true })
    const fallback = createEnv(); expect(await copyTextAction('copy', fallback)).toEqual({ ok: true }); expect(fallback.execCommand).toHaveBeenCalledWith('copy')
    const download = createEnv({ File, createObjectURL: vi.fn(() => 'blob:1') })
    expect(await shareImageAction(new Blob(['x']), 'score.png', download)).toEqual({ ok: true, method: 'download' })
  })
})
