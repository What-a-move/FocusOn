const assert = require('node:assert/strict')
const test = require('node:test')
const Module = require('node:module')

// 실제 macOS 권한·알림을 건드리지 않도록 electron을 모의한다.
const load = Module._load
Module._load = function (request, parent, main) {
  if (request === 'electron') {
    return {
      app: { focus: () => {} },
      ipcMain: { handle: () => {}, on: () => {} },
      Notification: class { static isSupported() { return false } },
      systemPreferences: { getMediaAccessStatus: () => 'granted' },
      desktopCapturer: {}, shell: {},
    }
  }
  return load.call(this, request, parent, main)
}
const { startSessionMonitoringLoop } = require('../../dist-electron/main/session-monitoring-loop.cjs')
const { initLogger, sanitize } = require('../../dist-electron/main/logger.cjs')
Module._load = load

function deferred() {
  let resolve
  const promise = new Promise((r) => { resolve = r })
  return { promise, resolve }
}

function setup({ status = 'RUNNING', request } = {}) {
  const calls = { tick: 0, heartbeat: 0, pollAlerts: 0, helper: [], observerReset: 0, contextReset: 0, observe: 0, foreground: [] }
  const state = { status, throwObserve: false }
  const logs = []
  initLogger((level, event, fields = {}) => logs.push({ level, event, ...sanitize(fields) }))
  const runtime = {
    tick: () => { calls.tick += 1; return false },
    snapshot: () => ({ sessionId: 's-1', status: state.status, goalText: '목표' }),
    setScreenNotice: () => {}, setCameraOff: () => {}, screenPermissionLost: () => {},
    sessionOptions: () => ({ cameraAnalysisEnabled: false, interventionLevel: 'NORMAL' }),
    heartbeat: async () => { calls.heartbeat += 1; return true },
  }
  const helper = { request: (cmd) => { calls.helper.push(cmd); return request ? request(cmd) : Promise.resolve(null) } }
  const observer = {
    reset: () => { calls.observerReset += 1 }, currentKey: () => null,
    observe: () => { calls.observe += 1; if (state.throwObserve) throw new Error('secret-title'); return null }, screenNotice: () => null,
  }
  const context = { reset: () => { calls.contextReset += 1 }, update: async (_sessionId, key) => { calls.foreground.push(key) }, currentId: () => null, currentChromeGuard: () => null, refreshChromeGuard: async () => {}, renewed: () => {} }
  const floating = { hasPending: () => false, isVisible: () => false, hasPendingDisconnected: () => false, hide: () => {}, pollAlerts: () => { calls.pollAlerts += 1 }, updateFullScreen: () => {}, refreshPlacement: async () => {}, show: async () => {} }
  startSessionMonitoringLoop({
    runtime, reminder: null, helper, observer, sender: null, context,
    cameraMonitor: { current: () => 'OK', reset: () => {} }, floating,
    showMainWindow: () => {}, getMainWindow: () => null, rendererUrl: 'app://focuson/',
  })
  return { calls, state, logs }
}

test('1초마다 타이머를 세고, RUNNING이 아니면 관측을 초기화하고 앱 정보를 요청하지 않는다', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const { calls } = setup({ status: 'PAUSED' })
  t.mock.timers.tick(3000)
  assert.equal(calls.tick, 3)
  assert.equal(calls.observerReset, 3)
  assert.equal(calls.contextReset, 3)
  assert.deepEqual(calls.helper, [])
})

test('앱 정보 응답이 오기 전에는 다음 1초 틱이 요청을 겹쳐 보내지 않는다', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const pending = deferred()
  const { calls } = setup({ request: () => pending.promise })
  t.mock.timers.tick(3000)
  assert.deepEqual(calls.helper, ['frontmost'])
  pending.resolve(null)
  await new Promise((resolve) => setImmediate(resolve))
  t.mock.timers.tick(1000)
  assert.deepEqual(calls.helper, ['frontmost', 'frontmost'])
})

test('서버 생존 신호는 10초마다 한 번 보내고 알림은 응답 직후와 5초 뒤에 한 번씩 조회한다', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const { calls } = setup()
  t.mock.timers.tick(9999)
  assert.equal(calls.heartbeat, 0)
  t.mock.timers.tick(1)
  assert.equal(calls.heartbeat, 1)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(calls.pollAlerts, 1)
  t.mock.timers.tick(5000)
  assert.equal(calls.pollAlerts, 2)
  t.mock.timers.tick(5000)
  assert.equal(calls.heartbeat, 2)
})

test('관측 처리 중 예외가 나도 잡히지 않은 거부로 번지지 않고 다음 틱에서 계속한다', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const { calls, logs, state } = setup({ request: () => Promise.resolve({ app: { pid: 1, bundleId: 'com.example.app' } }) })
  state.throwObserve = true
  const rejections = []
  const onRejection = (reason) => rejections.push(reason)
  process.on('unhandledRejection', onRejection)
  try {
    t.mock.timers.tick(1000)
    await new Promise((resolve) => setImmediate(resolve))
    state.throwObserve = false
    t.mock.timers.tick(1000)
    await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(calls.helper, ['frontmost', 'frontmost'])
    assert.equal(calls.observe, 2)
    assert.deepEqual(rejections, [])
    assert.ok(logs.every((line) => !/secret-title|Error/.test(JSON.stringify(line))))
  } finally {
    process.off('unhandledRejection', onRejection)
  }
})

test('Chrome도 창 제목이 아니라 windowId로 전경을 구분한다', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const replies = [[10, '영상 A'], [10, '영상 B'], [11, '영상 B']]
  const { calls } = setup({ request: () => {
    const [windowId, windowTitle] = replies.shift()
    return Promise.resolve({ app: { pid: 1, bundleId: 'com.google.Chrome', windowId, windowTitle } })
  } })
  for (let i = 0; i < 3; i += 1) {
    t.mock.timers.tick(1000)
    await new Promise((resolve) => setImmediate(resolve))
  }
  assert.deepEqual(calls.foreground, ['com.google.Chrome\n10', 'com.google.Chrome\n10', 'com.google.Chrome\n11'])
})
