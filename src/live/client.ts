import type { LiveSnapshot } from './snapshot'

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
type LiveError = { ok: false; notFound?: boolean; forbidden?: boolean; error: string }

async function responseBody(response: Response): Promise<Record<string, unknown>> {
  try { return await response.json() as Record<string, unknown> } catch { return {} }
}

export async function publishSnapshot(fetchFn: FetchLike, input: { id?: string; token: string; snapshot: LiveSnapshot }): Promise<{ ok: true; id: string } | LiveError> {
  try {
    const response = await fetchFn('/api/live', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })
    const body = await responseBody(response)
    if (!response.ok) return { ok: false, ...(response.status === 404 ? { notFound: true } : {}), ...(response.status === 403 ? { forbidden: true } : {}), error: typeof body.error === 'string' ? body.error : 'Could not publish live score' }
    return typeof body.id === 'string' ? { ok: true, id: body.id } : { ok: false, error: 'Invalid live server response' }
  } catch { return { ok: false, error: 'Network error' } }
}

export async function deleteLive(fetchFn: FetchLike, input: { id: string; token: string }): Promise<{ ok: boolean }> {
  try {
    const response = await fetchFn(`/api/live?id=${encodeURIComponent(input.id)}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: input.token }) })
    return { ok: response.ok }
  } catch { return { ok: false } }
}

export async function fetchLive(fetchFn: FetchLike, id: string): Promise<{ ok: true; snapshot: LiveSnapshot; updatedAt: string } | LiveError> {
  try {
    const response = await fetchFn(`/api/live?id=${encodeURIComponent(id)}`)
    const body = await responseBody(response)
    if (!response.ok) return { ok: false, ...(response.status === 404 ? { notFound: true } : {}), error: typeof body.error === 'string' ? body.error : 'Could not load live score' }
    return body.snapshot && typeof body.snapshot === 'object' && typeof body.updatedAt === 'string'
      ? { ok: true, snapshot: body.snapshot as LiveSnapshot, updatedAt: body.updatedAt }
      : { ok: false, error: 'Invalid live server response' }
  } catch { return { ok: false, error: 'Network error' } }
}
