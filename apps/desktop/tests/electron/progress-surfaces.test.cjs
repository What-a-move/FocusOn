const assert = require('node:assert/strict')
const test = require('node:test')
const { ProgressSurfaces, progressMenuLines } = require('../../dist-electron/main/progress-surfaces.cjs')
const { ReportService } = require('../../dist-electron/main/report-ipc.cjs')
const { parseFocusProgress } = require('../../dist-electron/shared/report-contract.cjs')

const dated = (date) => ({
  date,
  today: { totalActiveMs: 72 * 60000, dailyTargetMs: 60 * 60000, achieved: true },
  week: { totalActiveMs: 200 * 60000, weeklyTargetMs: null },
  streak: { currentDays: 3, longestDays: 4 },
})
const signedIn = (userId) => ({ status: 'SIGNED_IN', user: { userId } })
const turn = () => new Promise((resolve) => setImmediate(resolve))

test('목표 진행 API는 날짜와 기기 헤더를 사용하고 집계 외 데이터를 전달하지 않는다', async () => {
  const service = new ReportService({ authorizedRequest: async (req) => {
    assert.equal(req.withDeviceId, true)
    assert.equal(req.path, '/api/v1/reports/progress?date=2026-11-28')
    assert.equal(req.method, 'GET')
    assert.equal(req.parse(dated('2026-11-29')), null)
    return { success: true, data: req.parse({ ...dated('2026-11-28'), goalText: '개별 목표', userId: '계정 ID' }) }
  } })
  assert.deepEqual(await service.getProgress('2026-11-28'), { success: true, data: dated('2026-11-28') })
  assert.equal((await service.getProgress('2026-11-31')).error.code, 'VALIDATION_ERROR')
  assert.equal(parseFocusProgress({ ...dated('2026-11-28'), today: { totalActiveMs: 0, dailyTargetMs: 0 } }), null)
  assert.equal(parseFocusProgress({ ...dated('2026-11-28'), week: { totalActiveMs: 0, weeklyTargetMs: 0 } }), null)
})

test('과거 계정에서 진행 중인 조회는 로그아웃이나 계정 변경 뒤 공유하지 않는다', async () => {
  const requests = []
  const published = []
  const views = []
  const surface = new ProgressSurfaces({ getProgress: (date) => new Promise((resolve) => requests.push({ date, resolve })) },
    (view) => views.push(view), (value) => published.push(value), () => new Date(2026, 10, 28, 12))
  surface.setAuth(signedIn('a'))
  surface.setAuth({ status: 'SIGNED_OUT', user: null })
  surface.setAuth(signedIn('b'))
  assert.equal(published.at(-1), null)
  requests[1].resolve({ success: true, data: dated(requests[1].date) })
  await turn()
  requests[0].resolve({ success: true, data: { ...dated(requests[0].date), streak: { currentDays: 90, longestDays: 90 } } })
  await turn()
  assert.deepEqual(published.filter(Boolean), [dated('2026-11-28')])
  assert.equal(views.at(-1).state, 'ready')
  surface.setAuth({ status: 'SIGNED_OUT', user: null })
  assert.equal(published.at(-1), null)
  assert.equal(views.at(-1).state, 'signed-out')
})

test('일반 갱신은 중복되지 않고 날짜 변경·종료 확정은 즉시 읽으며 실패를 0분으로 표시하지 않는다', async () => {
  let date = new Date(2026, 10, 28, 23, 59)
  const calls = []
  const views = []
  const published = []
  const surface = new ProgressSurfaces({ getProgress: async (day) => {
    calls.push(day)
    return calls.length < 3 ? { success: true, data: dated(day) } : { success: false, error: { code: 'OFFLINE' } }
  } }, (view) => views.push(view), (value) => published.push(value), () => date)
  surface.setAuth(signedIn('a'))
  await turn()
  await surface.refresh()
  date = new Date(2026, 10, 29, 0, 0)
  await surface.refresh()
  await surface.refresh(true)
  assert.deepEqual(calls, ['2026-11-28', '2026-11-29', '2026-11-29'])
  assert.equal(published.at(-1), null)
  assert.deepEqual(progressMenuLines(views.at(-1)), ['집중 목표를 불러오지 못했어요.'])
  assert.deepEqual(progressMenuLines({ state: 'ready', progress: dated('2026-11-29') }), [
    '오늘 1시간 12분 / 1시간 · 100%', '이번 주 3시간 20분 · 주간 목표 미설정', '3일 연속 집중',
  ])
})

test('자정 뒤 조회에 실패해도 같은 계정의 마지막 기록 날짜를 유지한다', async () => {
  let now = new Date(2026, 10, 28, 23, 59)
  const published = []
  const surface = new ProgressSurfaces({ getProgress: async (date) => date === '2026-11-28'
    ? { success: true, data: dated(date) } : { success: false, error: { code: 'OFFLINE' } } },
  () => {}, (value) => published.push(value), () => now)
  surface.setAuth(signedIn('a'))
  await turn()
  now = new Date(2026, 10, 29)
  await surface.refresh()
  assert.deepEqual(published.at(-1), dated('2026-11-28'))
  surface.setAuth(signedIn('b'))
  assert.equal(published.at(-1), null)
  await turn()
  assert.equal(published.at(-1), null)
})

test('오늘 수치를 지운 뒤에도 조회가 실패할 때마다 지우기를 다시 요청한다', async () => {
  const published = []
  let fail = false
  const surface = new ProgressSurfaces({ getProgress: async (date) => fail
    ? { success: false, error: { code: 'OFFLINE' } } : { success: true, data: dated(date) } },
  () => {}, (value) => published.push(value), () => new Date(2026, 10, 28, 12))
  surface.setAuth(signedIn('a'))
  await turn()
  fail = true
  await surface.refresh(true)
  const clears = published.length
  await surface.refresh(true)
  assert.deepEqual(published.slice(clears), [null])
})
