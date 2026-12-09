const assert = require('node:assert/strict')
const test = require('node:test')
const Module = require('node:module')

const load = Module._load
Module._load = function (request, parent, main) {
  if (request === 'electron') {
    return {
      app: { focus: () => {} },
      BrowserWindow: class {},
      ipcMain: { on: () => {}, handle: () => {} },
      screen: { on: () => {}, getPrimaryDisplay: () => ({ bounds: { y: 0, height: 800 }, workArea: { y: 0, height: 760 } }) },
    }
  }
  return load.call(this, request, parent, main)
}
const { disconnectedNotice } = require('../../dist-electron/main/floating-controller.cjs')
Module._load = load

const base = {
  sessionId: 's-1',
  goalText: 'API 문서 작성하기',
  targetDurationMs: 1800000,
  accumulatedActiveMs: 60000,
  error: null,
  busy: false,
  pauseReason: null,
}

test('Chrome 연결 끊김·사이트 접근 꺼짐으로 RUNNING → AUTO_PAUSED 전이될 때만 F07 알림을 만든다', () => {
  const running = { ...base, status: 'RUNNING' }
  const unlinked = { ...base, status: 'AUTO_PAUSED', pauseReason: 'EXTENSION_UNLINKED' }
  assert.deepEqual(disconnectedNotice(running, unlinked), {
    interventionId: 'local-disconnected',
    kind: 'DISCONNECTED',
    level: 'NORMAL',
    goalText: 'API 문서 작성하기',
    say: 'Chrome 연결이 끊겼어요.',
    sub: '집중을 잠시 멈췄어요.\n앱에서 다시 연결해 주세요.',
  })

  const permission = { ...base, status: 'AUTO_PAUSED', pauseReason: 'REQUIRED_PERMISSION' }
  assert.equal(disconnectedNotice(running, permission)?.say, '사이트 접근이 꺼졌어요.')
  assert.equal(disconnectedNotice(running, { ...permission, error: 'LOCAL_APP_ERROR' }), null)
  assert.equal(disconnectedNotice({ ...base, status: 'PAUSED' }, unlinked), null)
  assert.equal(disconnectedNotice(running, { ...unlinked, sessionId: 's-2' }), null)
})
