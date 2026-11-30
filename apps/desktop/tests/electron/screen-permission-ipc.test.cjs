const assert = require('node:assert/strict')
const test = require('node:test')
const Module = require('node:module')

test('화면 권한 허용 전에는 목록 조회 후 설정을 열고, 허용 후에는 조회를 건너뛴다', async () => {
  const originalLoad = Module._load
  const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')
  const handlers = new Map()
  const calls = []
  let status = 'denied'
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') return {
      ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
      systemPreferences: { getMediaAccessStatus: () => status },
      desktopCapturer: { getSources: async () => { calls.push('capture'); return [] } },
      shell: { openExternal: async () => { calls.push('settings') } },
    }
    if (request === './auth-ipc.cjs') return { isTrustedAuthSender: () => true }
    return originalLoad.call(this, request, parent, isMain)
  }
  try {
    const { registerPermissionIpc } = require('../../dist-electron/main/permission-ipc.cjs')
    registerPermissionIpc(() => null, '', {})
    const open = handlers.get('permission:screen:open-settings')
    for (status of ['denied', 'not-determined', 'unknown', 'restricted']) {
      calls.length = 0
      assert.deepEqual(await open({}), { success: true, data: { opened: true } })
      assert.deepEqual(calls, ['capture', 'settings'])
    }
    status = 'granted'
    calls.length = 0
    await open({})
    assert.deepEqual(calls, ['settings'])
  } finally {
    Module._load = originalLoad
    Object.defineProperty(process, 'platform', originalPlatform)
  }
})
