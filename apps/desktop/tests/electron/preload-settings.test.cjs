const assert = require('node:assert/strict')
const test = require('node:test')
const Module = require('node:module')

const { AUTH_CHANNELS } = require('../../dist-electron/shared/auth-contract.cjs')
const { SETTINGS_CHANNELS } = require('../../dist-electron/shared/settings-contract.cjs')
const { UPDATE_CHANNELS } = require('../../dist-electron/shared/update-contract.cjs')

function loadPreload() {
  const invoked = []
  const listeners = new Map()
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
      on: (channel, fn) => {
        const list = listeners.get(channel) ?? []
        list.push(fn)
        listeners.set(channel, list)
      },
      removeListener: (channel, fn) => {
        const list = listeners.get(channel) ?? []
        listeners.set(channel, list.filter((item) => item !== fn))
      },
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
  return {
    api: exposedApi,
    invoked,
    emit: (channel, payload) => {
      for (const fn of listeners.get(channel) ?? []) fn({}, payload)
    },
  }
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

test('Preload updates API는 채널 호출·상태 검증·구독 해제를 수행한다', async () => {
  const { api, invoked, emit } = loadPreload()
  await api.updates.getState()
  await api.updates.checkForUpdates()
  await api.updates.downloadUpdate()
  await api.updates.installUpdate()
  await api.updates.dismiss()
  await api.updates.openReleasePage()

  assert.deepEqual(invoked, [
    { channel: UPDATE_CHANNELS.getState, args: [] },
    { channel: UPDATE_CHANNELS.check, args: [] },
    { channel: UPDATE_CHANNELS.download, args: [] },
    { channel: UPDATE_CHANNELS.install, args: [] },
    { channel: UPDATE_CHANNELS.dismiss, args: [] },
    { channel: UPDATE_CHANNELS.openRelease, args: [] },
  ])

  const received = []
  const unsubscribe = api.updates.onStateChanged((snapshot) => received.push(snapshot))
  emit(UPDATE_CHANNELS.stateChanged, { invalid: true })
  const valid = {
    status: 'AVAILABLE',
    currentVersion: '0.1.0',
    latestVersion: '0.2.0',
    releaseDate: '2026-12-10T00:00:00Z',
    progressPercent: null,
    dismissed: false,
    errorCode: null,
    required: false,
    deferrable: false,
  }
  emit(UPDATE_CHANNELS.stateChanged, valid)
  unsubscribe()
  emit(UPDATE_CHANNELS.stateChanged, { ...valid, status: 'DOWNLOADING', progressPercent: 50 })

  assert.deepEqual(received, [valid])
})
