const assert = require('node:assert/strict')
const test = require('node:test')
const { DemoPokiTimer } = require('../../dist-electron/main/demo-poki-timer.cjs')

test('시연용으로 시작한 세션은 동일한 상태가 다시 와도 10초 뒤 한 번만 포키를 표시한다', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const shown = []
  const timer = new DemoPokiTimer((id) => shown.push(id))

  timer.update('active-1', true)
  t.mock.timers.tick(9_999)
  timer.update('active-1', false)
  assert.deepEqual(shown, [])
  t.mock.timers.tick(1)
  t.mock.timers.tick(10_000)
  assert.deepEqual(shown, ['active-1'])
})

test('일시정지나 세션 변경 뒤에는 예약된 포키가 표시되지 않는다', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const shown = []
  const timer = new DemoPokiTimer((id) => shown.push(id))

  timer.update('ends-early', true)
  t.mock.timers.tick(9_999)
  timer.update(null, false)
  timer.update('ends-early', false)
  t.mock.timers.tick(10_000)
  timer.update('previous', true)
  timer.update('non-demo-or-non-active', false)
  t.mock.timers.tick(10_000)
  assert.deepEqual(shown, [])
})
