export type BackupReminderDays = 0 | 7 | 14 | 30
export type ThemeSetting = 'system' | 'light' | 'dark'

export interface AppSettings {
  keepAwake: boolean
  haptics: boolean
  backupReminderDays: BackupReminderDays
  theme: ThemeSetting
  lastBackupAt?: string
  backupSnoozedUntil?: string
}

export const SETTINGS_KEY = 'boxscore_settings'
export const DEFAULT_APP_SETTINGS: AppSettings = {
  keepAwake: true,
  haptics: true,
  backupReminderDays: 14,
  theme: 'light',
}

let hapticsEnabled = DEFAULT_APP_SETTINGS.haptics

export function setHapticsEnabled(enabled: boolean): void {
  hapticsEnabled = enabled
}

export function areHapticsEnabled(): boolean {
  return hapticsEnabled
}

export function normalizeSettings(value: unknown): AppSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ...DEFAULT_APP_SETTINGS }
  const source = value as Record<string, unknown>
  const reminderDays = source.backupReminderDays
  const settings: AppSettings = {
    keepAwake: typeof source.keepAwake === 'boolean' ? source.keepAwake : DEFAULT_APP_SETTINGS.keepAwake,
    haptics: typeof source.haptics === 'boolean' ? source.haptics : DEFAULT_APP_SETTINGS.haptics,
    backupReminderDays: reminderDays === 0 || reminderDays === 7 || reminderDays === 14 || reminderDays === 30
      ? reminderDays
      : DEFAULT_APP_SETTINGS.backupReminderDays,
    theme: source.theme === 'light' || source.theme === 'dark' || source.theme === 'system' ? source.theme : 'light',
  }
  if (typeof source.lastBackupAt === 'string' && Number.isFinite(Date.parse(source.lastBackupAt))) settings.lastBackupAt = source.lastBackupAt
  if (typeof source.backupSnoozedUntil === 'string' && Number.isFinite(Date.parse(source.backupSnoozedUntil))) settings.backupSnoozedUntil = source.backupSnoozedUntil
  return settings
}

function keepCorruptText(text: string): void {
  try { localStorage.setItem(`${SETTINGS_KEY}_corrupt_${Date.now()}`, text) } catch { /* Recovery storage is best effort. */ }
}

export function loadSettings(): AppSettings {
  try {
    const text = localStorage.getItem(SETTINGS_KEY)
    if (!text) return { ...DEFAULT_APP_SETTINGS }
    let parsed: unknown
    try { parsed = JSON.parse(text) } catch { keepCorruptText(text); return { ...DEFAULT_APP_SETTINGS } }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      keepCorruptText(text)
      return { ...DEFAULT_APP_SETTINGS }
    }
    const record = parsed as Record<string, unknown>
    if ('schemaVersion' in record) {
      if ((record.schemaVersion !== 1 && record.schemaVersion !== 2) || !record.settings || typeof record.settings !== 'object' || Array.isArray(record.settings)) {
        keepCorruptText(text)
        return { ...DEFAULT_APP_SETTINGS }
      }
      const settings = normalizeSettings(record.settings)
      if (record.schemaVersion === 1) settings.theme = 'light'
      return settings
    }
    const settings = normalizeSettings(record)
    settings.theme = 'light'
    return settings
  } catch { return { ...DEFAULT_APP_SETTINGS } }
}

export function saveSettings(settings: AppSettings): boolean {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ schemaVersion: 2, settings: normalizeSettings(settings) }))
    return true
  } catch { return false }
}
