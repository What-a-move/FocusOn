const assert = require('node:assert/strict')
const test = require('node:test')
const { AuthService } = require('../../dist-electron/main/auth-service.cjs')
const { AuthSessionStore } = require('../../dist-electron/main/auth-ipc.cjs')
const { OnboardingService } = require('../../dist-electron/main/onboarding-service.cjs')
const { parseReadiness, isValidDomainList, isValidConsentList, isValidNickname } = require('../../dist-electron/shared/onboarding-contract.cjs')

const future = () => new Date(Date.now() + 15 * 60 * 1000).toISOString()
const identity = { user: { userId: 'user-1', nickname: null }, device: { deviceId: 'desktop-1', deviceType: 'DESKTOP' }, onboardingStatus: 'INCOMPLETE' }
const readiness = { onboardingStatus: 'INCOMPLETE', currentStep: 'EXTENSION', steps: { profileCompleted: true, extensionLinked: false, screenAnalysisReady: false, requiredConsentsCompleted: false, analysisExcludedDomainsStepCompleted: false } }
const readyForTelemetry = { ...readiness, steps: { ...readiness.steps, screenAnalysisReady: true, requiredConsentsCompleted: true } }

function vault(initial) {
  let saved = initial
  return { read: async () => saved, write: async (token) => { saved = token }, clear: async () => { saved = null } }
}

// 실제 AuthApiClient.call 대신 경로별 응답을 돌려주는 가짜 API. 호출 기록으로 순서·헤더·토큰을 확인한다.
function signedIn(routes) {
  const calls = []
  let refreshCount = 0
  const api = {
    refresh: async () => { refreshCount += 1; return { success: true, data: { accessToken: `access-${refreshCount}`, refreshToken: `refresh-${refreshCount}`, accessTokenExpiresAt: future() } } },
    me: async () => ({ success: true, data: identity }),
    call: async (path, method, status, parse, body, token, headers) => {
      calls.push({ path, method, body, token, headers })
      const reply = routes[`${method} ${path}`]
      const result = typeof reply === 'function' ? reply(calls) : reply
      if (!result) return { success: false, error: { code: 'SERVICE_UNAVAILABLE', retryable: false } }
      if (!result.success) return result
      const data = parse(result.data)
      return data ? { success: true, data } : { success: false, error: { code: 'SERVICE_UNAVAILABLE', retryable: false } }
    },
  }
  const store = new AuthSessionStore(() => {})
  const waits = []
  const auth = new AuthService(store, api, vault('saved-refresh'), async () => { throw new Error('unused') }, async (ms) => { waits.push(ms) })
  return { auth, store, calls, waits, refreshes: () => refreshCount }
}

test('만료 응답을 받으면 refresh를 한 번만 하고 원 요청을 한 번만 다시 보낸다', async () => {
  let attempts = 0
  const { auth, calls, refreshes } = signedIn({
    'GET /api/v1/users/me/onboarding-readiness': () => (++attempts === 1 ? { success: false, error: { code: 'AUTH_ACCESS_TOKEN_EXPIRED', retryable: true } } : { success: true, data: readiness }),
  })
  await auth.restore()
  const result = await auth.authorizedRequest({ path: '/api/v1/users/me/onboarding-readiness', method: 'GET', expectedStatus: 200, parse: parseReadiness })
  assert.equal(result.success, true)
  assert.equal(refreshes(), 2) // 앱 시작 복구 1회 + 만료 뒤 1회
  assert.deepEqual(calls.map((call) => call.token), ['access-1', 'access-2'])
})

test('다시 보낸 요청도 만료면 더 반복하지 않고 오류를 돌려준다', async () => {
  const { auth, calls } = signedIn({
    'GET /api/v1/users/me/onboarding-readiness': { success: false, error: { code: 'AUTH_ACCESS_TOKEN_EXPIRED', retryable: true } },
  })
  await auth.restore()
  const result = await auth.authorizedRequest({ path: '/api/v1/users/me/onboarding-readiness', method: 'GET', expectedStatus: 200, parse: parseReadiness })
  assert.equal(result.success, false)
  assert.equal(calls.length, 2)
})

test('refresh가 재로그인 오류면 로그아웃 상태로 바뀐다', async () => {
  const { auth, store } = signedIn({ 'GET /x': { success: false, error: { code: 'AUTH_ACCESS_TOKEN_EXPIRED', retryable: true } } })
  await auth.restore()
  auth['api'].refresh = async () => ({ success: false, error: { code: 'AUTH_RELOGIN_REQUIRED', retryable: false } })
  const result = await auth.authorizedRequest({ path: '/x', method: 'GET', expectedStatus: 200, parse: () => ({}) })
  assert.equal(result.success, false)
  assert.equal(store.getSnapshot().status, 'SIGNED_OUT')
})

test('이어하기 조회는 Main이 확인한 화면 기록 상태를 먼저 저장하고, 완료면 화면 상태도 완료로 바꾼다', async () => {
  const done = { ...readiness, onboardingStatus: 'COMPLETED', currentStep: 'COMPLETED' }
  const { auth, store, calls } = signedIn({
    'PUT /api/v1/users/me/onboarding-readiness': { success: true, data: {} },
    'GET /api/v1/users/me/onboarding-readiness': { success: true, data: done },
  })
  await auth.restore()
  const result = await new OnboardingService(auth, () => true).getReadiness()
  assert.equal(result.success, true)
  assert.deepEqual(calls.map((call) => `${call.method} ${call.path}`), ['PUT /api/v1/users/me/onboarding-readiness', 'GET /api/v1/users/me/onboarding-readiness'])
  assert.deepEqual(calls[0].body, { screenAnalysisReady: true })
  assert.equal(store.getSnapshot().onboardingStatus, 'COMPLETED')
})

test('제외 사이트는 X-Device-Id와 함께 전체 교체로 저장한 뒤에만 완료 marker를 보낸다', async () => {
  const { auth, calls } = signedIn({
    'PUT /api/v1/users/me/analysis-excluded-domains': { success: true, data: { domains: [] } },
    'PUT /api/v1/users/me/onboarding-readiness': { success: true, data: {} },
  })
  await auth.restore()
  const result = await new OnboardingService(auth, () => false).saveExcludedDomains([])
  assert.equal(result.success, true)
  const { 'X-Trace-Id': traceId, ...headers } = calls[0].headers
  assert.deepEqual(headers, { 'X-Device-Id': 'desktop-1' })
  assert.match(traceId, /^[0-9a-f-]{36}$/)
  assert.deepEqual(calls[0].body, { domains: [] })
  assert.deepEqual(calls[1].body, { analysisExcludedDomainsStepCompleted: true })
})

test('제외 사이트 저장이 실패하면 완료 marker를 보내지 않는다', async () => {
  const { auth, calls } = signedIn({ 'PUT /api/v1/users/me/analysis-excluded-domains': { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } } })
  await auth.restore()
  const result = await new OnboardingService(auth, () => false).saveExcludedDomains(['youtube.com'])
  assert.equal(result.success, false)
  assert.equal(calls.length, 1)
})

test('권한·동의 단계는 표시한 문구 버전으로 필수 3개와 카메라 동의를 항목별로 저장하고 화면 기록 상태를 기록한다', async () => {
  const { auth, calls } = signedIn({
    'GET /api/v1/users/me/consents': { success: true, data: { currentVersion: '2026-12-19', consents: [] } },
    'PUT /api/v1/users/me/consents/TERMS_OF_SERVICE': { success: true, data: {} },
    'PUT /api/v1/users/me/consents/PRIVACY_POLICY': { success: true, data: {} },
    'PUT /api/v1/users/me/consents/SCREEN_ANALYSIS': { success: true, data: {} },
    'PUT /api/v1/users/me/consents/CAMERA_ANALYSIS': { success: true, data: {} },
    'PUT /api/v1/users/me/onboarding-readiness': { success: true, data: readyForTelemetry },
  })
  await auth.restore()
  let enabled = false
  const service = new OnboardingService(auth, () => true, () => {
    assert.equal(calls.at(-1).path, '/api/v1/users/me/onboarding-readiness')
    enabled = true
  })
  const result = await service.savePermissionsStep(['TERMS_OF_SERVICE', 'PRIVACY_POLICY', 'SCREEN_ANALYSIS'], false)
  assert.equal(result.success, true)
  assert.equal(enabled, true)
  assert.equal(calls.length, 6)
  assert.equal(calls[0].path, '/api/v1/users/me/consents')
  assert.deepEqual(calls[4].body, { isGranted: false, consentVersion: '2026-12-19', consentSource: 'ONBOARDING' })
  assert.deepEqual(calls[5].body, { screenAnalysisReady: true })
})

test('동의 버전이 다르거나 없으면 온보딩에서 어떤 동의도 저장하지 않는다', async () => {
  for (const currentVersion of ['2026-10-01', undefined]) {
    const { auth, calls } = signedIn({
      'GET /api/v1/users/me/consents': { success: true, data: { currentVersion, consents: [] } },
    })
    await auth.restore()
    const service = new OnboardingService(auth, () => true, () => assert.fail('버전 불일치 상태에서 통계를 켤 수 없다'))
    const result = await service.savePermissionsStep(['TERMS_OF_SERVICE', 'PRIVACY_POLICY', 'SCREEN_ANALYSIS'], false)
    assert.deepEqual(result, { success: false, error: { code: 'LOCAL_CONSENT_VERSION_MISMATCH', retryable: false } })
    assert.deepEqual(calls.map(({ method }) => method), ['GET'])
  }
})

test('개인정보 동의 저장이 실패하면 사용 통계를 켜지 않는다', async () => {
  const { auth } = signedIn({
    'GET /api/v1/users/me/consents': { success: true, data: { currentVersion: '2026-12-19', consents: [] } },
    'PUT /api/v1/users/me/consents/TERMS_OF_SERVICE': { success: true, data: {} },
    'PUT /api/v1/users/me/consents/PRIVACY_POLICY': { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } },
  })
  await auth.restore()
  const service = new OnboardingService(auth, () => true, () => assert.fail('개인정보 동의가 저장되어야 통계를 켠다'))
  const result = await service.savePermissionsStep(['TERMS_OF_SERVICE', 'PRIVACY_POLICY', 'SCREEN_ANALYSIS'], null)
  assert.equal(result.success, false)
})

test('준비 상태 응답에 화면 기록이나 필수 동의가 완료되지 않았으면 통계를 켜지 않는다', async () => {
  for (const missing of ['screenAnalysisReady', 'requiredConsentsCompleted']) {
    const { auth } = signedIn({
      'GET /api/v1/users/me/consents': { success: true, data: { currentVersion: '2026-12-19', consents: [] } },
      'PUT /api/v1/users/me/consents/TERMS_OF_SERVICE': { success: true, data: {} },
      'PUT /api/v1/users/me/consents/PRIVACY_POLICY': { success: true, data: {} },
      'PUT /api/v1/users/me/consents/SCREEN_ANALYSIS': { success: true, data: {} },
      'PUT /api/v1/users/me/onboarding-readiness': {
        success: true, data: { ...readyForTelemetry, steps: { ...readyForTelemetry.steps, [missing]: false } },
      },
    })
    await auth.restore()
    const service = new OnboardingService(auth, () => true, () => assert.fail('필수 준비 상태를 확인해야 한다'))
    const result = await service.savePermissionsStep(['TERMS_OF_SERVICE', 'PRIVACY_POLICY', 'SCREEN_ANALYSIS'], null)
    assert.equal(result.success, true)
  }
})

test('화면 분석 재동의는 기존 필수 동의와 변경하지 않은 카메라 동의를 다시 쓰지 않는다', async () => {
  const version = '2026-12-19'
  const required = ['TERMS_OF_SERVICE', 'PRIVACY_POLICY', 'SCREEN_ANALYSIS']
  const consents = [...required, 'CAMERA_ANALYSIS'].map((consentType) => ({
    consentType,
    consentVersion: consentType === 'CAMERA_ANALYSIS' ? '2026-08-01' : version,
    isGranted: consentType !== 'SCREEN_ANALYSIS',
  }))
  const { auth, calls } = signedIn({
    'GET /api/v1/users/me/consents': { success: true, data: { currentVersion: version, consents } },
    'PUT /api/v1/users/me/consents/SCREEN_ANALYSIS': { success: true, data: {} },
    'PUT /api/v1/users/me/consents/CAMERA_ANALYSIS': { success: true, data: {} },
    'PUT /api/v1/users/me/onboarding-readiness': { success: true, data: readyForTelemetry },
  })
  await auth.restore()
  const service = new OnboardingService(auth, () => true)
  assert.deepEqual(await service.savePermissionsStep(required, null), { success: true, data: { saved: true } })
  assert.deepEqual(calls.slice(1).map(({ path }) => path), [
    '/api/v1/users/me/consents/SCREEN_ANALYSIS',
    '/api/v1/users/me/onboarding-readiness',
  ])
  calls.length = 0
  assert.equal((await service.savePermissionsStep(required, false)).success, true)
  assert.deepEqual(calls.find(({ path }) => path.endsWith('/CAMERA_ANALYSIS')).body,
    { isGranted: false, consentVersion: version, consentSource: 'ONBOARDING' })
})

test('저장 직전 기존 동의를 다시 조회하지 못하면 어떤 동의도 쓰지 않는다', async () => {
  const error = { success: false, error: { code: 'SERVICE_UNAVAILABLE', retryable: false } }
  const { auth, calls } = signedIn({ 'GET /api/v1/users/me/consents': error })
  await auth.restore()
  const result = await new OnboardingService(auth, () => true)
    .savePermissionsStep(['TERMS_OF_SERVICE', 'PRIVACY_POLICY', 'SCREEN_ANALYSIS'], null)
  assert.deepEqual(result, error)
  assert.deepEqual(calls.map(({ method }) => method), ['GET', 'GET', 'GET'])
})

test('닉네임 저장이 성공하면 화면의 닉네임도 서버 값으로 바뀐다', async () => {
  const { auth, store } = signedIn({ 'PUT /api/v1/users/me/profile': { success: true, data: { nickname: '포커스온' } } })
  await auth.restore()
  const result = await new OnboardingService(auth, () => false).saveProfile('포커스온')
  assert.equal(result.success, true)
  assert.equal(store.getSnapshot().user.nickname, '포커스온')
})

test('Main은 Renderer 입력 형식을 다시 검증한다', () => {
  assert.equal(isValidNickname('포커스온'), true)
  assert.equal(isValidNickname('a'), false)
  assert.equal(isValidNickname('포커스 온'), false)
  assert.equal(isValidDomainList(['youtube.com']), true)
  assert.equal(isValidDomainList(['https://youtube.com/watch']), false)
  assert.equal(isValidDomainList(Array.from({ length: 51 }, (_, i) => `site${i}.com`)), false)
  assert.equal(isValidConsentList(['TERMS_OF_SERVICE', 'PRIVACY_POLICY', 'SCREEN_ANALYSIS']), true)
  assert.equal(isValidConsentList(['TERMS_OF_SERVICE', 'TERMS_OF_SERVICE']), false)
  assert.equal(isValidConsentList(['CAMERA_ANALYSIS']), false)
  assert.equal(parseReadiness({ ...readiness, currentStep: 'GOAL' }), null)
})

test('GET은 네트워크 오류·503에서 1초, 3초 간격으로 최대 2번 다시 시도한다', async () => {
  let attempts = 0
  const { auth, waits } = signedIn({
    'GET /api/v1/users/me/onboarding-readiness': () => (++attempts < 3 ? { success: false, error: { code: attempts === 1 ? 'LOCAL_NETWORK_UNAVAILABLE' : 'SERVICE_UNAVAILABLE', retryable: true } } : { success: true, data: readiness }),
  })
  await auth.restore()
  const result = await auth.authorizedRequest({ path: '/api/v1/users/me/onboarding-readiness', method: 'GET', expectedStatus: 200, parse: parseReadiness })
  assert.equal(result.success, true)
  assert.equal(attempts, 3)
  assert.deepEqual(waits, [1000, 3000])
})

test('GET 재시도는 2번까지만 하고 마지막 오류를 돌려준다', async () => {
  const { auth, calls, waits } = signedIn({ 'GET /x': { success: false, error: { code: 'REQUEST_TIMEOUT', retryable: true } } })
  await auth.restore()
  const result = await auth.authorizedRequest({ path: '/x', method: 'GET', expectedStatus: 200, parse: () => ({}) })
  assert.equal(result.success, false)
  assert.equal(calls.length, 3)
  assert.deepEqual(waits, [1000, 3000])
})

test('상태를 바꾸는 PUT과 재시도할 수 없는 오류는 다시 보내지 않는다', async () => {
  const { auth, calls, waits } = signedIn({
    'PUT /api/v1/users/me/profile': { success: false, error: { code: 'SERVICE_UNAVAILABLE', retryable: true } },
    'GET /bad': { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } },
  })
  await auth.restore()
  await auth.authorizedRequest({ path: '/api/v1/users/me/profile', method: 'PUT', expectedStatus: 200, parse: () => ({}), body: { nickname: '포커스' } })
  await auth.authorizedRequest({ path: '/bad', method: 'GET', expectedStatus: 200, parse: () => ({}) })
  assert.equal(calls.length, 2)
  assert.deepEqual(waits, [])
})

test('요청별 헤더는 X-Device-Id와 합쳐지고 Access Token(Authorization)도 함께 보낸다', async () => {
  const { auth, calls } = signedIn({ 'POST /api/v1/sessions': { success: true, data: {} } })
  await auth.restore()
  await auth.authorizedRequest({ path: '/api/v1/sessions', method: 'POST', expectedStatus: 201, parse: (value) => value, body: {}, withDeviceId: true, headers: { 'Idempotency-Key': 'key-1' } })
  const call = calls.find(({ path }) => path === '/api/v1/sessions')
  assert.ok(call.token, 'Authorization Bearer 토큰')
  const { 'X-Trace-Id': traceId, ...headers } = call.headers
  assert.deepEqual(headers, { 'Idempotency-Key': 'key-1', 'X-Device-Id': 'desktop-1' })
  assert.match(traceId, /^[0-9a-f-]{36}$/)
})

test('연결 코드 만료 시각은 서버 남은 초(expiresInSeconds)를 내 시계에 더해 만들고, 없으면 expiresAt을 쓴다', async () => {
  const skewed = '2020-01-01T00:00:00.000Z' // 맥 시계와 크게 어긋난 서버 시각
  let reply = { codeDisplay: 'ABC-123', expiresAt: skewed, maxAttempts: 5, expiresInSeconds: 300 }
  const { auth } = signedIn({ 'POST /api/v1/pairing-codes': () => ({ success: true, data: reply }) })
  await auth.restore()
  const service = new OnboardingService(auth, () => true)
  const before = Date.now()
  const result = await service.issuePairingCode()
  const left = Date.parse(result.data.expiresAt) - before
  assert.ok(left >= 299_000 && left <= 301_000, `남은 시간 ${left}ms`)
  reply = { codeDisplay: 'ABC-123', expiresAt: skewed }
  assert.equal((await service.issuePairingCode()).data.expiresAt, skewed)
})
