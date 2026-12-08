import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createLiveHandler, type LiveRequest, type LiveResponse, type LiveStore } from '../../../api/live'
import { deleteLive, fetchLive, publishSnapshot } from '../client'
import { buildLiveUrl, generateToken, parseLiveHash } from '../link'
import { buildLiveSnapshot, type LiveSnapshot } from '../snapshot'
import { startLivePublisher } from '../publisher'
import { useMatchStore } from '../../store/matchStore'
import type { Innings, Match } from '../../types'

const storage: Record<string, string> = {}
globalThis.localStorage = {
  getItem: (key: string) => storage[key] ?? null,
  setItem: (key: string, value: string) => { storage[key] = value },
  removeItem: (key: string) => { delete storage[key] },
  clear: () => { for (const key of Object.keys(storage)) delete storage[key] },
  length: 0,
  key: () => null,
} as unknown as Storage

const token = 'a_secure_token_0123456789'
const snapshot: LiveSnapshot = {
  v: 1, title: 'Test', team1Name: 'A', team2Name: 'B', status: 'live', inningsIndex: 0,
  battingTeamName: 'A', bowlingTeamName: 'B',
  score: { runs: 0, wickets: 0, oversDisplay: '0.0', crr: null, rrr: null, target: null, needRuns: null, ballsLeft: null, projected: null },
  batters: [], bowler: null, thisOver: [], firstInnings: null, freeHit: false, recent: [], details: {}, result: null, updatedAt: new Date(0).toISOString(),
}

function makeResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function matchSetup(overs = 2) {
  const store = useMatchStore.getState()
  store.updateSetupDraft({ title: 'Live test', overs, wicketLimit: 2, playersPerTeam: 3, team1Name: 'Lions', team1Players: ['A1', 'A2', 'A3'], team2Name: 'Tigers', team2Players: ['B1', 'B2', 'B3'], tossWinnerTeam: 1, tossChoice: 'bat' })
  store.startMatch()
  const match = useMatchStore.getState().match!
  useMatchStore.getState().selectOpeningBatsmen(match.team1.players[0]!.id, match.team1.players[1]!.id)
  useMatchStore.getState().selectBowler(match.team2.players[0]!.id)
  return match
}

function makeRes() {
  const result = { statusCode: 0, headers: {} as Record<string, string>, body: undefined as unknown }
  const res: LiveResponse = {
    status(code) { result.statusCode = code; return res },
    setHeader(name, value) { result.headers[name] = value },
    json(body) { result.body = body },
    end() {},
  }
  return { res, result }
}

describe('live API', () => {
  it('creates and updates an authorized snapshot, enforces validation, caches GET, deletes, and retries collisions', async () => {
    const map = new Map<string, string>()
    const ttl: number[] = []
    const store: LiveStore = {
      get: async (key) => map.get(key) ?? null,
      set: async (key, value, expire) => { map.set(key, value); ttl.push(expire) },
      del: async (key) => { map.delete(key) },
    }
    let generated = 0
    const handler = createLiveHandler(store, { now: () => 1700000000000, randomId: () => ['ABCDEFGH', 'MNPQRSTU'][generated++]! })
    const send = async (req: LiveRequest) => { const output = makeRes(); await handler(req, output.res); return output.result }
    map.set('live:ABCDEFGH', 'occupied')
    const created = await send({ method: 'POST', body: { token, snapshot } })
    expect(created.statusCode).toBe(200)
    expect(created.body).toMatchObject({ id: 'MNPQRSTU' })
    expect(ttl).toEqual([172800])
    expect(map.get('live:MNPQRSTU')).not.toContain(token)
    const updated = await send({ method: 'POST', body: { id: 'MNPQRSTU', token, snapshot: { ...snapshot, title: 'Updated' } } })
    expect(updated.statusCode).toBe(200)
    expect(ttl).toEqual([172800, 172800])
    expect((await send({ method: 'POST', body: { id: 'MNPQRSTU', token: 'wrong_token_012345', snapshot } })).statusCode).toBe(403)
    expect((await send({ method: 'POST', body: { id: 'ZZZZZZZZ', token, snapshot } })).statusCode).toBe(404)
    const got = await send({ method: 'GET', query: { id: 'MNPQRSTU' } })
    expect(got.statusCode).toBe(200)
    expect(got.headers['Cache-Control']).toBe('public, s-maxage=3, stale-while-revalidate=5')
    expect(got.body).toMatchObject({ snapshot: { title: 'Updated' } })
    expect(JSON.stringify(got.body)).not.toContain('tokenHash')
    expect((await send({ method: 'GET', query: { id: 'bad' } })).statusCode).toBe(400)
    expect((await send({ method: 'GET', query: { id: 'ZZZZZZZZ' } })).statusCode).toBe(404)
    expect((await send({ method: 'DELETE', query: { id: 'MNPQRSTU', token: 'wrong_token_012345' } })).statusCode).toBe(403)
    expect((await send({ method: 'DELETE', query: { id: 'MNPQRSTU', token } })).body).toEqual({ ok: true })
    expect(map.has('live:MNPQRSTU')).toBe(false)
  })

  it('rejects invalid and oversized bodies, unsupported methods, unconfigured requests, and hides store errors', async () => {
    const send = async (handler: ReturnType<typeof createLiveHandler>, req: LiveRequest) => { const output = makeRes(); await handler(req, output.res); return output.result }
    const map = new Map<string, string>()
    const store: LiveStore = { get: async (key) => map.get(key) ?? null, set: async (key, value) => { map.set(key, value) }, del: async (key) => { map.delete(key) } }
    const handler = createLiveHandler(store)
    for (const body of [{}, { token: 'short', snapshot }, { token, snapshot: { v: 2 } }, { token, snapshot: { v: 1, data: 'x'.repeat(60001) } }]) {
      const res = await send(handler, { method: 'POST', body })
      expect([400, 413]).toContain(res.statusCode)
    }
    expect((await send(handler, { method: 'POST', body: { token, snapshot: { v: 1, data: 'x'.repeat(60001) } } })).statusCode).toBe(413)
    const unsupported = await send(handler, { method: 'PUT' })
    expect(unsupported.statusCode).toBe(405)
    expect(unsupported.headers.Allow).toBe('GET, POST, DELETE')
    const unconfigured = await makeHandlerCall()
    expect(unconfigured.statusCode).toBe(503)
    const broken = createLiveHandler({ get: async () => { throw new Error('secret backend detail') }, set: async () => {}, del: async () => {} })
    expect(await send(broken, { method: 'GET', query: { id: 'ABCDEFGH' } })).toMatchObject({ statusCode: 500, body: { error: 'Server error' } })
  })
})

async function makeHandlerCall() {
  const output = makeRes()
  await (await import('../../../api/live')).default({ method: 'GET' }, output.res)
  return output.result
}

describe('live snapshot, client, link, store, and publisher', () => {
  beforeEach(() => {
    for (const key of Object.keys(storage)) delete storage[key]
    useMatchStore.setState(useMatchStore.getInitialState())
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('builds a first-innings snapshot, updates commentary, and stays compact for a full innings', () => {
    const match = matchSetup(20)
    useMatchStore.getState().recordRun(4)
    let state = useMatchStore.getState()
    const first = buildLiveSnapshot(match, state.innings, 0, state.matchStatus, new Date('2026-01-01T00:00:00Z'))
    expect(first).toMatchObject({ status: 'live', score: { runs: 4 }, batters: [{ name: 'A1', runs: 4, onStrike: true }, { name: 'A2', onStrike: false }], recent: expect.arrayContaining(['B1 to A1, FOUR']) })
    for (let i = 0; i < 119; i++) useMatchStore.getState().recordRun(0)
    state = useMatchStore.getState()
    const full = buildLiveSnapshot(match, state.innings, 0, state.matchStatus)
    expect(JSON.stringify(full).length).toBeLessThan(60000)
  })

  it('builds chase, break, completed, lone-batter, free-hit, and joker snapshots', () => {
    const match = matchSetup()
    useMatchStore.getState().recordRun(2)
    useMatchStore.getState().endInningsEarly()
    let state = useMatchStore.getState()
    expect(buildLiveSnapshot(match, state.innings, 0, state.matchStatus).status).toBe('innings_break')
    useMatchStore.getState().startSecondInnings()
    state = useMatchStore.getState()
    const chaseMatch = state.match!
    useMatchStore.getState().selectOpeningBatsmen(chaseMatch.team2.players[0]!.id, chaseMatch.team2.players[1]!.id)
    useMatchStore.getState().selectBowler(chaseMatch.team1.players[0]!.id)
    useMatchStore.getState().recordDelivery({ delivery: 'noBall', batRuns: 1 })
    state = useMatchStore.getState()
    expect(buildLiveSnapshot(chaseMatch, state.innings, 1, state.matchStatus)).toMatchObject({ status: 'live', score: { target: 3, rrr: expect.any(Number) }, firstInnings: { runs: 2, wickets: 0 }, freeHit: true })
    useMatchStore.getState().recordRun(2)
    state = useMatchStore.getState()
    const complete = buildLiveSnapshot(chaseMatch, state.innings, 1, 'complete')
    expect(complete).toMatchObject({ status: 'complete', result: expect.any(String) })
    const joker = useMatchStore.getState().setJoker('Joker', true, true)
    expect(joker.ok).toBe(true)
    state = useMatchStore.getState()
    expect(buildLiveSnapshot(state.match!, state.innings, state.currentInningsIndex, state.matchStatus).v).toBe(1)
    const minimal = buildLiveSnapshot(null as never, [], 0, 'live')
    expect(minimal).toMatchObject({ v: 1, batters: [], score: { runs: 0 } })

    const loneMatch = { ...match, wicketLimit: 3, rules: { lastManStands: true } } as Match
    const [first, second, replacement] = loneMatch.team1.players
    const bowler = loneMatch.team2.players[0]!
    const loneInnings = {
      battingTeamId: loneMatch.team1.id,
      bowlingTeamId: loneMatch.team2.id,
      currentBatsmanIds: [first!.id, second!.id],
      currentBowlerId: bowler.id,
      status: 'live',
      pendingBowlerSelection: false,
      events: [
        { id: 'openers', type: 'openers', strikerId: first!.id, nonStrikerId: second!.id },
        { id: 'w1', type: 'ball', bowlerId: bowler.id, delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: first!.id, newBatterId: replacement!.id } },
        { id: 'w2', type: 'ball', bowlerId: bowler.id, delivery: 'legal', batRuns: 0, byeRuns: 0, legByeRuns: 0, wideExtraRuns: 0, wicket: { kind: 'bowled', outId: replacement!.id } },
      ],
    } as Innings
    const lone = buildLiveSnapshot(loneMatch, [loneInnings], 0, 'live')
    expect(lone.batters).toHaveLength(1)
    expect(lone.batters[0]?.name).toBe(second!.name)
  })

  it('handles publish, fetch, delete and network/status errors without throwing', async () => {
    const success: typeof fetch = vi.fn(async () => makeResponse(200, { id: 'ABCDEFGH', snapshot, updatedAt: snapshot.updatedAt }))
    expect(await publishSnapshot(success, { token, snapshot })).toEqual({ ok: true, id: 'ABCDEFGH' })
    expect(await fetchLive(success, 'ABCDEFGH')).toMatchObject({ ok: true, snapshot })
    expect(await deleteLive(success, { id: 'ABCDEFGH', token })).toEqual({ ok: true })
    const missing: typeof fetch = vi.fn(async () => makeResponse(404, { error: 'Not found' }))
    expect(await fetchLive(missing, 'ABCDEFGH')).toMatchObject({ ok: false, notFound: true })
    expect(await publishSnapshot(missing, { id: 'ABCDEFGH', token, snapshot })).toMatchObject({ ok: false, notFound: true })
    const denied: typeof fetch = vi.fn(async () => makeResponse(403, { error: 'Wrong token' }))
    expect(await publishSnapshot(denied, { id: 'ABCDEFGH', token, snapshot })).toMatchObject({ ok: false, forbidden: true })
    const network: typeof fetch = vi.fn(async () => { throw new Error('offline') })
    await expect(publishSnapshot(network, { token, snapshot })).resolves.toMatchObject({ ok: false, error: 'Network error' })
  })

  it('parses exact live hashes and generates a 43-character base64url token', () => {
    expect(buildLiveUrl('https://example.test', 'ABCDEFGH')).toBe('https://example.test/#live=ABCDEFGH')
    expect(parseLiveHash('#live=ABCDEFGH')).toBe('ABCDEFGH')
    for (const invalid of ['live=ABCDEFGH', '#live=ABCDEFG', '#live=ABCDEFGHx', '#other=ABCDEFGH', '#live=ABCDEFGI']) expect(parseLiveHash(invalid)).toBeNull()
    const generated = generateToken((size) => Uint8Array.from({ length: size }, (_, index) => index))
    expect(generated).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  it('starts, persists, reloads, expires, and stops sharing safely', async () => {
    const match = matchSetup()
    const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('id=')) return makeResponse(500, {})
      return makeResponse(200, { id: 'ABCDEFGH' })
    })
    vi.stubGlobal('fetch', fetchStub)
    const started = await useMatchStore.getState().startLiveShare()
    expect(started).toMatchObject({ ok: true, url: expect.stringContaining('#live=ABCDEFGH') })
    expect(storage.boxscore_live_share).toContain('ABCDEFGH')
    expect(JSON.parse(storage.boxscore_live_share!).token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(JSON.parse(storage.boxscore_live_share!).matchId).toBe((match as Match & { id: string }).id)
    expect(useMatchStore.getState().livePublishStatus.lastOkAt).toBeTruthy()
    expect(useMatchStore.getState().livePublishStatus.lastError).toBeUndefined()
    useMatchStore.getState().initApp()
    expect(useMatchStore.getState().liveShare?.id).toBe('ABCDEFGH')
    expect(useMatchStore.getState().liveShare?.matchId).toBe((match as Match & { id: string }).id)
    await useMatchStore.getState().stopLiveShare()
    expect(useMatchStore.getState().liveShare).toBeNull()
    expect(storage.boxscore_live_share).toBeUndefined()
    void match
    storage.boxscore_live_share = '{bad'
    useMatchStore.getState().initApp()
    expect(useMatchStore.getState().liveShare).toBeNull()
    storage.boxscore_live_share = JSON.stringify({ id: 'ABCDEFGH', token, startedAt: new Date().toISOString() })
    useMatchStore.getState().initApp()
    expect(useMatchStore.getState().liveShare).toBeNull()
    const noMatch = useMatchStore.getInitialState()
    useMatchStore.setState({ ...noMatch, match: null })
    expect(await useMatchStore.getState().startLiveShare()).toMatchObject({ ok: false })
    expect(useMatchStore.getState().livePublishStatus.lastError).toBe('Start a match before sharing live')
  })

  it('clears expired links and publishes after scoring, immediately on completion, and not when not sharing', async () => {
    const match = matchSetup()
    const fetchStub = vi.fn(async () => makeResponse(200, { id: 'ABCDEFGH' }))
    vi.stubGlobal('fetch', fetchStub)
    await useMatchStore.getState().startLiveShare()
    fetchStub.mockClear()
    vi.useFakeTimers()
    const cleanup = startLivePublisher()
    useMatchStore.getState().recordRun(2)
    await vi.advanceTimersByTimeAsync(1499)
    expect(fetchStub).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchStub).toHaveBeenCalledTimes(1)
    cleanup()
    const matchId = (useMatchStore.getState().match as Match & { id: string }).id
    useMatchStore.setState({ liveShare: { id: 'ABCDEFGH', token, matchId, startedAt: new Date().toISOString() } })
    fetchStub.mockImplementationOnce(async () => makeResponse(404, { error: 'Not found' }))
    await useMatchStore.getState().publishLive()
    expect(useMatchStore.getState().liveShare).toBeNull()
    expect(useMatchStore.getState().liveShareExpired).toBe(true)
    const noShareFetch = vi.fn()
    vi.stubGlobal('fetch', noShareFetch)
    const noShareCleanup = startLivePublisher()
    useMatchStore.getState().recordRun(0)
    await vi.advanceTimersByTimeAsync(1500)
    expect(noShareFetch).not.toHaveBeenCalled()
    noShareCleanup()

    useMatchStore.setState({ liveShare: { id: 'ABCDEFGH', token, matchId, startedAt: new Date().toISOString() } })
    const immediateFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as { snapshot?: LiveSnapshot }
      expect(payload.snapshot?.status).toBe('complete')
      return makeResponse(200, { id: 'ABCDEFGH' })
    })
    vi.stubGlobal('fetch', immediateFetch)
    const completeCleanup = startLivePublisher()
    useMatchStore.getState().endInningsEarly()
    const second = useMatchStore.getState().match!
    useMatchStore.getState().startSecondInnings()
    useMatchStore.getState().selectOpeningBatsmen(second.team2.players[0]!.id, second.team2.players[1]!.id)
    useMatchStore.getState().selectBowler(second.team1.players[0]!.id)
    useMatchStore.getState().recordRun(3)
    await Promise.resolve()
    expect(immediateFetch).toHaveBeenCalledTimes(1)
    expect(useMatchStore.getState().liveShare).not.toBeNull()
    completeCleanup()
    void match
  })

  it('binds sharing to one match and updates the connection status', async () => {
    const firstMatch = matchSetup()
    const firstMatchId = (firstMatch as Match & { id: string }).id
    const fetchStub = vi.fn(async () => makeResponse(200, { id: 'ABCDEFGH' }))
    vi.stubGlobal('fetch', fetchStub)
    useMatchStore.setState({ liveShare: { id: 'ABCDEFGH', token, matchId: 'OTHER123', startedAt: new Date().toISOString() } })
    await useMatchStore.getState().publishLive()
    expect(fetchStub).not.toHaveBeenCalled()

    useMatchStore.setState({ liveShare: { id: 'ABCDEFGH', token, matchId: firstMatchId, startedAt: new Date().toISOString() } })
    await useMatchStore.getState().publishLive()
    expect(useMatchStore.getState().livePublishStatus.lastOkAt).toBeTruthy()
    fetchStub.mockImplementationOnce(async () => makeResponse(503, { error: 'Live sharing is not configured' }))
    await useMatchStore.getState().publishLive()
    const priorSuccess = useMatchStore.getState().livePublishStatus.lastOkAt
    expect(useMatchStore.getState().livePublishStatus).toMatchObject({ lastOkAt: priorSuccess, lastError: 'Live sharing is not configured' })
    await useMatchStore.getState().publishLive()
    expect(useMatchStore.getState().livePublishStatus.lastError).toBeUndefined()

    storage.boxscore_live_share = JSON.stringify(useMatchStore.getState().liveShare)
    fetchStub.mockClear()
    useMatchStore.getState().startMatch()
    expect((useMatchStore.getState().match as Match & { id: string }).id).not.toBe(firstMatchId)
    expect(useMatchStore.getState().liveShare).toBeNull()
    expect(storage.boxscore_live_share).toBeUndefined()
    expect(fetchStub).not.toHaveBeenCalled()
  })

  it('keeps the same match live link through finish and reopening', async () => {
    const match = matchSetup(1)
    const matchId = (match as Match & { id: string }).id
    const fetchStub = vi.fn(async () => makeResponse(200, { id: 'ABCDEFGH' }))
    vi.stubGlobal('fetch', fetchStub)
    await useMatchStore.getState().startLiveShare()
    useMatchStore.getState().endInningsEarly()
    useMatchStore.getState().startSecondInnings()
    const chaseMatch = useMatchStore.getState().match!
    useMatchStore.getState().selectOpeningBatsmen(chaseMatch.team2.players[0]!.id, chaseMatch.team2.players[1]!.id)
    useMatchStore.getState().selectBowler(chaseMatch.team1.players[0]!.id)
    useMatchStore.getState().recordRun(1)
    const finished = useMatchStore.getState()
    const historyId = finished.matchHistory[0]!.id
    expect(finished.liveShare?.matchId).toBe(matchId)
    expect((finished.match as Match & { id: string }).id).toBe(matchId)
    expect(useMatchStore.getState().reopenFinishedMatch(historyId)).toMatchObject({ ok: true })
    await useMatchStore.getState().publishLive()
    expect(useMatchStore.getState().liveShare?.matchId).toBe(matchId)
    expect(fetchStub).toHaveBeenCalledTimes(2)
  })
})
