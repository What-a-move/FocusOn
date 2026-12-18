// node --test --experimental-strip-types tests/renderer/telemetry-events.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTelemetryEvents } from '../../shared/api/telemetry-api.ts'

function setup() {
  const sent: Array<[string, unknown]> = []
  const data = new Map<string, string>()
  let clock = 1000
  const events = createTelemetryEvents(
    (event, props) => { sent.push([event, props]) },
    () => ({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v) } }),
    () => clock,
  )
  return { events, sent, tick: (ms: number) => { clock += ms } }
}

test('한 번만 보내는 이벤트는 두 번째부터 보내지 않는다', () => {
  const { events, sent } = setup()
  events.loginDone(); events.loginDone(); events.permissionsDone(); events.extensionConnected(); events.extensionConnected()
  assert.deepEqual(sent.map(([e]) => e), ['login_done', 'permissions_done', 'extension_connected'])
})

test('집중 시작은 클릭~화면 표시 ms를 한 번만 보내고 first_start는 처음 한 번만 보낸다', () => {
  const { events, sent, tick } = setup()
  events.focusShown()
  assert.equal(sent.length, 0)
  events.focusStartBegin(); tick(420); events.focusShown(); events.focusShown()
  events.focusStartBegin(); tick(100); events.focusShown()
  assert.deepEqual(sent, [['focus_start_latency', { ms: 420 }], ['focus_first_start', undefined], ['focus_start_latency', { ms: 100 }]])
})

test('시작이 실패해 취소하면 보내지 않는다', () => {
  const { events, sent } = setup()
  events.focusStartBegin(); events.focusStartCancel(); events.focusShown()
  assert.equal(sent.length, 0)
})

test('목표 확인 지연과 이탈 여부, 같은 오류 코드는 한 번만', () => {
  const { events, sent, tick } = setup()
  const done = events.goalConfirmStart(); tick(600); done(true)
  events.rendererError('LOCAL_APP_ERROR'); events.rendererError('LOCAL_APP_ERROR')
  assert.deepEqual(sent, [['goal_confirm_latency', { ms: 600, abandoned: true }], ['renderer_error', { code: 'LOCAL_APP_ERROR' }]])
})

test('전송이나 저장소가 던져도 던지지 않는다', () => {
  const events = createTelemetryEvents(() => { throw new Error('ipc') }, () => { throw new Error('storage') }, () => 0)
  assert.doesNotThrow(() => { events.loginDone(); events.goalConfirmStart()(false); events.rendererError('X') })
})
