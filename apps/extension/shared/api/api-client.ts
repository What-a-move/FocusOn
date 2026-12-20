// Extension 인증 요청 (Desktop AuthService와 같은 규칙, 결정 011).
// - Access Token이 만료되기 30초 전이면 먼저 갱신한다. 서버가 AUTH_ACCESS_TOKEN_EXPIRED를 주면 한 번만 갱신하고 원 요청을 한 번만 다시 보낸다.
// - 갱신은 동시에 여러 번 부르지 않는다(single-flight). Refresh Token은 갱신할 때마다 새 값으로 바뀐다(rotation).
//   팝업과 service worker도 navigator.locks로 한 번에 하나만 갱신한다. 쓴 Refresh Token을 다시 보내면 서버가 재사용으로 보고 연결을 끊는다.
// - 재로그인이 필요하거나 연결이 해제됐으면 로컬 토큰을 지우고 RELINK_REQUIRED로 알린다(새 연결 코드로만 복구).
// - GET은 네트워크·503·504에서 1초 → 3초로 두 번까지 다시 보낸다. POST·DELETE 같은 변경 요청은 자동으로 다시 보내지 않는다.
// [주의] 이 파일은 node --test로 직접 실행하므로 상대 import 없이 필요한 것을 주입받는다.

import type { ErrorClass, Logger } from '../lib/logger'

export type ApiError = { code: string; retryable: boolean }
export type ApiResult<T> = { success: true; data: T } | { success: false; error: ApiError }
export type StoredAccess = { accessToken: string; expiresAt: string }
export type TokenStore = {
  getAccess(): Promise<StoredAccess | null>
  getRefreshToken(): Promise<string | null>
  saveRotation(tokens: { accessToken: string; refreshToken: string; accessTokenExpiresAt: string }): Promise<void>
  clear(): Promise<void>
}
type Method = 'GET' | 'POST' | 'DELETE'
/**
 * body는 JSON으로 보낸다. headers에는 X-Device-Id처럼 API가 요구하는 값만 넣는다.
 * traceId: 로그를 서버와 잇는 X-Trace-Id(없으면 요청마다 새로 만든다, analysis-runs는 clientRunId).
 * logFields: 요청 로그에 함께 남길 값. 로거가 허용 필드만 남기고 제목·본문은 글자 수로 바꾼다.
 */
export type RequestOptions = { body?: object; headers?: Record<string, string>; traceId?: string; logFields?: Record<string, unknown> }
type Lock = <T>(run: () => Promise<T>) => Promise<T>
type Deps = { baseUrl: string | null; store: TokenStore; request?: typeof fetch; sleep?: (ms: number) => Promise<void>; now?: () => number; log?: Logger; uuid?: () => string; lock?: Lock }
type Trace = { traceId: string; fields: Record<string, unknown> }

const EXPIRY_MARGIN_MS = 30_000
// 서버 Date 헤더와 이 기기 시계의 차이(서버 - 기기). 헤더를 읽을 수 없으면 0. (extension-auth.ts와 같은 규칙, 상대 import 금지라 따로 둔다)
const clockOffsetMs = (dateHeader: string | null, localNow: number) => { const server = dateHeader ? Date.parse(dateHeader) : Number.NaN; return Number.isFinite(server) ? server - localNow : 0 }
const toLocalExpiry = (serverIso: string, offsetMs: number) => new Date(Date.parse(serverIso) - offsetMs).toISOString()
const GET_RETRY_DELAYS_MS = [1000, 3000]
const RELINK_CODES = new Set(['AUTH_RELOGIN_REQUIRED', 'AUTH_TOKEN_REUSE_DETECTED', 'LINK_TOKEN_REVOKED'])
const TRANSIENT_CODES = new Set(['LOCAL_NETWORK_UNAVAILABLE', 'SERVICE_UNAVAILABLE', 'REQUEST_TIMEOUT'])
const fail = (code: string, retryable = false): { success: false; error: ApiError } => ({ success: false, error: { code, retryable } })
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
// 같은 확장 안의 팝업·service worker가 함께 쓰는 잠금. navigator.locks가 없는 곳(node 테스트)에서는 잠금 없이 실행한다.
const extensionLock: Lock = (run) => globalThis.navigator?.locks ? globalThis.navigator.locks.request('focuson-refresh', run) : run()

export function createApiClient({ baseUrl, store, request = fetch, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now = Date.now, log = () => {}, uuid = () => crypto.randomUUID(), lock = extensionLock }: Deps) {
  let refreshing: Promise<ApiResult<string>> | null = null

  // 요청 한 번의 OUT·IN·fail을 같은 traceId로 남긴다. analysis-runs는 판정 요청이라 decision.*, 나머지는 api.*.
  async function send(path: string, method: Method, token?: string, body?: object, headers: Record<string, string> = {}, trace: Trace = { traceId: uuid(), fields: {} }): Promise<{ status: number; payload: unknown; date: string | null } | null> {
    const kind = path.endsWith('/analysis-runs') ? 'decision' : 'api'
    const base = { ...trace.fields, traceId: trace.traceId, method, path }
    const started = performance.now()
    const durMs = () => Math.round(performance.now() - started)
    log('INFO', `${kind}.request.out`, base)
    try {
      const response = await request(`${baseUrl}${path}`, {
        method,
        headers: { ...headers, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), 'X-Trace-Id': trace.traceId },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      })
      const payload: unknown = response.status === 204 ? null : await response.json().catch(() => null)
      if (response.status >= 400) {
        const code = errorCode(response.status, payload)
        // 서버가 거절한 응답(4xx)은 정상 흐름에서도 생겨 WARN, 서버 오류는 ERROR로 남긴다.
        log(response.status < 500 ? 'WARN' : 'ERROR', `${kind}.request.fail`, { ...base, status: response.status, code, errorClass: classOf(code, response.status), durMs: durMs() })
      } else {
        // 판정 응답이면 결과값(relation)만 함께 남긴다. 본문의 다른 값은 로거가 버린다.
        const data = isRecord(payload) && isRecord(payload.data) ? payload.data : null
        log('INFO', `${kind}.response.in`, { ...base, status: response.status, relation: data?.relation, durMs: durMs() })
      }
      return { status: response.status, payload, date: response.headers.get('Date') }
    } catch (error) {
      const errorClass: ErrorClass = error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'network'
      log('ERROR', `${kind}.request.fail`, { ...base, code: 'LOCAL_NETWORK_UNAVAILABLE', errorClass, durMs: durMs() })
      return null
    }
  }

  const classOf = (code: string, status: number): ErrorClass =>
    status === 401 || status === 403 ? 'auth' : status === 429 ? 'rate_limit' : code === 'INVALID_RESPONSE' ? 'bad_response' : 'unknown'

  // [주의] 코드 없는 403은 우리 API 응답이 아니라 서버 CORS가 Extension origin을 막은 것이다(Spring 'Invalid CORS request').
  //        네트워크 끊김으로 보이지 않게 따로 구분한다(extension-popup-cors-shown-as-offline-ERROR.md).
  const errorCode = (status: number, payload: unknown) =>
    isRecord(payload) && typeof payload.code === 'string' ? payload.code : status === 403 ? 'ORIGIN_NOT_ALLOWED' : status === 503 ? 'SERVICE_UNAVAILABLE' : status === 504 ? 'REQUEST_TIMEOUT' : 'REQUEST_FAILED'

  async function relink(): Promise<{ success: false; error: ApiError }> {
    // [주의] 갱신이 막힌 토큰을 계속 쓰지 않도록 지운다. 사용자는 Desktop에서 새 연결 코드를 받아야 한다.
    await store.clear().catch(() => {})
    return fail('RELINK_REQUIRED')
  }

  const usable = (saved: StoredAccess | null) => saved !== null && Date.parse(saved.expiresAt) - EXPIRY_MARGIN_MS > now()

  /** stale: 만료됐다고 판단한 Access Token. 잠금을 기다리는 동안 다른 화면이 이미 갱신했으면 그 토큰을 쓴다. */
  function refresh(stale?: string): Promise<ApiResult<string>> {
    refreshing ??= lock(async (): Promise<ApiResult<string>> => {
      const saved = await store.getAccess()
      if (saved && usable(saved) && saved.accessToken !== stale) return { success: true, data: saved.accessToken }
      const refreshToken = await store.getRefreshToken()
      if (!refreshToken) return relink()
      const result = await send('/api/v1/auth/refresh', 'POST', undefined, { refreshToken })
      if (!result) return fail('LOCAL_NETWORK_UNAVAILABLE', true)
      if (result.status !== 200) {
        const code = errorCode(result.status, result.payload)
        return RELINK_CODES.has(code) ? relink() : fail(code, true)
      }
      const data = isRecord(result.payload) ? result.payload.data : null
      if (!isRecord(data) || typeof data.accessToken !== 'string' || typeof data.refreshToken !== 'string' || typeof data.accessTokenExpiresAt !== 'string'
        || !Number.isFinite(Date.parse(data.accessTokenExpiresAt))) return fail('INVALID_RESPONSE')
      // 서버 Date 헤더로 시계 오차를 보정해 저장한다. 안 하면 Mac 시계가 빠를 때 매 요청마다 토큰을 새로 받는다.
      const offset = clockOffsetMs(result.date, now())
      await store.saveRotation({ accessToken: data.accessToken, refreshToken: data.refreshToken, accessTokenExpiresAt: toLocalExpiry(data.accessTokenExpiresAt, offset) })
      return { success: true, data: data.accessToken }
    }).finally(() => { refreshing = null })
    return refreshing
  }

  async function accessToken(): Promise<ApiResult<string>> {
    const saved = await store.getAccess()
    return saved && usable(saved) ? { success: true, data: saved.accessToken } : refresh(saved?.accessToken)
  }

  /** 인증이 필요한 요청. parse가 null을 돌려주면 계약 위반(INVALID_RESPONSE)이다. 204면 parse(null)로 '없음'을 판단한다. */
  function authorized<T>(path: string, method: Method, expected: number, parse: (data: unknown) => T | null, options: RequestOptions = {}): Promise<ApiResult<T>> {
    if (!baseUrl) return Promise.resolve(fail('SERVICE_UNAVAILABLE', false))
    // [주의] chrome.storage가 실패해도 reject하지 않고 결과로 돌려준다. 팝업이 로딩에 멈추지 않게 한다.
    return run(path, method, expected, parse, options).catch(() => fail('LOCAL_STORAGE_UNAVAILABLE', true))
  }

  async function run<T>(path: string, method: Method, expected: number, parse: (data: unknown) => T | null, { body, headers, traceId, logFields = {} }: RequestOptions): Promise<ApiResult<T>> {
    // [주의] 재시도와 토큰 갱신 뒤 재전송은 같은 요청이라 traceId를 바꾸지 않는다.
    const trace: Trace = { traceId: traceId ?? uuid(), fields: logFields }
    const invalid = () => {
      log('ERROR', `${path.endsWith('/analysis-runs') ? 'decision' : 'api'}.request.fail`, { ...trace.fields, traceId: trace.traceId, method, path, code: 'INVALID_RESPONSE', errorClass: 'bad_response' })
      return fail('INVALID_RESPONSE')
    }
    const once = async (token: string): Promise<ApiResult<T> | { expired: true }> => {
      let result = await send(path, method, token, body, headers, trace)
      for (const delay of method === 'GET' ? GET_RETRY_DELAYS_MS : []) {
        const transient = !result || (result.status !== expected && result.status !== 204 && TRANSIENT_CODES.has(errorCode(result.status, result.payload)))
        if (!transient) break
        await sleep(delay)
        result = await send(path, method, token, body, headers, trace)
      }
      if (!result) return fail('LOCAL_NETWORK_UNAVAILABLE', true)
      if (result.status === 204) { const data = parse(null); return data === null ? invalid() : { success: true, data } }
      if (result.status !== expected) {
        const code = errorCode(result.status, result.payload)
        if (code === 'AUTH_ACCESS_TOKEN_EXPIRED') return { expired: true }
        return RELINK_CODES.has(code) ? relink() : fail(code, TRANSIENT_CODES.has(code))
      }
      const data = parse(isRecord(result.payload) ? result.payload.data : null)
      return data === null ? invalid() : { success: true, data }
    }

    const token = await accessToken()
    if (!token.success) return token
    const first = await once(token.data)
    if (!('expired' in first)) return first
    const renewed = await refresh(token.data)
    if (!renewed.success) return renewed
    const second = await once(renewed.data)
    return 'expired' in second ? fail('AUTH_ACCESS_TOKEN_EXPIRED', true) : second
  }

  return { authorized }
}
