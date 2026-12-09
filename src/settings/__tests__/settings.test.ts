import { beforeEach, describe, expect, it } from 'vitest'
import { useMatchStore } from '../../store/matchStore'
import type { CompletedMatchSummary } from '../../types'
import { getBackupReminder } from '../backupReminder'
import { DEFAULT_APP_SETTINGS, loadSettings, saveSettings, SETTINGS_KEY } from '../settings'

const storage: Record<string, string> = {}
globalThis.localStorage = {
  getItem: (key: string) => storage[key] ?? null,
  setItem: (key: string, value: string) => { storage[key] = value },
  removeItem: (key: string) => { delete storage[key] },
  clear: () => { for (const key of Object.keys(storage)) delete storage[key] },
  length: 0,
  key: () => null,
} as unknown as Storage

function historyEntry(id: string, date: string): CompletedMatchSummary {
  return { id, date, winnerName: '', resultText: '', team1Name: 'A', team1Score: '0/0', team2Name: 'B', team2Score: '0/0' }
}

describe('settings storage and backup reminders', () => {
  beforeEach(() => {
    for (const key of Object.keys(storage)) delete storage[key]
    useMatchStore.setState(useMatchStore.getInitialState())
  })

  it('loads defaults, accepts plain objects and envelopes, merges missing keys, and ignores invalid values', () => {
    expect(DEFAULT_APP_SETTINGS.theme).toBe('light')
    expect(loadSettings()).toEqual(DEFAULT_APP_SETTINGS)
    storage[SETTINGS_KEY] = JSON.stringify({ keepAwake: false })
    expect(loadSettings()).toEqual({ ...DEFAULT_APP_SETTINGS, keepAwake: false })
    storage[SETTINGS_KEY] = JSON.stringify({ schemaVersion: 1, settings: { haptics: false, backupReminderDays: 7, theme: 'system', keepAwake: 'no', lastBackupAt: 'bad' } })
    const migrated = loadSettings()
    expect(migrated).toEqual({ ...DEFAULT_APP_SETTINGS, haptics: false, backupReminderDays: 7, theme: 'light' })
    expect(saveSettings(migrated)).toBe(true)
    expect(JSON.parse(storage[SETTINGS_KEY]!)).toEqual({ schemaVersion: 2, settings: migrated })
    storage[SETTINGS_KEY] = JSON.stringify({ schemaVersion: 2, settings: { theme: 'dark' } })
    expect(loadSettings().theme).toBe('dark')
    for (const theme of ['system', 'light', 'dark'] as const) {
      storage[SETTINGS_KEY] = JSON.stringify({ schemaVersion: 2, settings: { theme } })
      expect(loadSettings().theme).toBe(theme)
      storage[SETTINGS_KEY] = JSON.stringify({ theme })
      expect(loadSettings().theme).toBe('light')
    }
    storage[SETTINGS_KEY] = JSON.stringify({ theme: 'sepia' })
    expect(loadSettings().theme).toBe('light')
    expect(saveSettings({ ...DEFAULT_APP_SETTINGS, keepAwake: false })).toBe(true)
    expect(JSON.parse(storage[SETTINGS_KEY]!)).toEqual({ schemaVersion: 2, settings: { ...DEFAULT_APP_SETTINGS, keepAwake: false } })
  })

  it('recovers corrupted text and returns false without throwing when saving fails', () => {
    const now = Date.now
    Date.now = () => 12345
    storage[SETTINGS_KEY] = 'corrupted settings'
    expect(loadSettings()).toEqual(DEFAULT_APP_SETTINGS)
    expect(storage[`${SETTINGS_KEY}_corrupt_12345`]).toBe('corrupted settings')
    Date.now = now
    const original = globalThis.localStorage
    globalThis.localStorage = { ...original, setItem: () => { throw new Error('quota') } } as Storage
    expect(() => saveSettings(DEFAULT_APP_SETTINGS)).not.toThrow()
    expect(saveSettings(DEFAULT_APP_SETTINGS)).toBe(false)
    globalThis.localStorage = original
  })

  it('updates, marks and snoozes settings and reloads them in initApp', () => {
    const store = useMatchStore.getState()
    store.updateSettings({ keepAwake: false, haptics: false, backupReminderDays: 7, theme: 'dark' })
    expect(useMatchStore.getState().settings).toMatchObject({ keepAwake: false, haptics: false, backupReminderDays: 7, theme: 'dark' })
    store.snoozeBackupReminder(3)
    expect(Date.parse(useMatchStore.getState().settings.backupSnoozedUntil!)).toBeGreaterThan(Date.now())
    store.markBackupDone()
    expect(useMatchStore.getState().settings.lastBackupAt).toBeTruthy()
    expect(useMatchStore.getState().settings.backupSnoozedUntil).toBeUndefined()
    useMatchStore.setState({ settings: { ...DEFAULT_APP_SETTINGS } })
    useMatchStore.getState().initApp()
    expect(useMatchStore.getState().settings).toMatchObject({ keepAwake: false, haptics: false, backupReminderDays: 7, theme: 'dark' })
  })

  it('shows reminders only for enabled, populated, due, unsnoozed history with newer matches', () => {
    const now = new Date('2026-12-08T12:00:00Z')
    const oneMatch = [historyEntry('1', '2026-12-07T12:00:00Z')]
    const manyMatches = [...oneMatch, historyEntry('2', '2026-12-08T10:00:00Z')]
    expect(getBackupReminder(oneMatch, { ...DEFAULT_APP_SETTINGS, backupReminderDays: 0 }, now).show).toBe(false)
    expect(getBackupReminder([], DEFAULT_APP_SETTINGS, now).show).toBe(false)
    expect(getBackupReminder(oneMatch, DEFAULT_APP_SETTINGS, now)).toEqual({ show: true, message: 'No backup yet - 1 match saved' })
    expect(getBackupReminder(manyMatches, DEFAULT_APP_SETTINGS, now).message).toBe('No backup yet - 2 matches saved')
    expect(getBackupReminder(oneMatch, { ...DEFAULT_APP_SETTINGS, lastBackupAt: '2026-12-07T12:00:00Z' }, now).show).toBe(false)
    const dueSettings = { ...DEFAULT_APP_SETTINGS, backupReminderDays: 7 as const, lastBackupAt: '2026-12-01T12:00:00Z' }
    expect(getBackupReminder(manyMatches, dueSettings, now)).toEqual({ show: true, message: 'Last backup 7 days ago - 2 new matches' })
    expect(getBackupReminder(oneMatch, { ...dueSettings, backupSnoozedUntil: '2026-12-10T12:00:00Z' }, now).show).toBe(false)
    expect(getBackupReminder(oneMatch, dueSettings, now)).toMatchObject({ message: expect.stringContaining('7 days ago - 1 new match') })
    expect(getBackupReminder([historyEntry('old', '2026-11-30T12:00:00Z')], dueSettings, now).show).toBe(false)
  })
})
