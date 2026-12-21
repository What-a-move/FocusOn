const assert = require('node:assert/strict')
const test = require('node:test')
const Module = require('node:module')

test('설치된 번들 ID 채널은 아이콘을 만들지 않고, 신뢰 발신자·빈 인자만 허용한다', async () => {
  const handlers = new Map()
  const thumbnails = []
  const fakeElectron = {
    ipcMain: { handle: (channel, fn) => { handlers.set(channel, fn) } },
    nativeImage: { createThumbnailFromPath: (...args) => { thumbnails.push(args); return Promise.resolve({ toDataURL: () => 'data:' }) } },
  }
  const load = Module._load
  const ipcPath = require.resolve('../../dist-electron/main/analysis-ipc.cjs')
  delete require.cache[ipcPath]
  Module._load = function (request, parent, main) {
    if (request === 'electron') return fakeElectron
    if (request === './auth-ipc.cjs') return { isTrustedAuthSender: (event) => event.trusted === true }
    return load.call(this, request, parent, main)
  }
  try {
    const { registerAnalysisIpc } = require(ipcPath)
    const reply = { apps: [{ bundleId: 'b', name: 'Books', path: '/b' }, { bundleId: 'x y', name: 'Bad', path: '/x' }], running: [] }
    let answer = reply
    registerAnalysisIpc(() => null, 'app://focuson/', {}, { request: async () => answer })
    const handle = handlers.get('analysis:installed-bundle-ids:list')
    const invalid = { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } }
    assert.deepEqual(await handle({ trusted: false }), invalid)
    assert.deepEqual(await handle({ trusted: true }, 'extra'), invalid)
    assert.deepEqual(await handle({ trusted: true }), { success: true, data: { bundleIds: ['b'] } })
    assert.equal(thumbnails.length, 0, '번들 ID만 확인할 때는 아이콘을 만들지 않음')
    answer = null
    assert.deepEqual(await handle({ trusted: true }), { success: false, error: { code: 'LOCAL_APP_ERROR', retryable: true } })
    // 기존 채널은 그대로 아이콘을 만든다.
    answer = reply
    const apps = await handlers.get('analysis:installed-apps:list')({ trusted: true })
    assert.equal(apps.data.apps[0].icon, 'data:')
    assert.equal(thumbnails.length, 1)
  } finally {
    Module._load = load
    delete require.cache[ipcPath]
  }
})
