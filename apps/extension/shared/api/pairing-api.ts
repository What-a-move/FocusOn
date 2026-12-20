import { clearTokens, clockOffsetMs, getInstallationId, saveTokens, storage, toLocalExpiry, type TokenPair } from './extension-auth'
import { chromeLogStore, createLogger, errorClassOf } from '../lib/logger'

const log = createLogger('popup', chromeLogStore, { echo: process.env.NODE_ENV !== 'production' })

export type PairingError = { code: string; retryAfterSeconds?: number; remainingAttempts?: number }
export type PairingResult = { success: true } | { success: false; error: PairingError }

// Backend origin은 빌드할 때 NEXT_PUBLIC_FOCUSON_API_BASE_URL로 넣는다. HTTPS 또는 로컬 개발 loopback HTTP만 허용한다.
export function resolveApiBase(value: string | undefined): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost'
    if ((url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) || url.username || url.password || url.search || url.hash || url.pathname !== '/') return null
    return url.origin
  } catch {
    return null
  }
}

function parseTokens(payload: unknown, offsetMs = 0): TokenPair | null {
  const data = typeof payload === 'object' && payload !== null ? (payload as { data?: unknown }).data : null
  if (typeof data !== 'object' || data === null) return null
  // 계약(2026-10-22): data = { accessToken, refreshToken, accessTokenExpiresAt, device: { deviceId, deviceType } }
  const { accessToken, refreshToken, accessTokenExpiresAt, device } = data as Record<string, unknown>
  const deviceId = typeof device === 'object' && device !== null ? (device as { deviceId?: unknown }).deviceId : undefined
  if (typeof accessToken !== 'string' || !accessToken || typeof refreshToken !== 'string' || !refreshToken || typeof accessTokenExpiresAt !== 'string' || typeof deviceId !== 'string' || !deviceId) return null
  const expiresAt = Date.parse(accessTokenExpiresAt)
  // 서버 시계 기준으로 만료를 판단한다. Mac 시계가 서버보다 빨라도 유효한 201을 거절하지 않는다.
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() + offsetMs) return null
  return { accessToken, refreshToken, accessTokenExpiresAt: toLocalExpiry(accessTokenExpiresAt, offsetMs), deviceId }
}

const fail = (code: string, retryAfterSeconds?: number, remainingAttempts?: number): PairingResult => ({ success: false, error: { code, retryAfterSeconds, remainingAttempts } })

// POST /api/v1/extension-pairings: { pairingCode: "ABC123", installationId } → 201 Extension 전용 토큰
export async function submitPairing(codeDisplay: string, baseUrl = resolveApiBase(process.env.NEXT_PUBLIC_FOCUSON_API_BASE_URL), request: typeof fetch = fetch): Promise<PairingResult> {
  if (!storage()) return fail('EXTENSION_CONTEXT_REQUIRED')
  if (!baseUrl) return fail('SERVICE_UNAVAILABLE')
  const pairingCode = codeDisplay.replace('-', '')
  if (!/^[A-Z0-9]{6}$/u.test(pairingCode)) return fail('LINK_001_INVALID_FORMAT')

  // 연결 코드 요청도 다른 요청과 같은 형식으로 남긴다. 연결 코드 값은 남기지 않는다.
  const trace = { traceId: crypto.randomUUID(), method: 'POST', path: '/api/v1/extension-pairings' }
  const started = performance.now()
  const durMs = () => Math.round(performance.now() - started)
  log('INFO', 'api.request.out', trace)
  let response: Response
  try {
    response = await request(`${baseUrl}/api/v1/extension-pairings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Trace-Id': trace.traceId },
      body: JSON.stringify({ pairingCode, installationId: await getInstallationId() }),
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    })
  } catch (error) {
    log('ERROR', 'api.request.fail', { ...trace, code: 'LOCAL_NETWORK_UNAVAILABLE', errorClass: error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'network', durMs: durMs() })
    return fail('LOCAL_NETWORK_UNAVAILABLE')
  }

  let payload: unknown = null
  try { payload = await response.json() } catch { /* 본문 없음 */ }

  if (response.status !== 201) {
    const code = typeof payload === 'object' && payload !== null && typeof (payload as { code?: unknown }).code === 'string'
      ? (payload as { code: string }).code
      : response.status === 429 ? 'TOO_MANY_REQUESTS' : response.status === 403 ? 'ORIGIN_NOT_ALLOWED' : 'SERVICE_UNAVAILABLE'
    const retryAfter = Number(response.headers.get('Retry-After'))
    const details = typeof payload === 'object' && payload !== null ? (payload as { details?: { remainingAttempts?: unknown } }).details : undefined
    const remaining = typeof details?.remainingAttempts === 'number' && details.remainingAttempts >= 0 ? details.remainingAttempts : undefined
    log(response.status < 500 ? 'WARN' : 'ERROR', 'api.request.fail', { ...trace, status: response.status, code, errorClass: errorClassOf(code, response.status), durMs: durMs() })
    return fail(code, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined, remaining)
  }

  const tokens = parseTokens(payload, clockOffsetMs(response.headers.get('Date')))
  if (!tokens) {
    log('ERROR', 'api.request.fail', { ...trace, status: response.status, code: 'INVALID_RESPONSE', errorClass: 'bad_response', durMs: durMs() })
    return fail('SERVICE_UNAVAILABLE')
  }
  log('INFO', 'api.response.in', { ...trace, status: response.status, durMs: durMs() })
  try {
    await saveTokens(tokens)
  } catch {
    // [주의] 저장하지 못하면 연결 완료로 표시하지 않는다. 일부만 저장된 토큰은 지운다.
    await clearTokens().catch(() => {})
    return fail('STORAGE_UNAVAILABLE')
  }
  return { success: true }
}

export type PairingNotice = { title: string; lines: string[] }

function waitText(seconds: number): string {
  if (seconds < 60) return `${Math.ceil(seconds)}초`
  return `약 ${Math.ceil(seconds / 60)}분`
}

export function describePairingError(error: PairingError): PairingNotice {
  switch (error.code) {
    case 'LINK_001_INVALID_FORMAT': return { title: '코드 형식이 맞지 않아요.', lines: ['ABC-123 형식으로 입력해 주세요.'] }
    case 'LINK_002_EXPIRED': return { title: '코드 시간이 지났어요.', lines: ['코드는 5분 동안만 쓸 수 있어요.', '데스크톱 앱에서 새 코드를 받아 입력해 주세요.'] }
    case 'LINK_003_ALREADY_USED': return { title: '이미 사용한 코드예요.', lines: ['코드는 한 번만 쓸 수 있어요.', '데스크톱 앱에서 새 코드를 받아 주세요.'] }
    case 'LINK_004_ATTEMPTS_EXCEEDED': return { title: '이 코드는 더 이상 쓸 수 없어요.', lines: ['3번 틀려서 코드가 잠겼어요.', error.retryAfterSeconds ? `${waitText(error.retryAfterSeconds)} 뒤에 다시 시도해 주세요.` : '잠시 뒤에 다시 시도해 주세요.', '새 코드를 받아도 대기 시간 동안은 잠겨 있어요.'] }
    case 'LINK_007_INSTALLATION_ALREADY_LINKED': return { title: '이미 다른 계정에 연결된 Chrome입니다.', lines: ['기존 연결을 먼저 해제해 주세요.'] }
    case 'LINK_005_CANCELLED': return { title: '취소된 코드예요.', lines: ['데스크톱 앱에서 새 코드를 받아 주세요.'] }
    case 'TOO_MANY_REQUESTS': return { title: '입력이 너무 잦았어요.', lines: [error.retryAfterSeconds ? `${error.retryAfterSeconds}초 뒤에 다시 입력해 주세요.` : '잠시 후 다시 입력해 주세요.'] }
    case 'LOCAL_NETWORK_UNAVAILABLE': return { title: '서버에 연결할 수 없어요.', lines: ['인터넷 연결을 확인해 주세요.'] }
    case 'ORIGIN_NOT_ALLOWED': return { title: '서버가 이 확장 프로그램의 요청을 막았어요.', lines: ['서버의 허용 주소 설정을 확인해 주세요.', '오류 코드 ORIGIN_NOT_ALLOWED'] }
    case 'EXTENSION_CONTEXT_REQUIRED': return { title: 'Chrome 확장 프로그램에서 열어 주세요.', lines: ['Chrome 오른쪽 위의 FocusOn 아이콘을 눌러 연결해 주세요.'] }
    case 'STORAGE_UNAVAILABLE': return { title: '연결 정보를 저장하지 못했어요.', lines: ['Chrome을 다시 연 뒤 새 코드로 연결해 주세요.'] }
    case 'SERVICE_UNAVAILABLE': return { title: '연결하지 못했어요.', lines: ['잠시 후 다시 시도해 주세요.'] }
    case 'LINK_006_CODE_MISMATCH': return { title: '코드가 맞지 않아요.', lines: ['글자를 다시 확인해 주세요.', ...(error.remainingAttempts !== undefined ? [`${error.remainingAttempts}번 더 시도할 수 있어요.`] : [])] }
    default: return { title: '연결하지 못했어요.', lines: ['잠시 후 다시 시도해 주세요.'] }
  }
}
