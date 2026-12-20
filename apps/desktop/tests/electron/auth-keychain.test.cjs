const assert = require('node:assert/strict')
const test = require('node:test')
const Module = require('node:module')

test('네이티브 keyring이 없어도 모듈을 불러올 수 있고, 첫 사용 때만 거절한다', async () => {
  const originalLoad = Module._load
  const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')
  Module._load = function (request, parent, isMain) {
    if (request === '@napi-rs/keyring') throw new Error('binding missing')
    return originalLoad.call(this, request, parent, isMain)
  }
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  try {
    delete require.cache[require.resolve('../../dist-electron/main/auth-keychain.cjs')]
    const { MacKeychainRefreshTokenVault } = require('../../dist-electron/main/auth-keychain.cjs')
    const vault = new MacKeychainRefreshTokenVault('http://127.0.0.1:8080')
    await assert.rejects(() => vault.read(), /Keychain binding unavailable/)
    await assert.rejects(() => vault.write('token'), /Keychain binding unavailable/)
  } finally {
    Module._load = originalLoad
    Object.defineProperty(process, 'platform', originalPlatform)
  }
})
