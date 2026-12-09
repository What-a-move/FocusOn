const assert = require('node:assert/strict')
const test = require('node:test')
const Module = require('node:module')

const { AUTH_CHANNELS } = require('../../dist-electron/shared/auth-contract.cjs')
const { SETTINGS_CHANNELS } = require('../../dist-electron/shared/settings-contract.cjs')

function loadPreload() {
  const invoked = []
  let exposedApi = null
  const load = Module._load
  const fakeElectron = {
    contextBridge: {
      exposeInMainWorld: (name, api) => {
        if (name === 'focusOn') exposedApi = api
      },
    },
    ipcRenderer: {
      invoke: async (channel, ...args) => {
        invoked.push({ channel, args })
        return { success: true, data: {} }
      },
      on: () => {},
      removeListener: () => {},
      send: () => {},
    },
  }
  const preloadPath = require.resolve('../../dist-electron/preload/index.cjs')
  delete require.cache[preloadPath]
  Module._load = function (request, parent, main) {
    if (request === 'electron') return fakeElectron
    return load.call(this, request, parent, main)
  }
  try {
    require(preloadPath)
  } finally {
    Module._load = load
  }
  return { api: exposedApi, invoked }
}

const baseSettings = {
  interventionLevel: 'NORMAL',
  notificationChannels: ['MOLE_UI'],
  cameraAnalysisEnabled: false,
  breakSuggestionEnabled: true,
}

test('Preload saveFocusSettings는 preDistractionReminderEnabled를 끄고 켤 때 그대로 전달하고 미전달 시 생략한다', async () => {
  const { api, invoked } = loadPreload()
  await api.settings.saveFocusSettings({ ...baseSettings, preDistractionReminderEnabled: false })
  await api.settings.saveFocusSettings({ ...baseSettings, preDistractionReminderEnabled: true })
  await api.settings.saveFocusSettings(baseSettings)

  assert.equal(invoked.length, 3)
  assert.equal(invoked[0].channel, SETTINGS_CHANNELS.saveFocusSettings)
  assert.equal(invoked[0].args[0].preDistractionReminderEnabled, false)
  assert.equal(invoked[1].args[0].preDistractionReminderEnabled, true)
  assert.equal(Object.hasOwn(invoked[2].args[0], 'preDistractionReminderEnabled'), false)
})

test('Preload deleteAccount는 auth:account:delete 채널을 인자 없이 호출한다', async () => {
  const { api, invoked } = loadPreload()
  await api.auth.deleteAccount()
  assert.deepEqual(invoked, [{ channel: AUTH_CHANNELS.deleteAccount, args: [] }])
})
