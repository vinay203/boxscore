// @ts-expect-error Node built-ins are available in the Vercel runtime.
import { createHash, randomBytes } from 'node:crypto'

export interface LiveRequest {
  method?: string
  query?: Record<string, string | string[] | undefined>
  body?: unknown
}

export interface LiveResponse {
  status(code: number): LiveResponse
  json(body: unknown): void
  setHeader(name: string, value: string): void
  end(): void
}

export interface LiveStore {
  get(key: string): Promise<string | null>
  set(key: string, value: string, ttlSeconds: number): Promise<void>
  del(key: string): Promise<void>
}

export interface LiveSnapshotValue { v: 1; [key: string]: unknown }

const ID_PATTERN = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/
const TTL_SECONDS = 172800

function send(res: LiveResponse, status: number, body: unknown): void {
  res.status(status).json(body)
}

function queryValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function isPlainSnapshot(value: unknown): value is LiveSnapshotValue {
  return !!value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype && (value as { v?: unknown }).v === 1
}

export function createLiveHandler(
  store: LiveStore,
  deps: { randomId?: () => string; now?: () => number } = {},
) {
  const randomId = deps.randomId ?? (() => {
    const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
    const bytes = randomBytes(8)
    return Array.from(bytes as Uint8Array, (byte: number) => alphabet[byte % alphabet.length]).join('')
  })
  const now = deps.now ?? Date.now

  return async (req: LiveRequest, res: LiveResponse): Promise<void> => {
    try {
      const method = (req.method ?? 'GET').toUpperCase()
      if (method !== 'GET' && method !== 'POST' && method !== 'DELETE') {
        res.setHeader('Allow', 'GET, POST, DELETE')
        send(res, 405, { error: 'Method not allowed' })
        return
      }

      if (method === 'POST') {
        const body = req.body as { id?: unknown; token?: unknown; snapshot?: unknown } | null
        if (body && typeof body === 'object' && !Array.isArray(body) && typeof body.id === 'string' && !ID_PATTERN.test(body.id)) {
          send(res, 400, { error: 'Invalid id' })
          return
        }
        if (!body || typeof body !== 'object' || Array.isArray(body) ||
          (body.id !== undefined && typeof body.id !== 'string') ||
          typeof body.token !== 'string' || !TOKEN_PATTERN.test(body.token) || !isPlainSnapshot(body.snapshot)) {
          if (body && typeof body === 'object' && !Array.isArray(body) && body.snapshot !== undefined && isPlainSnapshot(body.snapshot) && JSON.stringify(body.snapshot).length > 60000) {
            send(res, 413, { error: 'Snapshot too large' })
          } else {
            send(res, 400, { error: 'Invalid request body' })
          }
          return
        }
        const snapshotText = JSON.stringify(body.snapshot)
        if (snapshotText.length > 60000) {
          send(res, 413, { error: 'Snapshot too large' })
          return
        }
        const hash = tokenHash(body.token)
        const updatedAt = new Date(now()).toISOString()
        if (body.id === undefined) {
          for (let attempt = 0; attempt < 5; attempt++) {
            const id = randomId()
            if (!ID_PATTERN.test(id)) continue
            if (await store.get(`live:${id}`) !== null) continue
            await store.set(`live:${id}`, JSON.stringify({ tokenHash: hash, snapshot: body.snapshot, updatedAt }), TTL_SECONDS)
            send(res, 200, { id, updatedAt })
            return
          }
          send(res, 500, { error: 'Could not create live link' })
          return
        }
        const key = `live:${body.id}`
        const savedText = await store.get(key)
        if (savedText === null) { send(res, 404, { error: 'Not found' }); return }
        const saved = JSON.parse(savedText) as { tokenHash?: unknown }
        if (saved.tokenHash !== hash) { send(res, 403, { error: 'Wrong token' }); return }
        await store.set(key, JSON.stringify({ tokenHash: hash, snapshot: body.snapshot, updatedAt }), TTL_SECONDS)
        send(res, 200, { id: body.id, updatedAt })
        return
      }

      const id = queryValue(req.query?.id)
      if (!id || !ID_PATTERN.test(id)) { send(res, 400, { error: 'Invalid id' }); return }
      const key = `live:${id}`
      const savedText = await store.get(key)
      if (savedText === null) { send(res, 404, { error: 'Not found' }); return }
      const saved = JSON.parse(savedText) as { tokenHash?: unknown; snapshot?: unknown; updatedAt?: unknown }
      if (method === 'GET') {
        res.setHeader('Cache-Control', 'public, s-maxage=3, stale-while-revalidate=5')
        send(res, 200, { snapshot: saved.snapshot, updatedAt: saved.updatedAt })
        return
      }
      const bodyToken = (req.body as { token?: unknown } | null)?.token
      const token = queryValue(req.query?.token) ?? (typeof bodyToken === 'string' ? bodyToken : undefined)
      if (!token || !TOKEN_PATTERN.test(token)) { send(res, 400, { error: 'Invalid token' }); return }
      if (saved.tokenHash !== tokenHash(token)) { send(res, 403, { error: 'Wrong token' }); return }
      await store.del(key)
      send(res, 200, { ok: true })
    } catch {
      send(res, 500, { error: 'Server error' })
    }
  }
}

function getUpstashStore(): LiveStore | null {
  const env = (globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
  const primaryUrl = env.UPSTASH_REDIS_REST_URL
  const primaryToken = env.UPSTASH_REDIS_REST_TOKEN
  const fallbackUrl = env.KV_REST_API_URL
  const fallbackToken = env.KV_REST_API_TOKEN
  const url = primaryUrl && primaryToken ? primaryUrl : fallbackUrl
  const token = primaryUrl && primaryToken ? primaryToken : fallbackToken
  if (!url || !token) return null
  const command = async (parts: (string | number)[]): Promise<unknown> => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(parts),
    })
    if (!response.ok) throw new Error('Upstash request failed')
    return (await response.json() as { result?: unknown }).result
  }
  return {
    get: async (key) => { const result = await command(['GET', key]); return typeof result === 'string' ? result : null },
    set: async (key, value, ttl) => { await command(['SET', key, value, 'EX', ttl]) },
    del: async (key) => { await command(['DEL', key]) },
  }
}

const unconfiguredHandler = async (_req: LiveRequest, res: LiveResponse): Promise<void> => {
  send(res, 503, { error: 'Live sharing is not configured' })
}

export default async function live(req: LiveRequest, res: LiveResponse): Promise<void> {
  const store = getUpstashStore()
  await (store ? createLiveHandler(store) : unconfiguredHandler)(req, res)
}
