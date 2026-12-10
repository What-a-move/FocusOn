const assert = require('node:assert/strict')
const test = require('node:test')
const Module = require('node:module')

function load({ openExternal, trusted = true }) {
  const originalLoad = Module._load
  const handlers = new Map()
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') return {
      ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
      shell: { openExternal },
    }
    if (request === './auth-ipc.cjs') return { isTrustedAuthSender: () => trusted }
    return originalLoad.call(this, request, parent, isMain)
  }
  const modulePath = require.resolve('../../dist-electron/main/onboarding-ipc.cjs')
  delete require.cache[modulePath]
  try {
    const mod = require(modulePath)
    return { mod, handlers, restore: () => { Module._load = originalLoad; delete require.cache[modulePath] } }
  } catch (error) {
    Module._load = originalLoad
    throw error
  }
}

const CHANNEL = 'onboarding:extension:open-download'

test('resolveExtensionDownloadUrl은 안전한 https 주소만 받고 나머지는 기본 주소로 돌아간다', () => {
  const { mod, restore } = load({ openExternal: async () => {} })
  try {
    const fallback = mod.DEFAULT_EXTENSION_DOWNLOAD_URL
    assert.equal(mod.resolveExtensionDownloadUrl(undefined), fallback)
    assert.equal(mod.resolveExtensionDownloadUrl(''), fallback)
    assert.equal(mod.resolveExtensionDownloadUrl('   '), fallback)
    assert.equal(mod.resolveExtensionDownloadUrl('https://example.com/focuson-extension.zip'), 'https://example.com/focuson-extension.zip')
    for (const bad of ['http://example.com/a.zip', 'javascript:alert(1)', 'https://user:pw@example.com/a.zip', 'https://user@example.com/a.zip', 'not a url', '://broken']) {
      assert.equal(mod.resolveExtensionDownloadUrl(bad), fallback, bad)
    }
  } finally { restore() }
})

test('확장 파일 받기 핸들러는 신뢰할 수 없는 발신자와 추가 인자를 거부한다', async () => {
  const opened = []
  for (const trusted of [false, true]) {
    const { mod, handlers, restore } = load({ openExternal: async (url) => { opened.push(url) }, trusted })
    try {
      mod.registerOnboardingIpc(() => null, '', null)
      const handler = handlers.get(CHANNEL)
      const result = trusted ? await handler({}, 'https://evil.example') : await handler({})
      assert.deepEqual(result, { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } })
    } finally { restore() }
  }
  assert.deepEqual(opened, [])
})

test('확장 파일 받기 핸들러는 service가 없어도 기본 주소를 열고 opened를 돌려준다', async () => {
  const opened = []
  const { mod, handlers, restore } = load({ openExternal: async (url) => { opened.push(url) } })
  const previous = process.env.FOCUSON_EXTENSION_DOWNLOAD_URL
  delete process.env.FOCUSON_EXTENSION_DOWNLOAD_URL
  try {
    mod.registerOnboardingIpc(() => null, '', null)
    assert.deepEqual(await handlers.get(CHANNEL)({}), { success: true, data: { opened: true } })
    assert.deepEqual(opened, [mod.DEFAULT_EXTENSION_DOWNLOAD_URL])
  } finally {
    if (previous === undefined) delete process.env.FOCUSON_EXTENSION_DOWNLOAD_URL
    else process.env.FOCUSON_EXTENSION_DOWNLOAD_URL = previous
    restore()
  }
})

test('shell.openExternal이 실패하면 LOCAL_APP_ERROR를 돌려준다', async () => {
  const { mod, handlers, restore } = load({ openExternal: async () => { throw new Error('boom') } })
  try {
    mod.registerOnboardingIpc(() => null, '', null)
    assert.deepEqual(await handlers.get(CHANNEL)({}), { success: false, error: { code: 'LOCAL_APP_ERROR', retryable: true } })
  } finally { restore() }
})
