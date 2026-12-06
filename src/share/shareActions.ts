export interface ShareEnvironment {
  share?: (data: { text?: string; files?: File[] }) => Promise<void>
  canShare?: (data: { files: File[] }) => boolean
  File?: typeof File
  open: (url: string, target?: string) => unknown
  clipboardWriteText?: (text: string) => Promise<void>
  createTextarea: () => HTMLTextAreaElement
  appendTextarea: (textarea: HTMLTextAreaElement) => void
  removeTextarea: (textarea: HTMLTextAreaElement) => void
  execCommand: (command: string) => boolean
  createObjectURL: (blob: Blob) => string
  revokeObjectURL: (url: string) => void
  createAnchor: () => HTMLAnchorElement
}

export const browserShareEnvironment: ShareEnvironment = {
  share: typeof navigator !== 'undefined' && navigator.share ? (data) => navigator.share(data as ShareData) : undefined,
  canShare: typeof navigator !== 'undefined' && navigator.canShare ? (data) => navigator.canShare(data as ShareData) : undefined,
  File: typeof File !== 'undefined' ? File : undefined,
  open: (url, target) => window.open(url, target),
  clipboardWriteText: typeof navigator !== 'undefined' && navigator.clipboard ? (text) => navigator.clipboard.writeText(text) : undefined,
  createTextarea: () => document.createElement('textarea'),
  appendTextarea: (textarea) => document.body.appendChild(textarea),
  removeTextarea: (textarea) => textarea.remove(),
  execCommand: (command) => document.execCommand(command),
  createObjectURL: (blob) => URL.createObjectURL(blob),
  revokeObjectURL: (url) => URL.revokeObjectURL(url),
  createAnchor: () => document.createElement('a'),
}

function aborted(error: unknown): boolean { return !!error && typeof error === 'object' && 'name' in error && error.name === 'AbortError' }

export async function shareTextAction(text: string, env = browserShareEnvironment): Promise<{ ok: boolean; method: 'share' | 'whatsapp' | 'cancelled' }> {
  if (env.share) {
    try { await env.share({ text }); return { ok: true, method: 'share' } }
    catch (error) { if (aborted(error)) return { ok: false, method: 'cancelled' } }
  }
  try { env.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank'); return { ok: true, method: 'whatsapp' } }
  catch { return { ok: false, method: 'whatsapp' } }
}

export async function copyTextAction(text: string, env = browserShareEnvironment): Promise<{ ok: boolean }> {
  try {
    if (env.clipboardWriteText) { await env.clipboardWriteText(text); return { ok: true } }
  } catch { /* use the fallback */ }
  try {
    const textarea = env.createTextarea(); textarea.value = text; textarea.style.position = 'fixed'; textarea.style.opacity = '0'
    env.appendTextarea(textarea); textarea.select(); const ok = env.execCommand('copy'); env.removeTextarea(textarea); return { ok }
  } catch { return { ok: false } }
}

export async function shareImageAction(blob: Blob, filename: string, env = browserShareEnvironment): Promise<{ ok: boolean; method: 'share' | 'download' | 'cancelled' }> {
  try {
    const file = env.File ? new env.File([blob], filename, { type: 'image/png' }) : undefined
    if (file && env.canShare?.({ files: [file] }) && env.share) {
      try { await env.share({ files: [file] }); return { ok: true, method: 'share' } }
      catch (error) { if (aborted(error)) return { ok: false, method: 'cancelled' } }
    }
    const url = env.createObjectURL(blob); const anchor = env.createAnchor(); anchor.href = url; anchor.download = filename; anchor.click(); env.revokeObjectURL(url)
    return { ok: true, method: 'download' }
  } catch { return { ok: false, method: 'download' } }
}
