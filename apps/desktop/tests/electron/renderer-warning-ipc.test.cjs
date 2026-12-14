const assert = require('node:assert/strict')
const test = require('node:test')
const Module = require('node:module')

test('Renderer 진단은 신뢰된 메인 프레임과 고정 코드만 받고 같은 경고는 한 번 기록한다', () => {
  const originalLoad = Module._load
  const logs = []
  let receive
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') return { ipcMain: { on(channel, listener) {
      assert.equal(channel, 'desktop:renderer:warn')
      receive = listener
    } } }
    if (request === './auth-ipc.cjs') return { isTrustedAuthSender: (event) => event.trusted }
    if (request === './logger.cjs') return { log: (...args) => logs.push(args) }
    return originalLoad.call(this, request, parent, isMain)
  }
  try {
    const { registerRendererWarningIpc } = require('../../dist-electron/main/renderer-warning-ipc.cjs')
    registerRendererWarningIpc(() => null, '')
    const code = 'SESSION_PRESET_ACCESS_FAILED'
    receive({ trusted: false }, code)
    receive({ trusted: true }, { code })
    receive({ trusted: true }, 'UNKNOWN_WARNING')
    receive({ trusted: true }, code, 'untrusted payload')
    assert.deepEqual(logs, [])
    receive({ trusted: true }, code)
    receive({ trusted: true }, code)
    assert.deepEqual(logs, [['WARN', 'state.transition', { component: 'renderer', code }]])
  } finally {
    Module._load = originalLoad
  }
})
