import toast from 'react-hot-toast'
import { useMatchStore } from '../store/matchStore'
import { downloadHistoryBackup } from '../settings/backupDownload'
import { BottomSheet } from './ui/BottomSheet'
import { Button } from './ui/Button'

interface Props { open: boolean; onClose: () => void }
const reminderOptions = [{ label: 'Off', days: 0 }, { label: '7 days', days: 7 }, { label: '14 days', days: 14 }, { label: '30 days', days: 30 }] as const

function formatLastBackup(value?: string): string {
  if (!value) return 'No backup yet'
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return 'No backup yet'
  return `Last backup: ${new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(date).replace(',', '')}`
}

export function SettingsSheet({ open, onClose }: Props) {
  const { settings, updateSettings, exportHistoryBackup, markBackupDone } = useMatchStore()
  const exportBackup = () => {
    if (!downloadHistoryBackup(exportHistoryBackup())) {
      toast.error('Could not export backup')
      return
    }
    markBackupDone()
    toast.success('Backup exported')
  }
  return <BottomSheet open={open} onClose={onClose} title="Settings">
    <div className="space-y-4">
      <div>
        <p className="text-xs font-medium text-gray-500 mb-2">Appearance</p>
        <div className="flex flex-wrap gap-2">
          {(['system', 'light', 'dark'] as const).map((theme) => <button key={theme} type="button" aria-pressed={settings.theme === theme} onClick={() => updateSettings({ theme })} className={`toss-btn ${settings.theme === theme ? 'selected' : ''}`}>{theme === 'system' ? 'System' : theme === 'light' ? 'Light' : 'Dark'}</button>)}
        </div>
        <p className="text-xs text-gray-400 mt-2">System follows your phone's light or dark setting.</p>
      </div>
      <div>
        <p className="text-xs font-medium text-gray-500 mb-2">Scoring</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={settings.keepAwake} onClick={() => updateSettings({ keepAwake: !settings.keepAwake })} className={`toss-btn ${settings.keepAwake ? 'selected' : ''}`}>Keep screen on while scoring</button>
          <button type="button" aria-pressed={settings.haptics} onClick={() => updateSettings({ haptics: !settings.haptics })} className={`toss-btn ${settings.haptics ? 'selected' : ''}`}>Vibration</button>
        </div>
      </div>
      <div>
        <p className="text-xs font-medium text-gray-500 mb-2">Backup reminder</p>
        <div className="flex flex-wrap gap-2">
          {reminderOptions.map(({ label, days }) => <button key={days} type="button" aria-pressed={settings.backupReminderDays === days} onClick={() => updateSettings({ backupReminderDays: days })} className={`toss-btn ${settings.backupReminderDays === days ? 'selected' : ''}`}>{label}</button>)}
        </div>
      </div>
      <Button fullWidth variant="secondary" onClick={exportBackup}>Export backup now</Button>
      <p className="text-xs text-gray-400">{formatLastBackup(settings.lastBackupAt)}</p>
    </div>
  </BottomSheet>
}
