const assert = require('node:assert/strict')
const test = require('node:test')
const Module = require('node:module')
const { EventEmitter } = require('node:events')

const load = Module._load
let supported = true
let fail = false
let shown
class FakeNotification extends EventEmitter {
  static isSupported() { return supported }
  constructor(options) { super(); this.options = options; shown = this }
  show() { if (fail) throw new Error('notification unavailable'); this.shown = true }
}
Module._load = function (request, parent, main) {
  if (request === 'electron') return { Notification: FakeNotification }
  return load.call(this, request, parent, main)
}
const { notifySessionTarget } = require('../../dist-electron/main/session-target-notification.cjs')
Module._load = load

test('목표 도달 알림은 소리와 고정 문구를 쓰고 누르면 집중 화면을 연다', () => {
  let opened = 0
  notifySessionTarget(() => { opened += 1 })
  assert.equal(shown.options.silent, false)
  assert.equal(shown.options.title, 'FocusOn')
  assert.equal(shown.shown, true)
  shown.emit('click')
  assert.equal(opened, 1)
})

test('알림을 지원하지 않거나 실패해도 예외를 전파하지 않는다', () => {
  supported = false
  shown = undefined
  notifySessionTarget(() => {})
  assert.equal(shown, undefined)
  supported = true
  fail = true
  assert.doesNotThrow(() => notifySessionTarget(() => {}))
  fail = false
  assert.doesNotThrow(() => shown.emit('failed'))
})
