import assert from 'node:assert/strict'
import test from 'node:test'
import { createApiClient } from '../shared/api/api-client.ts'
import { clearTokens, getCacheSessionMarker, saveTokens } from '../shared/api/extension-auth.ts'
import { displayActiveMs, formatClock, formatDurationLabel, keepForward, parseActiveSession, progressPercent } from '../shared/lib/session-model.ts'

const NOW = Date.parse('2026-10-25T01:00:00Z')
const json = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status })

function setup(replies: Array<(url: string, init: RequestInit) => Response>, access: { accessToken: string; expiresAt: string } | null = { accessToken: 'a-1', expiresAt: new Date(NOW + 600_000).toISOString() }) {
  const calls: Array<{ url: string; init: RequestInit }> = []
  const store = {
    access, refresh: 'r-1' as string | null, cleared: false,
    async getAccess() { return this.access },
    async getRefreshToken() { return this.refresh },
    async saveRotation(t: { accessToken: string; refreshToken: string; accessTokenExpiresAt: string }) { this.access = { accessToken: t.accessToken, expiresAt: t.accessTokenExpiresAt }; this.refresh = t.refreshToken },
    async clear() { this.cleared = true; this.access = null; this.refresh = null },
  }
  const waits: number[] = []
  const request = (async (url: string, init: RequestInit) => { calls.push({ url, init }); const reply = replies.shift(); if (!reply) throw new Error('network'); return reply(url, init) }) as typeof fetch
  const client = createApiClient({ baseUrl: 'https://api.test', store, request, sleep: async (ms) => { waits.push(ms) }, now: () => NOW })
  return { client, calls, store, waits }
}
test('코드 없는 401은 다시 보내지 않고 재시도 불가 오류로 돌려준다', async () => {
  const { client, calls } = setup([() => new Response(null, { status: 401 })])
  const result = await client.authorized('/api/v1/sessions/active', 'GET', 200, parseActiveSession)
  assert.deepEqual(result, { success: false, error: { code: 'REQUEST_FAILED', retryable: false } })
  assert.equal(calls.length, 1)
})

test('코드 없는 403(서버 CORS 거절)은 네트워크 끊김이 아닌 ORIGIN_NOT_ALLOWED로 돌려준다', async () => {
  const { client, calls } = setup([() => new Response('Invalid CORS request', { status: 403 })])
  const result = await client.authorized('/api/v1/sessions/active', 'GET', 200, parseActiveSession)
  assert.deepEqual(result, { success: false, error: { code: 'ORIGIN_NOT_ALLOWED', retryable: false } })
  assert.equal(calls.length, 1)
})

test('갱신 요청이 CORS로 막혀도 연결 정보를 지우지 않고 ORIGIN_NOT_ALLOWED로 돌려준다', async () => {
  const { client, store } = setup([() => new Response('Invalid CORS request', { status: 403 })], { accessToken: 'a-1', expiresAt: new Date(NOW - 1).toISOString() })
  const result = await client.authorized('/api/v1/sessions/active', 'GET', 200, parseActiveSession)
  assert.equal(!result.success && result.error.code, 'ORIGIN_NOT_ALLOWED')
  assert.equal(store.cleared, false)
})

test('토큰 저장소가 실패해도 reject하지 않고 오류 결과를 돌려준다', async () => {
  const { client, store } = setup([])
  store.getAccess = async () => { throw new Error('storage') }
  const result = await client.authorized('/api/v1/sessions/active', 'GET', 200, parseActiveSession)
  assert.deepEqual(result, { success: false, error: { code: 'LOCAL_STORAGE_UNAVAILABLE', retryable: true } })
})

const session = { sessionId: '901', status: 'RUNNING', version: 3, goalTextSnapshot: '미적분 풀기', targetDurationMs: 1500000, accumulatedActiveMs: 300000 }

test('활성 세션 조회: Bearer 토큰으로 보내고, 204면 없음으로 읽는다', async () => {
  const { client, calls } = setup([() => json(200, { data: session }), () => json(204, null)])
  const first = await client.authorized('/api/v1/sessions/active', 'GET', 200, parseActiveSession)
  assert.equal(first.success && 'sessionId' in first.data && first.data.goalText, '미적분 풀기')
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, 'Bearer a-1')
  const none = await client.authorized('/api/v1/sessions/active', 'GET', 200, parseActiveSession)
  assert.deepEqual(none, { success: true, data: { none: true } })
})

test('만료가 가까우면 먼저 갱신하고, 바뀐 Refresh Token을 저장한다', async () => {
  const { client, calls, store } = setup([
    () => json(200, { data: { accessToken: 'a-2', refreshToken: 'r-2', accessTokenExpiresAt: new Date(NOW + 900_000).toISOString() } }),
    () => json(200, { data: session }),
  ], { accessToken: 'a-1', expiresAt: new Date(NOW + 10_000).toISOString() })
  await client.authorized('/api/v1/sessions/active', 'GET', 200, parseActiveSession)
  assert.equal(calls[0].url, 'https://api.test/api/v1/auth/refresh')
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, undefined, 'refresh는 Bearer 없이 body로')
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { refreshToken: 'r-1' })
  assert.equal(store.refresh, 'r-2')
  assert.equal((calls[1].init.headers as Record<string, string>).Authorization, 'Bearer a-2')
})

test('서버가 만료를 알리면 한 번만 갱신하고 원 요청을 한 번만 다시 보낸다', async () => {
  const { client, calls } = setup([
    () => json(401, { code: 'AUTH_ACCESS_TOKEN_EXPIRED' }),
    () => json(200, { data: { accessToken: 'a-2', refreshToken: 'r-2', accessTokenExpiresAt: new Date(NOW + 900_000).toISOString() } }),
    () => json(200, { data: session }),
  ])
  const result = await client.authorized('/api/v1/sessions/active', 'GET', 200, parseActiveSession)
  assert.equal(result.success, true)
  assert.equal(calls.length, 3)
})

test('동시에 갱신이 필요해도 refresh는 한 번만 보낸다', async () => {
  const { client, calls } = setup([
    () => json(200, { data: { accessToken: 'a-2', refreshToken: 'r-2', accessTokenExpiresAt: new Date(NOW + 900_000).toISOString() } }),
    () => json(200, { data: session }),
    () => json(200, { data: session }),
  ], null)
  await Promise.all([client.authorized('/a', 'GET', 200, parseActiveSession), client.authorized('/b', 'GET', 200, parseActiveSession)])
  assert.equal(calls.filter((call) => call.url.endsWith('/auth/refresh')).length, 1)
})

test('팝업과 service worker가 동시에 갱신해도 refresh는 한 번만 보내고 새 토큰을 같이 쓴다', async () => {
  // client가 화면마다 따로라 single-flight로는 안 묶인다. 공용 잠금 + 저장된 새 토큰 재사용으로 쓴 Refresh Token 재전송(재사용 감지)을 막는다.
  const { calls, store } = setup([], null)
  const rotated = { accessToken: 'a-2', refreshToken: 'r-2', accessTokenExpiresAt: new Date(NOW + 900_000).toISOString() }
  const request = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return json(200, { data: url.endsWith('/auth/refresh') ? rotated : session }) }) as typeof fetch
  let chain: Promise<unknown> = Promise.resolve()
  const lock = <T>(run: () => Promise<T>) => { const next = chain.then(run); chain = next.catch(() => {}); return next }
  const [popup, worker] = [0, 1].map(() => createApiClient({ baseUrl: 'https://api.test', store, request, now: () => NOW, lock }))
  await Promise.all([popup.authorized('/a', 'GET', 200, parseActiveSession), worker.authorized('/b', 'GET', 200, parseActiveSession)])
  assert.equal(calls.filter((call) => call.url.endsWith('/auth/refresh')).length, 1)
  assert.equal((calls.find((call) => call.url.endsWith('/b'))!.init.headers as Record<string, string>).Authorization, 'Bearer a-2')
})

test('서버가 만료라고 했는데 다른 화면이 이미 갱신했으면 다시 갱신하지 않는다', async () => {
  const { client, calls, store } = setup([
    () => { store.access = { accessToken: 'a-2', expiresAt: new Date(NOW + 900_000).toISOString() }; return json(401, { code: 'AUTH_ACCESS_TOKEN_EXPIRED' }) },
    () => json(200, { data: session }),
  ])
  const result = await client.authorized('/a', 'GET', 200, parseActiveSession)
  assert.equal(result.success, true)
  assert.equal(calls.some((call) => call.url.endsWith('/auth/refresh')), false)
  assert.equal((calls[1].init.headers as Record<string, string>).Authorization, 'Bearer a-2')
})

test('재로그인 필요·연결 해제면 로컬 토큰을 지우고 RELINK_REQUIRED', async () => {
  const revoked = setup([() => json(401, { code: 'LINK_TOKEN_REVOKED' })])
  assert.deepEqual(await revoked.client.authorized('/a', 'GET', 200, parseActiveSession), { success: false, error: { code: 'RELINK_REQUIRED', retryable: false } })
  assert.equal(revoked.store.cleared, true)
  const reuse = setup([() => json(401, { code: 'AUTH_TOKEN_REUSE_DETECTED' })], null)
  assert.equal((await reuse.client.authorized('/a', 'GET', 200, parseActiveSession)).success, false)
  assert.equal(reuse.store.cleared, true)
})

test('GET은 네트워크·503에서 1초 → 3초로 다시 보내고, DELETE는 다시 보내지 않는다', async () => {
  const get = setup([() => { throw new Error('offline') }, () => json(503, { code: 'SERVICE_UNAVAILABLE' }), () => json(200, { data: session })])
  assert.equal((await get.client.authorized('/a', 'GET', 200, parseActiveSession)).success, true)
  assert.deepEqual(get.waits, [1000, 3000])
  const del = setup([() => json(503, { code: 'SERVICE_UNAVAILABLE' })])
  assert.equal((await del.client.authorized('/x', 'DELETE', 204, () => ({ ok: true }))).success, false)
  assert.equal(del.calls.length, 1)
})

test('화면용 누적 시간은 실행 중일 때만 받은 뒤 흐른 시간을 더하고 목표를 넘지 않는다', () => {
  const parsed = parseActiveSession(session)
  assert.ok(parsed && 'sessionId' in parsed)
  assert.equal(displayActiveMs(parsed, 0, 60_000), 360_000)
  assert.equal(displayActiveMs({ ...parsed, status: 'PAUSED' }, 0, 60_000), 300_000)
  assert.equal(displayActiveMs(parsed, 0, 9_999_999), 1_500_000)
  assert.equal(formatClock(1_200_000), '20:00')
  assert.equal(parseActiveSession({ ...session, status: 'DONE' }), null)
})

test('실행 중인 같은 세션은 다시 조회해도 화면 시간이 뒤로 가지 않고, 멈추거나 바뀌면 서버 값을 쓴다', () => {
  const running = { sessionId: '4', status: 'RUNNING' as const, goalText: '목표', goals: ['목표'], targetDurationMs: 1_800_000, accumulatedActiveMs: 0 }
  // 0초에 받고 23초 뒤 다시 받았는데 서버 누적은 여전히 0 (heartbeat 전)
  assert.equal(keepForward({ session: running, fetchedAt: 0 }, running, 23_000).accumulatedActiveMs, 23_000)
  // heartbeat로 서버 값이 더 앞서면 서버 값
  assert.equal(keepForward({ session: running, fetchedAt: 0 }, { ...running, accumulatedActiveMs: 30_000 }, 23_000).accumulatedActiveMs, 30_000)
  const paused = { ...running, status: 'PAUSED' as const, accumulatedActiveMs: 20_000 }
  assert.equal(keepForward({ session: running, fetchedAt: 0 }, paused, 23_000).accumulatedActiveMs, 20_000)
  assert.equal(keepForward({ session: running, fetchedAt: 0 }, { ...running, sessionId: '5' }, 23_000).accumulatedActiveMs, 0)
  assert.equal(keepForward(null, running, 23_000).accumulatedActiveMs, 0)
})

test('RUNNING이면 마지막 heartbeat 뒤 흐른 시간(serverNow − accumulatedAt)을 더해 Desktop과 맞춘다', () => {
  const at = { accumulatedAt: '2026-11-13T10:00:00.000Z', serverNow: '2026-11-13T10:00:07.400Z' }
  const parsed = parseActiveSession({ ...session, ...at })
  assert.ok(parsed && 'sessionId' in parsed)
  assert.equal(parsed.accumulatedActiveMs, 307_400)
  const paused = parseActiveSession({ ...session, status: 'PAUSED', accumulatedAt: null, serverNow: at.serverNow })
  assert.ok(paused && 'sessionId' in paused)
  assert.equal(paused.accumulatedActiveMs, 300_000, '멈춘 세션은 더하지 않음')
  const old = parseActiveSession(session)
  assert.ok(old && 'sessionId' in old)
  assert.equal(old.accumulatedActiveMs, 300_000, '예전 서버(필드 없음)는 그대로')
  const broken = parseActiveSession({ ...session, accumulatedAt: 'x', serverNow: at.serverNow })
  assert.ok(broken && 'sessionId' in broken)
  assert.equal(broken.accumulatedActiveMs, 300_000, '읽을 수 없는 시각은 무시')
  const ahead = parseActiveSession({ ...session, accumulatedAt: at.serverNow, serverNow: at.accumulatedAt })
  assert.ok(ahead && 'sessionId' in ahead)
  assert.equal(ahead.accumulatedActiveMs, 300_000, '거꾸로 된 시각은 빼지 않음')
})

test('긴 집중 시간(12시간) 포맷·진행률 보정과 clearTokens 분석 캐시 초기화를 확인한다', async () => {
  assert.equal(formatDurationLabel(1_500_000), '25분')
  assert.equal(formatDurationLabel(3_600_000), '1시간')
  assert.equal(formatDurationLabel(5_400_000), '1시간 30분')
  assert.equal(formatDurationLabel(43_200_000), '12시간')
  assert.equal(formatClock(43_199_000), '11:59:59')
  assert.equal(progressPercent(500, 0), 0)
  assert.equal(progressPercent(2000, 1000), 100)

  const localStore: Record<string, unknown> = {}
  const removedLocal: string[] = []
  const removedSession: string[] = []
  const prevChrome = globalThis.chrome
  ;(globalThis as unknown as { chrome: unknown }).chrome = {
    storage: {
      local: {
        get: async (keys: string | string[]) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in localStore).map((k) => [k, localStore[k]])),
        set: async (entries: Record<string, unknown>) => { Object.assign(localStore, entries) },
        remove: async (keys: string | string[]) => {
          for (const key of (Array.isArray(keys) ? keys : [keys])) {
            removedLocal.push(key)
            delete localStore[key]
          }
        },
      },
      session: {
        setAccessLevel: async () => {},
        set: async () => {},
        remove: async (keys: string | string[]) => { removedSession.push(...(Array.isArray(keys) ? keys : [keys])) },
      },
    },
  }
  try {
    await saveTokens({ accessToken: 'a-1', refreshToken: 'r-1', accessTokenExpiresAt: '2026-12-10T00:00:00Z', deviceId: 'dev-1' })
    const markerA = await getCacheSessionMarker()
    assert.ok(markerA?.startsWith('link:'))

    await saveTokens({ accessToken: 'a-2', refreshToken: 'r-2', accessTokenExpiresAt: '2026-12-10T00:00:00Z', deviceId: 'dev-1' })
    const markerB = await getCacheSessionMarker()
    assert.ok(markerB?.startsWith('link:'))
    assert.notEqual(markerB, markerA)

    await clearTokens()
    assert.equal(await getCacheSessionMarker(), null)
    assert.deepEqual(removedLocal, [
      'focuson.auth.refreshToken',
      'focuson.deviceId',
      'focuson.auth.linkSessionId',
      'focuson.analysis.excludedDomains',
    ])
    assert.deepEqual(removedSession, ['focuson.auth.access', 'focuson.analysis.tracking'])
  } finally {
    ;(globalThis as unknown as { chrome: unknown }).chrome = prevChrome
  }
})

test('goals[]가 있으면 첫 목표 교체와 추가 목표를 반영하고, 비었을 때만 goalTextSnapshot으로 돌아간다', () => {
  const base = { sessionId: 's', status: 'RUNNING', goalTextSnapshot: '시작 목표', targetDurationMs: 60_000, accumulatedActiveMs: 0 }
  const replaced = parseActiveSession({ ...base, goals: [{ goalId: '1', goalText: '교체된 목표' }, { goalId: '2', goalText: '둘째' }, { goalId: '3', goalText: '셋째' }] })
  assert.ok(replaced && 'goals' in replaced)
  assert.deepEqual(replaced.goals, ['교체된 목표', '둘째', '셋째'])
  assert.equal(replaced.goalText, '교체된 목표')
  for (const goals of [[], undefined, 'x']) {
    const fallback = parseActiveSession({ ...base, goals })
    assert.ok(fallback && 'goals' in fallback)
    assert.deepEqual(fallback.goals, ['시작 목표'])
  }
})

test('서버 시계가 기기보다 느려도(기기가 빨라도) 만료를 기기 시계로 옮겨 저장해 매 요청 갱신하지 않는다', async () => {
  // 기기 시계가 서버보다 20분 빠르다. 서버 기준 15분 뒤 만료는 기기 기준 35분 뒤다.
  const serverNow = NOW - 20 * 60_000
  const expired = { accessToken: 'a-1', expiresAt: new Date(NOW - 1).toISOString() }
  const { client, store, calls } = setup([
    () => new Response(JSON.stringify({ data: { accessToken: 'a-2', refreshToken: 'r-2', accessTokenExpiresAt: new Date(serverNow + 15 * 60_000).toISOString() } }), { status: 200, headers: { Date: new Date(serverNow).toUTCString() } }),
    () => json(200, { data: { sessionId: 's', status: 'RUNNING', goalTextSnapshot: 'g', targetDurationMs: 1, accumulatedActiveMs: 0 } }),
    () => json(200, { data: { sessionId: 's', status: 'RUNNING', goalTextSnapshot: 'g', targetDurationMs: 1, accumulatedActiveMs: 0 } }),
  ], expired)
  await client.authorized('/a', 'GET', 200, parseActiveSession)
  await client.authorized('/a', 'GET', 200, parseActiveSession)
  assert.equal(calls.filter((call) => call.url.endsWith('/auth/refresh')).length, 1)
  assert.ok(Date.parse(store.access!.expiresAt) > NOW + 14 * 60_000)
})
