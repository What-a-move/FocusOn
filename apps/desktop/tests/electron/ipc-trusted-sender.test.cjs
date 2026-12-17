const assert = require('node:assert/strict')
const test = require('node:test')
const Module = require('node:module')
const { REPORT_CHANNELS } = require('../../dist-electron/shared/report-contract.cjs')
const { GOAL_CHANNELS } = require('../../dist-electron/shared/goal-contract.cjs')
const { SESSION_CHANNELS } = require('../../dist-electron/shared/session-contract.cjs')

const URL_ROOT = 'app://focuson/'
const handlers = new Map()
const originalLoad = Module._load
Module._load = function (request, parent, main) {
  if (request === 'electron') return { ipcMain: { handle: (channel, handler) => { handlers.set(channel, handler) } } }
  return originalLoad.call(this, request, parent, main)
}
const { registerReportIpc } = require('../../dist-electron/main/report-ipc.cjs')
const { registerGoalIpc } = require('../../dist-electron/main/goal-ipc.cjs')
const { registerSessionIpc } = require('../../dist-electron/main/session-ipc.cjs')
Module._load = originalLoad

// 실제 isTrustedAuthSender 규칙(현재 창·Main Frame·허용 주소)을 그대로 쓴다.
const webContents = { mainFrame: { url: `${URL_ROOT}report/` } }
const window = { isDestroyed: () => false, webContents }
const trusted = { sender: webContents, senderFrame: webContents.mainFrame }
const otherWindow = { sender: {}, senderFrame: webContents.mainFrame }
const subFrame = { sender: webContents, senderFrame: { url: `${URL_ROOT}report/` } }
const INVALID = { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } }
const LOCAL = { success: false, error: { code: 'LOCAL_APP_ERROR', retryable: true } }

function register() {
  handlers.clear()
  const calls = []
  const reportService = { getReminderEstimate: async () => { calls.push('report'); return { success: true, data: {} } } }
  const goalService = { listOpen: async () => { calls.push('goal'); return { success: true, data: {} } } }
  const sessionService = { getFocusSettings: async () => { calls.push('session'); return { success: true, data: {} } } }
  const runtime = { restore: async () => { calls.push('runtime'); return { success: true, data: {} } } }
  registerReportIpc(() => window, URL_ROOT, reportService)
  registerGoalIpc(() => window, URL_ROOT, goalService)
  registerSessionIpc(() => window, URL_ROOT, sessionService, runtime)
  return calls
}

const cases = [
  ['report', REPORT_CHANNELS.reminderEstimate, []],
  ['goal', GOAL_CHANNELS.listOpen, [null]],
  ['session', SESSION_CHANNELS.focusSettings, []],
  ['runtime', SESSION_CHANNELS.current, []],
]

test('신뢰한 창의 Main Frame 요청만 서비스까지 전달한다', async () => {
  const calls = register()
  for (const [name, channel, args] of cases) {
    const result = await handlers.get(channel)(trusted, ...args)
    assert.equal(result.success, true, name)
  }
  assert.deepEqual(calls, ['report', 'goal', 'session', 'runtime'])
})

test('다른 창·하위 프레임·허용되지 않은 주소의 요청은 서비스를 부르지 않고 거부한다', async () => {
  const calls = register()
  webContents.mainFrame.url = 'https://evil.example/'
  try {
    for (const event of [otherWindow, subFrame, trusted, {}]) {
      for (const [, channel, args] of cases) assert.deepEqual(await handlers.get(channel)(event, ...args), INVALID)
    }
  } finally { webContents.mainFrame.url = `${URL_ROOT}report/` }
  assert.deepEqual(calls, [])
})

test('창이 없거나 이미 닫혔으면 신뢰하지 않는다', async () => {
  handlers.clear()
  const calls = []
  registerReportIpc(() => null, URL_ROOT, { getReminderEstimate: async () => { calls.push('report') } })
  assert.deepEqual(await handlers.get(REPORT_CHANNELS.reminderEstimate)(trusted), INVALID)
  handlers.clear()
  registerReportIpc(() => ({ ...window, isDestroyed: () => true }), URL_ROOT, { getReminderEstimate: async () => { calls.push('report') } })
  assert.deepEqual(await handlers.get(REPORT_CHANNELS.reminderEstimate)(trusted), INVALID)
  assert.deepEqual(calls, [])
})

test('신뢰한 요청이라도 형식이 틀리면 거부하고, 서비스가 없거나 던지면 LOCAL_APP_ERROR만 돌려준다', async () => {
  const calls = register()
  assert.deepEqual(await handlers.get(REPORT_CHANNELS.reminderEstimate)(trusted, 'extra'), INVALID)
  assert.deepEqual(await handlers.get(GOAL_CHANNELS.listOpen)(trusted), INVALID)
  assert.deepEqual(calls, [])

  handlers.clear()
  registerReportIpc(() => window, URL_ROOT, null)
  registerSessionIpc(() => window, URL_ROOT, null, null)
  assert.deepEqual(await handlers.get(REPORT_CHANNELS.reminderEstimate)(trusted), LOCAL)
  assert.deepEqual(await handlers.get(SESSION_CHANNELS.current)(trusted), LOCAL)

  handlers.clear()
  registerGoalIpc(() => window, URL_ROOT, { listOpen: async () => { throw new Error('secret https://x.example/?t=1') } })
  const result = await handlers.get(GOAL_CHANNELS.listOpen)(trusted, null)
  assert.deepEqual(result, LOCAL)
  assert.doesNotMatch(JSON.stringify(result), /secret/)
})
