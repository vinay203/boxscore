import { useState } from 'react'
import toast from 'react-hot-toast'
import { BottomSheet } from './ui/BottomSheet'
import { Button } from './ui/Button'
import { copyTextAction, shareImageAction, shareTextAction, browserShareEnvironment } from '../share'

interface Props {
  open: boolean
  onClose: () => void
  title: string
  text: string
  getImage?: () => Promise<Blob>
  filename?: string
}

export function ShareSheet({ open, onClose, title, text, getImage, filename = 'overbook.png' }: Props) {
  const [busy, setBusy] = useState(false)
  const runImage = async (download: boolean) => {
    if (!getImage) return
    setBusy(true)
    try {
      const blob = await getImage()
      const env = download ? { ...browserShareEnvironment, canShare: () => false } : browserShareEnvironment
      const result = await shareImageAction(blob, filename, env)
      if (result.method === 'cancelled') toast('Sharing cancelled')
      else if (result.ok) toast.success(download || result.method === 'download' ? 'Image saved' : 'Shared')
      else toast.error('Could not share image')
    } catch { toast.error('Could not create image') }
    finally { setBusy(false) }
  }
  return <BottomSheet open={open} onClose={onClose} title={title}>
    <div className="space-y-3">
      <pre className="text-xs text-gray-600 whitespace-pre-wrap overflow-y-auto rounded-xl border border-gray-200 bg-gray-50 p-3" style={{ maxHeight: '30dvh' }}>{text}</pre>
      <Button fullWidth disabled={busy} onClick={async () => { const result = await shareTextAction(text); if (result.method === 'cancelled') toast('Sharing cancelled'); else if (result.ok) toast.success(result.method === 'whatsapp' ? 'Opening WhatsApp' : 'Shared'); else toast.error('Could not share text') }}>Share text</Button>
      <Button fullWidth variant="secondary" disabled={busy} onClick={async () => { const result = await copyTextAction(text); if (result.ok) toast.success('Copied'); else toast.error('Could not copy text') }}>Copy text</Button>
      {getImage && <><Button fullWidth variant="secondary" disabled={busy} onClick={() => void runImage(false)}>Share image</Button><Button fullWidth variant="secondary" disabled={busy} onClick={() => void runImage(true)}>Download image</Button></>}
    </div>
  </BottomSheet>
}
