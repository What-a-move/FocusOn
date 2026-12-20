const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { SettingsService, ThemePreference } = require('../../dist-electron/main/settings-ipc.cjs')
const { parseFocusSettings, isFocusSettingsInput } = require('../../dist-electron/shared/session-contract.cjs')

const settings = { interventionLevel: 'GENTLE', notificationChannels: ['MOLE_UI'], cameraAnalysisEnabled: false, breakSuggestionEnabled: true }

test('집중 설정은 휴식 제안까지 4개 값이 있어야 통과한다', () => {
  assert.deepEqual(parseFocusSettings(settings), settings)
  assert.equal(parseFocusSettings({ ...settings, breakSuggestionEnabled: undefined }), null)
  assert.equal(parseFocusSettings({ ...settings, notificationChannels: [] }), null)
  assert.equal(parseFocusSettings({ ...settings, notificationChannels: ['MOLE_UI', 'MOLE_UI'] }), null)
})

test('저장 입력은 4개 필드만 받는다', () => {
  assert.equal(isFocusSettingsInput(settings), true)
  assert.equal(isFocusSettingsInput({ ...settings, extra: 1 }), false)
  assert.equal(isFocusSettingsInput({ ...settings, interventionLevel: 'LOUD' }), false)
})

test('집중 설정은 전체 객체 PUT, 제외 사이트는 X-Device-Id를 붙인 GET·PUT으로 보내고 readiness는 건드리지 않는다', async () => {
  const requests = []
  const service = new SettingsService({
    authorizedRequest: async (request) => {
      requests.push(request)
      return { success: true, data: request.parse(request.path.endsWith('focus-settings') ? request.body : { domains: request.body?.domains ?? ['youtube.com'] }) }
    },
  })
  assert.deepEqual(await service.saveFocusSettings(settings), { success: true, data: settings })
  assert.deepEqual(await service.getExcludedDomains(), { success: true, data: { domains: ['youtube.com'] } })
  assert.deepEqual(await service.saveExcludedDomains([]), { success: true, data: { domains: [] } })
  assert.deepEqual(requests.map(({ path, method, body, withDeviceId }) => ({ path, method, body, withDeviceId })), [
    { path: '/api/v1/users/me/focus-settings', method: 'PUT', body: settings, withDeviceId: undefined },
    { path: '/api/v1/users/me/analysis-excluded-domains', method: 'GET', body: undefined, withDeviceId: true },
    { path: '/api/v1/users/me/analysis-excluded-domains', method: 'PUT', body: { domains: [] }, withDeviceId: true },
  ])
})

test('서버가 이상한 도메인 목록을 돌려주면 성공으로 보지 않는다', async () => {
  let parse
  const service = new SettingsService({ authorizedRequest: async (request) => { parse = request.parse; return { success: false, error: { code: 'X', retryable: false } } } })
  await service.getExcludedDomains()
  // parse가 null이면 authorizedRequest가 응답 형식 오류로 처리한다.
  assert.equal(parse({ domains: ['not a domain'] }), null)
  assert.equal(parse({ domains: 'youtube.com' }), null)
  assert.deepEqual(parse({ domains: ['youtube.com'] }), { domains: ['youtube.com'] })
})

test('화면 모드는 이 기기에 저장하고, 없거나 깨진 파일이면 macOS 설정을 따른다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focuson-theme-'))
  const file = path.join(dir, 'preferences.json')
  const preference = new ThemePreference(file)
  assert.equal(preference.read(), 'system')
  preference.write('dark')
  assert.equal(new ThemePreference(file).read(), 'dark')
  fs.writeFileSync(file, '{broken')
  assert.equal(preference.read(), 'system')
  fs.writeFileSync(file, JSON.stringify({ theme: 'sepia' }))
  assert.equal(preference.read(), 'system')
  fs.rmSync(dir, { recursive: true })
})

function accountFixture(routes, onTelemetryConsentChanged) {
  const requests = []
  const statuses = []
  const service = new SettingsService({
    currentDeviceId: () => '10',
    updateOnboardingStatus: (status) => statuses.push(status),
    authorizedRequest: async (request) => {
      requests.push(request)
      const reply = routes[`${request.method} ${request.path}`]
      const raw = typeof reply === 'function' ? await reply(request) : reply
      if (raw && raw.fail) return { success: false, error: { code: raw.fail, retryable: false } }
      const data = request.parse(raw)
      return data ? { success: true, data } : { success: false, error: { code: 'INVALID_RESPONSE', retryable: false } }
    },
  }, undefined, onTelemetryConsentChanged)
  return { service, requests, statuses }
}

const consents = (screen) => ({ currentVersion: '2026-12-19', consents: [
  { consentType: 'TERMS_OF_SERVICE', isGranted: true, consentVersion: '2026-12-19', grantedAt: '2026-10-30T10:00:00Z', withdrawnAt: null },
  { consentType: 'SCREEN_ANALYSIS', isGranted: screen, consentVersion: '2026-12-19', grantedAt: '2026-10-30T10:00:00Z', withdrawnAt: screen ? null : '2026-11-02T01:00:00Z' },
] })

test('화면 분석 동의 철회는 서버 현재 버전으로 PUT하고 온보딩 상태를 다시 읽어 반영한다', async () => {
  let granted = true
  let telemetryDisabled = false
  const { service, requests, statuses } = accountFixture({
    'GET /api/v1/users/me/consents': () => ({ ...consents(granted), currentVersion: '2026-10-01' }),
    'PUT /api/v1/users/me/consents/SCREEN_ANALYSIS': (request) => { granted = request.body.isGranted; return { consentType: 'SCREEN_ANALYSIS' } },
    'GET /api/v1/users/me/onboarding-readiness': () => {
      assert.equal(telemetryDisabled, true)
      return { onboardingStatus: 'INCOMPLETE', currentStep: 'PERMISSIONS_AND_CONSENTS', steps: { profileCompleted: true, extensionLinked: true, screenAnalysisReady: true, requiredConsentsCompleted: false, analysisExcludedDomainsStepCompleted: true } }
    },
  }, (enabled) => {
    assert.equal(enabled, false)
    assert.equal(granted, false)
    telemetryDisabled = true
  })
  const result = await service.setScreenConsent(false)
  assert.equal(result.data.items.find((item) => item.type === 'SCREEN_ANALYSIS').granted, false)
  assert.deepEqual(requests.find((r) => r.method === 'PUT').body, { isGranted: false, consentVersion: '2026-10-01', consentSource: 'DESKTOP_SETTINGS' })
  assert.deepEqual(statuses, ['INCOMPLETE'])
  assert.equal(telemetryDisabled, true)
})

test('서버가 동의 철회를 거절하면 완료 콜백을 호출하지 않는다', async () => {
  const { service } = accountFixture({
    'GET /api/v1/users/me/consents': consents(true),
    'PUT /api/v1/users/me/consents/SCREEN_ANALYSIS': { fail: 'SERVICE_UNAVAILABLE' },
  }, () => assert.fail('철회가 저장된 뒤에만 전송을 멈춰야 한다'))
  assert.equal((await service.setScreenConsent(false)).success, false)
})

test('재동의 시 현재 버전 필수 동의와 화면 준비 상태가 확인된 경우에만 통계를 켠다', async () => {
  for (const { privacyVersion, screenReady, enabled } of [
    { privacyVersion: '2026-12-19', screenReady: true, enabled: true },
    { privacyVersion: '2026-12-05', screenReady: true, enabled: false },
    { privacyVersion: '2026-12-19', screenReady: false, enabled: false },
    { privacyVersion: '2026-12-19', screenReady: null, enabled: false },
  ]) {
    let granted = false
    const choices = []
    const { service } = accountFixture({
      'GET /api/v1/users/me/consents': () => {
        const current = consents(granted)
        current.consents.push({ consentType: 'PRIVACY_POLICY', isGranted: true, consentVersion: privacyVersion })
        return current
      },
      'PUT /api/v1/users/me/consents/SCREEN_ANALYSIS': () => {
        granted = true
        return { consentType: 'SCREEN_ANALYSIS' }
      },
      'GET /api/v1/users/me/onboarding-readiness': screenReady === null ? { fail: 'SERVICE_UNAVAILABLE' } : {
        onboardingStatus: 'COMPLETED',
        currentStep: 'COMPLETED',
        steps: { profileCompleted: true, extensionLinked: true, screenAnalysisReady: screenReady, requiredConsentsCompleted: true, analysisExcludedDomainsStepCompleted: true },
      },
    }, (value) => choices.push(value))

    assert.equal((await service.setScreenConsent(true)).success, true)
    assert.deepEqual(choices, enabled ? [true] : [])
  }
})

test('재동의 조회가 늦게 돌아와도 이후 철회로 꺼진 통계를 다시 켜지 않는다', async () => {
  let granted = false
  let delayNextRead = false
  let finishRead
  let notifyReadStarted
  const readStarted = new Promise((resolve) => { notifyReadStarted = resolve })
  const choices = []
  const { service } = accountFixture({
    'GET /api/v1/users/me/consents': () => {
      const current = consents(granted)
      current.consents.push({ consentType: 'PRIVACY_POLICY', isGranted: true, consentVersion: '2026-12-19' })
      if (!delayNextRead) return current
      delayNextRead = false
      return new Promise((resolve) => {
        finishRead = () => resolve(current)
        notifyReadStarted()
      })
    },
    'PUT /api/v1/users/me/consents/SCREEN_ANALYSIS': (request) => {
      granted = request.body.isGranted
      delayNextRead = granted
      return { consentType: 'SCREEN_ANALYSIS' }
    },
    'GET /api/v1/users/me/onboarding-readiness': {
      onboardingStatus: 'COMPLETED',
      currentStep: 'COMPLETED',
      steps: { profileCompleted: true, extensionLinked: true, screenAnalysisReady: true, requiredConsentsCompleted: true, analysisExcludedDomainsStepCompleted: true },
    },
  }, (enabled) => choices.push(enabled))

  const grant = service.setScreenConsent(true)
  await readStarted
  assert.equal((await service.setScreenConsent(false)).success, true)
  finishRead()
  assert.equal((await grant).success, true)
  assert.deepEqual(choices, [false])
})

test('설정에서 표시한 화면 분석 동의 버전이 서버와 다르면 재동의를 저장하지 않는다', async () => {
  const { service, requests } = accountFixture({
    'GET /api/v1/users/me/consents': { ...consents(false), currentVersion: '2026-10-01' },
  })
  assert.deepEqual(await service.setScreenConsent(true), { success: false, error: { code: 'LOCAL_CONSENT_VERSION_MISMATCH', retryable: false } })
  assert.deepEqual(requests.map(({ method }) => method), ['GET'])
})

test('기기 목록에서 이 Desktop에 연결된 Extension만 고르고, 다른 기기는 해제하지 않는다', async () => {
  let linked = true
  const { service, requests } = accountFixture({
    'GET /api/v1/devices': () => ({ devices: [
      { deviceId: '10', type: 'DESKTOP', name: 'Mac', lastUsedAt: null, linkedDesktopDeviceId: null },
      { deviceId: '21', type: 'EXTENSION', name: 'Chrome', lastUsedAt: null, linkedDesktopDeviceId: '99' },
      ...(linked ? [{ deviceId: '22', type: 'EXTENSION', name: 'Chrome', lastUsedAt: '2026-11-02T01:00:00Z', linkedDesktopDeviceId: '10' }] : []),
    ] }),
    'DELETE /api/v1/extension-pairings/22': () => { linked = false; return null },
    'GET /api/v1/users/me/onboarding-readiness': { fail: 'SERVICE_UNAVAILABLE' },
  })
  assert.equal((await service.getDevices()).data.extension.deviceId, '22')
  assert.equal((await service.unlinkExtension('21')).error.code, 'DEVICE_NOT_FOUND')
  assert.equal(requests.some((r) => r.method === 'DELETE' && r.path.endsWith('/21')), false)
  const after = await service.unlinkExtension('22')
  assert.deepEqual(after, { success: true, data: { extension: null } }, 'readiness 조회가 실패해도 해제 결과는 돌려준다')
})

test('동의 저장·연결 해제가 끝났으면 다시 읽기가 실패해도 성공으로 돌려준다', async () => {
  let reads = 0
  const { service } = accountFixture({
    'GET /api/v1/users/me/consents': () => (++reads === 1 ? consents(true) : { fail: 'SERVICE_UNAVAILABLE' }),
    'PUT /api/v1/users/me/consents/SCREEN_ANALYSIS': { consentType: 'SCREEN_ANALYSIS' },
    'GET /api/v1/users/me/onboarding-readiness': { fail: 'SERVICE_UNAVAILABLE' },
  })
  const result = await service.setScreenConsent(false)
  assert.equal(result.success, true)
  assert.equal(result.data.items.find((item) => item.type === 'SCREEN_ANALYSIS').granted, false)

  let listed = 0
  const devices = accountFixture({
    'GET /api/v1/devices': () => (++listed === 1 ? { devices: [{ deviceId: '22', type: 'EXTENSION', name: 'Chrome', lastUsedAt: null, linkedDesktopDeviceId: '10' }] } : { fail: 'SERVICE_UNAVAILABLE' }),
    'DELETE /api/v1/extension-pairings/22': null,
    'GET /api/v1/users/me/onboarding-readiness': { fail: 'SERVICE_UNAVAILABLE' },
  })
  assert.deepEqual(await devices.service.unlinkExtension('22'), { success: true, data: { extension: null } })
})

test('표시한 카메라 동의 버전이 서버와 다르면 켜기는 저장하지 않고, 끄기는 막지 않는다', async () => {
  const stale = { ...consents(false), currentVersion: '2026-10-01' }
  const on = accountFixture({ 'GET /api/v1/users/me/consents': stale })
  assert.deepEqual(await on.service.setCameraConsent(true), { success: false, error: { code: 'LOCAL_CONSENT_VERSION_MISMATCH', retryable: false } })
  assert.deepEqual(on.requests.map(({ method }) => method), ['GET'])
  const withCamera = { ...stale, consents: [...stale.consents, { consentType: 'CAMERA_ANALYSIS', isGranted: true, consentVersion: '2026-10-01', grantedAt: '2026-10-30T10:00:00Z', withdrawnAt: null }] }
  const off = accountFixture({ 'GET /api/v1/users/me/consents': withCamera, 'PUT /api/v1/users/me/consents/CAMERA_ANALYSIS': {} })
  assert.deepEqual(await off.service.setCameraConsent(false), { success: true, data: { granted: false } })
})
