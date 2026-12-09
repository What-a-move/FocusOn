const assert = require('node:assert/strict')
const test = require('node:test')
const Module = require('node:module')
const { EventEmitter } = require('node:events')

const load = Module._load
let supported = true
let failShow = false
let shown = null

class FakeNotification extends EventEmitter {
  static isSupported() { return supported }
  constructor(options) { super(); this.options = options; shown = this }
  show() { if (failShow) throw new Error('notification unavailable'); this.shown = true }
}

Module._load = function (request, parent, main) {
  if (request === 'electron') return { Notification: FakeNotification }
  return load.call(this, request, parent, main)
}
const { showRetainedNotification, retainedNotificationCount } = require('../../dist-electron/main/retained-notification.cjs')
Module._load = load

test('보관 알림은 닫히거나 눌리거나 실패할 때까지 참조를 유지한 뒤 해제한다', () => {
  let clicked = 0
  let failed = 0
  assert.equal(retainedNotificationCount(), 0)
  assert.equal(showRetainedNotification({ title: 'FocusOn', body: 'test' }, {
    onClick: () => { clicked += 1 },
    onFailed: () => { failed += 1 },
  }), true)
  assert.equal(retainedNotificationCount(), 1)
  shown.emit('click')
  assert.equal(clicked, 1)
  assert.equal(retainedNotificationCount(), 0)

  assert.equal(showRetainedNotification({ title: 'FocusOn', body: 'close' }), true)
  assert.equal(retainedNotificationCount(), 1)
  shown.emit('close')
  assert.equal(retainedNotificationCount(), 0)

  assert.equal(showRetainedNotification({ title: 'FocusOn', body: 'fail' }, {
    onFailed: () => { failed += 1 },
  }), true)
  assert.equal(retainedNotificationCount(), 1)
  shown.emit('failed')
  assert.equal(failed, 1)
  assert.equal(retainedNotificationCount(), 0)
})

test('미지원 환경이거나 show() 예외 시 false를 반환하고 참조를 남기지 않는다', () => {
  supported = false
  shown = null
  assert.equal(showRetainedNotification({ title: 'FocusOn', body: 'unsupported' }), false)
  assert.equal(shown, null)
  assert.equal(retainedNotificationCount(), 0)

  supported = true
  failShow = true
  let failed = 0
  assert.equal(showRetainedNotification({ title: 'FocusOn', body: 'throw' }, { onFailed: () => { failed += 1 } }), false)
  assert.equal(failed, 1)
  assert.equal(retainedNotificationCount(), 0)
  failShow = false
})
