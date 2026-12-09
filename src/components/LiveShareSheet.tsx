import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { copyTextAction, shareTextAction } from '../share'
import { buildLiveUrl } from '../live/link'
import { describeUpdated, friendlyLiveError } from '../live/viewer'
import { useMatchStore } from '../store/matchStore'
import { BottomSheet } from './ui/BottomSheet'
import { Button } from './ui/Button'

interface Props { open: boolean; onClose: () => void }

export function LiveShareSheet({ open, onClose }: Props) {
  const { liveShare, liveShareExpired, livePublishStatus, startLiveShare, stopLiveShare } = useMatchStore()
  const [starting, setStarting] = useState(false)
  const [confirmStop, setConfirmStop] = useState(false)
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    if (!open) return
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [open])

  const link = liveShare ? buildLiveUrl(window.location.origin, liveShare.id) : ''
  const begin = async () => {
    setStarting(true)
    setError('')
    const result = await startLiveShare()
    if (!result.ok) setError(friendlyLiveError(result.error ?? 'Could not start live sharing'))
    setStarting(false)
  }
  const share = async () => {
    const result = await shareTextAction(`Watch the match live: ${link}`)
    if (result.method === 'cancelled') toast('Sharing cancelled')
    else if (result.ok) toast.success(result.method === 'whatsapp' ? 'Opening WhatsApp' : 'Shared')
    else toast.error('Could not share link')
  }
  const copy = async () => {
    const result = await copyTextAction(link)
    if (result.ok) toast.success('Link copied')
    else toast.error('Could not copy link')
  }
  const stop = async () => {
    if (!confirmStop) { setConfirmStop(true); return }
    await stopLiveShare()
    setConfirmStop(false)
    onClose()
  }

  return <BottomSheet open={open} onClose={onClose} title="Live link">
    {!liveShare ? <div className="space-y-3">
      {liveShareExpired && <p className="text-sm font-medium text-gray-700">Your live link expired. Start a new one.</p>}
      <p className="text-sm" style={{ color: 'var(--text-3)' }}>Friends can watch the score on their phones. Anyone with the link can view it. The link expires 48 hours after the last update.</p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <Button fullWidth disabled={starting} onClick={() => void begin()}>{starting ? 'Starting...' : 'Start live link'}</Button>
    </div> : <div className="space-y-3">
      <input aria-label="Live link" readOnly value={link} onClick={(event) => event.currentTarget.select()} className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-3 text-sm text-gray-700 outline-none" />
      <Button fullWidth onClick={() => void share()}>Share link</Button>
      <Button fullWidth variant="secondary" onClick={() => void copy()}>Copy link</Button>
      <Button fullWidth variant="secondary" onClick={() => void stop()}>{confirmStop ? 'Confirm stop?' : 'Stop sharing'}</Button>
      {livePublishStatus.lastError
        ? <p className="text-xs font-medium text-gray-600">Waiting for connection - will retry</p>
        : livePublishStatus.lastOkAt
          ? <p className="text-xs" style={{ color: 'var(--text-subtle)' }}>Connected - last update sent {describeUpdated(livePublishStatus.lastOkAt, now)}</p>
          : null}
    </div>}
  </BottomSheet>
}
