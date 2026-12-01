const assert = require('node:assert/strict')
const test = require('node:test')
const { demoNotificationSound, floatingWindowLevel } = require('../../dist-electron/main/demo-notification.cjs')
const { DEMO_POKI_ID } = require('../../dist-electron/shared/intervention-contract.cjs')
const { DemoPokiTimer } = require('../../dist-electron/main/demo-poki-timer.cjs')

test('시연 포키 알림은 선택한 채널에 따라서만 소리를 낸다', () => {
  assert.equal(demoNotificationSound(['MOLE_UI']), null)
  assert.equal(demoNotificationSound(['MACOS_NOTIFICATION']), false)
  assert.equal(demoNotificationSound(['SOUND']), true)
  assert.equal(demoNotificationSound(['MACOS_NOTIFICATION', 'SOUND']), true)
})

test('시연 포키의 전체 화면 창만 알림 배너 아래 높이를 사용한다', () => {
  assert.equal(floatingWindowLevel(true, DEMO_POKI_ID), 'modal-panel')
  assert.equal(floatingWindowLevel(true, 'server-intervention'), 'screen-saver')
  assert.equal(floatingWindowLevel(false, DEMO_POKI_ID), 'modal-panel')
  assert.equal(floatingWindowLevel(false, 'server-intervention'), 'modal-panel')
})

test('모든 강도의 새 시연 세션에서 타이머가 10초 뒤 표시한다', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const shown = []
  for (const level of ['GENTLE', 'NORMAL', 'ACTIVE']) {
    const timer = new DemoPokiTimer(() => shown.push(level))
    timer.update(level, true)
  }
  t.mock.timers.tick(10_000)
  assert.deepEqual(shown, ['GENTLE', 'NORMAL', 'ACTIVE'])
})
