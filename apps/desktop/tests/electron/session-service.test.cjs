const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { SessionService } = require('../../dist-electron/main/session-ipc.cjs')
const { NotificationReadiness } = require('../../dist-electron/main/notification-readiness.cjs')
const { isValidExtendMinutes, isValidStartInput, parseFocusSettings, parseStartedSession } = require('../../dist-electron/shared/session-contract.cjs')

test('연장 입력은 720분까지 허용한다', () => {
  assert.equal(isValidExtendMinutes(720), true)
  assert.equal(isValidExtendMinutes(721), false)
})

const options = { interventionLevel: 'NORMAL', notificationChannels: ['MOLE_UI', 'MACOS_NOTIFICATION'], cameraAnalysisEnabled: false }
const input = { goalId: '12', goalText: '미적분 풀기', targetDurationMs: 30 * 60000, timeZone: 'Asia/Seoul', sessionOptions: options, idempotencyKey: '3f2b8a52-7c1e-4d6a-9b0f-1e2d3c4b5a69' }

test('시작 입력은 5~720분·분 단위·IANA 시간대·알림 1개 이상·UUID 키·목표 길이(한국어 40·영어 100자)만 받는다', () => {
  const goal100 = 'Build end-to-end authentication flow and write integration tests on token refresh handling in client'
  assert.equal([...goal100].length, 100)
  assert.equal(isValidStartInput(input), true)
  assert.equal(isValidStartInput({ ...input, goalText: goal100 }), true)
  assert.equal(isValidStartInput({ ...input, goalText: `${goal100}!` }), false)
  assert.equal(isValidStartInput({ ...input, goalText: '가'.repeat(40) }), true)
  assert.equal(isValidStartInput({ ...input, goalText: '가'.repeat(41) }), false)
  assert.equal(isValidStartInput({ ...input, goalText: `React${'캡'.repeat(35)}` }), true)
  assert.equal(isValidStartInput({ ...input, goalText: `React${'캡'.repeat(36)}` }), false)
  assert.equal(isValidStartInput({ ...input, goalText: '가' }), false)
  assert.equal(isValidStartInput({ ...input, targetDurationMs: 4 * 60000 }), false)
  assert.equal(isValidStartInput({ ...input, targetDurationMs: 720 * 60000 }), true)
  assert.equal(isValidStartInput({ ...input, targetDurationMs: 721 * 60000 }), false)
  assert.equal(isValidStartInput({ ...input, targetDurationMs: 30 * 60000 + 1 }), false)
  assert.equal(isValidStartInput({ ...input, targetDurationMs: null }), false, 'MVP에는 종료 없는 세션이 없다')
  assert.equal(isValidStartInput({ ...input, timeZone: 'Mars/Base' }), false)
  assert.equal(isValidStartInput({ ...input, idempotencyKey: 'same' }), false)
  assert.equal(isValidStartInput({ ...input, sessionOptions: { ...options, notificationChannels: [] } }), false)
  assert.equal(isValidStartInput({ ...input, sessionOptions: { ...options, notificationChannels: ['SOUND', 'SOUND'] } }), false)
  assert.equal(isValidStartInput({ ...input, startReadiness: { screenAnalysisReady: true } }), false, '준비 상태는 Renderer가 보내지 않는다')
})

test('집중 설정·세션 응답은 계약 형식만 통과시킨다', () => {
  assert.deepEqual(parseFocusSettings({ ...options, breakSuggestionEnabled: true }), { ...options, breakSuggestionEnabled: true })
  assert.equal(parseFocusSettings(options), null)
  assert.equal(parseFocusSettings({ ...options, interventionLevel: 'LOUD' }), null)
  assert.equal(parseStartedSession({ sessionId: '901', status: 'RUNNING', version: 1, targetDurationMs: 1800000, accumulatedActiveMs: 0, startedAt: '2026-10-24T01:00:00Z', interventionPolicyVersion: 'v1' }).sessionId, '901')
  assert.equal(parseStartedSession({ sessionId: '901', status: 'RUNNING', targetDurationMs: 1800000, startedAt: 'bad', interventionPolicyVersion: 'v1' }), null)
})

test('세션 시작은 Idempotency-Key·X-Device-Id와 Main이 확인한 준비 상태를 붙여 POST한다', async () => {
  const requests = []
  const service = new SessionService({ authorizedRequest: async (request) => { requests.push(request); return { success: false, error: { code: 'SESSION_ACTIVE_EXISTS', retryable: false } } } }, () => true, () => true)
  await service.start(input)
  const [request] = requests
  assert.equal(request.path, '/api/v1/sessions')
  assert.equal(request.method, 'POST')
  assert.equal(request.expectedStatus, 201)
  assert.equal(request.withDeviceId, true)
  assert.deepEqual(request.headers, { 'Idempotency-Key': input.idempotencyKey })
  assert.deepEqual(request.body, { goalId: '12', targetDurationMs: 1800000, timeZone: 'Asia/Seoul', sessionOptions: options, startReadiness: { screenAnalysisReady: true } })
})

test('알림 확인 기록이 없으면 서버에 요청하지 않고 Desktop에서 시작을 막는다', async () => {
  let called = false
  const service = new SessionService({ authorizedRequest: async () => { called = true; return { success: true, data: {} } } }, () => true, () => false)
  const result = await service.start(input)
  assert.deepEqual(result, { success: false, error: { code: 'LOCAL_NOTIFICATION_NOT_CONFIRMED', retryable: false } })
  assert.equal(called, false)
})

test('알림 확인 기록은 파일이 없거나 깨지면 확인 안 됨으로 본다', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'focuson-')), 'notification-readiness.json')
  const readiness = new NotificationReadiness(file)
  assert.equal(readiness.isConfirmed(), false)
  readiness.set(true)
  assert.equal(readiness.isConfirmed(), true)
  readiness.set(false)
  assert.equal(readiness.isConfirmed(), false)
  fs.writeFileSync(file, '{broken')
  assert.equal(readiness.isConfirmed(), false)
})

test('세션 시작이 확정되면 Main 타이머를 시작하고, 목표 문구는 서버로 보내지 않는다', async () => {
  const begun = []
  const requests = []
  const service = new SessionService({ authorizedRequest: async (request) => { requests.push(request); return { success: true, data: { sessionId: '901', status: 'RUNNING', version: 1, targetDurationMs: 1800000, accumulatedActiveMs: 0, startedAt: '2026-10-25T01:00:00Z', interventionPolicyVersion: 'v1' } } } }, () => true, () => true, { begin: (started, goalText) => begun.push({ started, goalText }) })
  await service.start(input)
  assert.equal('goalText' in requests[0].body, false)
  assert.equal(begun.length, 1)
  assert.equal(begun[0].goalText, '미적분 풀기')
  assert.equal(begun[0].started.version, 1)
})

test('세션 시작은 중복 없는 할 일 1~3개를 순서대로 보내고 확정 목록을 읽는다', async () => {
  const { goalId: unusedGoalId, ...base } = input
  assert.equal(isValidStartInput({ ...base, goalIds: ['12', '13', '14'] }), true)
  for (const goalIds of [[], ['12', '12'], ['12', '13', '14', '15']]) {
    assert.equal(isValidStartInput({ ...base, goalIds }), false)
  }
  assert.equal(isValidStartInput({ ...input, goalIds: ['12'] }), false)
  const requests = []
  const service = new SessionService({ authorizedRequest: async (request) => { requests.push(request); return { success: false, error: { code: 'LOCAL_NETWORK_UNAVAILABLE', retryable: true } } } }, () => true, () => true)
  await service.start({ ...base, goalIds: ['13', '12'] })
  assert.deepEqual(requests[0].body.goalIds, ['13', '12'])
  assert.equal('goalId' in requests[0].body, false)
  const parsed = parseStartedSession({
    sessionId: '901', status: 'RUNNING', version: 1, targetDurationMs: 1800000,
    accumulatedActiveMs: 0, startedAt: '2026-10-24T01:00:00Z', interventionPolicyVersion: 'v2',
    goals: [{ goalId: '13', goalText: '영어 단어 정리' }, { goalId: '12', goalText: '미적분 풀기' }], goalVersion: 1,
  })
  assert.deepEqual(parsed.goals.map(({ goalId }) => goalId), ['13', '12'])
  assert.equal(parsed.goalVersion, 1)
})

test('할 일 교체의 선택 필드와 새 집중 설정은 이전 입력과 호환되며 허용 값만 받는다', () => {
  const { isAddSessionGoalInput, isFocusSettingsInput, parseFocusSettings } = require('../../dist-electron/shared/session-contract.cjs')
  const goal = { sessionId: '7', goalId: '8', goalVersion: 2 }
  assert.equal(isAddSessionGoalInput(goal), true)
  assert.equal(isAddSessionGoalInput({ ...goal, replaceGoalId: '9' }), true)
  assert.equal(isAddSessionGoalInput({ ...goal, replaceGoalId: '8' }), false)
  assert.equal(isAddSessionGoalInput({ ...goal, replaceGoalId: '9?x' }), false)
  const old = { interventionLevel: 'NORMAL', notificationChannels: ['MOLE_UI'], cameraAnalysisEnabled: false, breakSuggestionEnabled: true }
  const current = { ...old, dailyTargetMs: 600000, weeklyTargetMs: null, retrospectiveEnabled: false, learningMessengers: ['DISCORD', 'TEAMS'] }
  assert.deepEqual(parseFocusSettings(old), old)
  assert.deepEqual(parseFocusSettings(current), current)
  assert.equal(isFocusSettingsInput(current), true)
  assert.equal(isFocusSettingsInput({ ...current, dailyTargetMs: 600001 }), false)
  assert.equal(isFocusSettingsInput({ ...current, learningMessengers: ['SLACK', 'SLACK'] }), false)
  assert.equal(isFocusSettingsInput({ ...current, preDistractionReminderEnabled: true }), true)
})
