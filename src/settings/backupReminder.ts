import type { CompletedMatchSummary } from '../types'
import type { AppSettings } from './settings'

const DAY_MS = 24 * 60 * 60 * 1000

export interface BackupReminder { show: boolean; message: string }

export function getBackupReminder(
  history: CompletedMatchSummary[],
  settings: AppSettings,
  now = new Date(),
): BackupReminder {
  const hidden = { show: false, message: '' }
  if (settings.backupReminderDays === 0 || history.length === 0) return hidden
  const snoozedUntil = settings.backupSnoozedUntil ? Date.parse(settings.backupSnoozedUntil) : NaN
  if (Number.isFinite(snoozedUntil) && snoozedUntil > now.getTime()) return hidden
  const lastBackup = settings.lastBackupAt ? Date.parse(settings.lastBackupAt) : NaN
  const hasBackup = Number.isFinite(lastBackup)
  if (hasBackup && now.getTime() - lastBackup < settings.backupReminderDays * DAY_MS) return hidden
  const newMatches = hasBackup
    ? history.filter((match) => Number.isFinite(Date.parse(match.date)) && Date.parse(match.date) > lastBackup).length
    : history.length
  if (newMatches === 0) return hidden
  if (!hasBackup) return { show: true, message: `No backup yet - ${history.length} ${history.length === 1 ? 'match' : 'matches'} saved` }
  const days = Math.max(0, Math.floor((now.getTime() - lastBackup) / DAY_MS))
  return {
    show: true,
    message: `Last backup ${days} ${days === 1 ? 'day' : 'days'} ago - ${newMatches} new ${newMatches === 1 ? 'match' : 'matches'}`,
  }
}
