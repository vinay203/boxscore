const ID_PATTERN = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/

export function buildLiveUrl(origin: string, id: string): string {
  return `${origin}/#live=${id}`
}

export function parseLiveHash(hash: string): string | null {
  const match = /^#live=([ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8})$/.exec(hash)
  return match && ID_PATTERN.test(match[1]!) ? match[1]! : null
}

export function generateToken(randomBytesFn: (size: number) => Uint8Array = (size) => {
  const bytes = new Uint8Array(size)
  globalThis.crypto.getRandomValues(bytes)
  return bytes
}): string {
  const bytes = randomBytesFn(32)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  const encoded = typeof btoa === 'function' ? btoa(binary) : ''
  return encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}
