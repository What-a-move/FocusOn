const assert = require('node:assert/strict')
const test = require('node:test')
const { installMainErrorGuard, MAIN_ERROR_CODES, MAIN_ERROR_MAX_PER_WINDOW, MAIN_ERROR_WINDOW_MS } = require('../../dist-electron/main/main-error-guard.cjs')
const { scheduleUpdateChecks, UPDATE_CHECK_INITIAL_DELAY_MS, UPDATE_CHECK_INTERVAL_MS } = require('../../dist-electron/main/update-schedule.cjs')
const { sanitize } = require('../../dist-electron/main/logger.cjs')

function setup() {
  const listeners = {}
  const lines = []
  let clock = 0
  installMainErrorGuard({ on: (event, listener) => { listeners[event] = listener } }, {
    log: (level, event, fields) => lines.push({ level, event, ...sanitize(fields) }),
    now: () => clock,
  })
  return { listeners, lines, advance: (ms) => { clock += ms } }
}

test('잡히지 않은 예외·거부는 오류 객체를 읽지 않고 코드만 ERROR로 남긴다', () => {
  const { listeners, lines } = setup()
  const secret = new Error('/Users/someone/비밀 문서.txt token=abc')
  listeners.uncaughtException(secret)
  listeners.unhandledRejection(secret, Promise.resolve())
  assert.deepEqual(lines, [
    { level: 'ERROR', event: 'state.transition', from: 'ALIVE', to: MAIN_ERROR_CODES.exception, code: MAIN_ERROR_CODES.exception },
    { level: 'ERROR', event: 'state.transition', from: 'ALIVE', to: MAIN_ERROR_CODES.rejection, code: MAIN_ERROR_CODES.rejection },
  ])
  assert.doesNotMatch(JSON.stringify(lines), /Users|token|비밀/)
  // 통계 허용 목록의 code 형식과 맞는다.
  for (const code of Object.values(MAIN_ERROR_CODES)) assert.match(code, /^[A-Z][A-Z0-9_]{0,63}$/)
})

test('같은 오류가 반복돼도 창당 정해진 횟수만 남기고 앱을 종료하지 않는다', () => {
  const { listeners, lines, advance } = setup()
  const exit = process.exit
  let exited = false
  process.exit = () => { exited = true }
  try {
    for (let i = 0; i < 50; i += 1) listeners.uncaughtException(new Error('x'))
    assert.equal(lines.length, MAIN_ERROR_MAX_PER_WINDOW)
    // 다른 코드는 따로 센다.
    listeners.unhandledRejection(new Error('y'))
    assert.equal(lines.length, MAIN_ERROR_MAX_PER_WINDOW + 1)
    advance(MAIN_ERROR_WINDOW_MS)
    listeners.uncaughtException(new Error('z'))
    assert.equal(lines.length, MAIN_ERROR_MAX_PER_WINDOW + 2)
  } finally {
    process.exit = exit
  }
  assert.equal(exited, false)
})

test('로거가 던져도 오류 처리기는 다시 던지지 않는다', () => {
  const listeners = {}
  installMainErrorGuard({ on: (event, listener) => { listeners[event] = listener } }, { log: () => { throw new Error('log down') } })
  assert.doesNotThrow(() => listeners.uncaughtException(new Error('x')))
})

test('업데이트 확인은 패키지 앱에서만 시작 5초 뒤와 4시간마다 하고, 해제하면 멈춘다', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  let checks = 0
  scheduleUpdateChecks(false, () => { checks += 1 })()
  t.mock.timers.tick(UPDATE_CHECK_INTERVAL_MS * 2)
  assert.equal(checks, 0)

  const stop = scheduleUpdateChecks(true, () => { checks += 1 })
  t.mock.timers.tick(UPDATE_CHECK_INITIAL_DELAY_MS - 1)
  assert.equal(checks, 0)
  t.mock.timers.tick(1)
  assert.equal(checks, 1)
  t.mock.timers.tick(UPDATE_CHECK_INTERVAL_MS - UPDATE_CHECK_INITIAL_DELAY_MS)
  assert.equal(checks, 2)
  stop()
  t.mock.timers.tick(UPDATE_CHECK_INTERVAL_MS * 3)
  assert.equal(checks, 2)
})

test('해제는 시작 5초 안에 불러도 첫 확인을 막는다', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  let checks = 0
  const stop = scheduleUpdateChecks(true, () => { checks += 1 })
  stop()
  t.mock.timers.tick(UPDATE_CHECK_INTERVAL_MS)
  assert.equal(checks, 0)
})
