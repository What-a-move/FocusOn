const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const test = require('node:test')
const Module = require('node:module')

const { UPDATE_CHANNELS, parseUpdateSnapshot } = require('../../dist-electron/shared/update-contract.cjs')
const { AppUpdaterController } = require('../../dist-electron/main/app-updater.cjs')

class FakeUpdaterDriver extends EventEmitter {
  constructor() {
    super()
    this.autoDownload = true
    this.autoInstallOnAppQuit = true
    this.logger = {}
    this.checkCalls = 0
    this.downloadCalls = 0
    this.quitCalls = []
    this.onCheck = async () => {
      this.emit('update-not-available', {})
    }
    this.onDownload = async () => {
      this.emit('download-progress', { percent: 64.4 })
      this.emit('update-downloaded', { version: '0.2.0', releaseDate: '2026-12-10T00:00:00Z' })
    }
    this.onQuit = () => {}
  }

  async checkForUpdates() {
    this.checkCalls += 1
    return this.onCheck()
  }

  async downloadUpdate() {
    this.downloadCalls += 1
    return this.onDownload()
  }

  quitAndInstall(isSilent, isForceRunAfter) {
    this.quitCalls.push({ isSilent, isForceRunAfter })
    this.onQuit()
  }
}

test('parseUpdateSnapshot은 유효한 스냅샷만 통과시키고 잘못된 값을 거부한다', () => {
  const valid = {
    status: 'DOWNLOADING',
    currentVersion: '0.1.0',
    latestVersion: '0.2.0',
    releaseDate: '2026-12-10T00:00:00Z',
    progressPercent: 64,
    dismissed: false,
    errorCode: null,
    required: false,
    deferrable: false,
  }
  assert.deepEqual(parseUpdateSnapshot(valid), valid)
  assert.equal(parseUpdateSnapshot({ ...valid, required: undefined }), null)
  assert.equal(parseUpdateSnapshot({ ...valid, deferrable: undefined }), null)
  assert.equal(parseUpdateSnapshot(null), null)
  assert.equal(parseUpdateSnapshot({ ...valid, status: 'UNKNOWN' }), null)
  assert.equal(parseUpdateSnapshot({ ...valid, currentVersion: '' }), null)
  assert.equal(parseUpdateSnapshot({ ...valid, progressPercent: 101 }), null)
  assert.equal(parseUpdateSnapshot({ ...valid, progressPercent: -1 }), null)
  assert.equal(parseUpdateSnapshot({ ...valid, errorCode: 'OTHER' }), null)
})

test('비패키지(개발) 실행에서는 업데이트 확인·다운로드·설치가 안전하게 무시된다', async () => {
  const driver = new FakeUpdaterDriver()
  const events = []
  const controller = new AppUpdaterController({
    isPackaged: false,
    currentVersion: '0.1.0',
    driver,
    onStateChanged: (s) => events.push(s),
    prepareForQuit: () => {},
  })

  const checked = await controller.checkForUpdates({ interactive: true })
  const downloaded = await controller.downloadUpdate()
  const installed = controller.installUpdate()

  assert.equal(checked.status, 'IDLE')
  assert.equal(downloaded.status, 'IDLE')
  assert.deepEqual(installed, { restarting: false })
  assert.equal(driver.checkCalls, 0)
  assert.equal(driver.downloadCalls, 0)
  assert.equal(events.length, 0)
  controller.dispose()
})

test('백그라운드 확인 실패는 모달 없이 IDLE로 조용히 복귀하고 수동 확인 실패만 ERROR가 된다', async () => {
  const driver = new FakeUpdaterDriver()
  const logs = []
  const states = []
  driver.onCheck = async () => {
    driver.emit('error', new Error('net::ERR_INTERNET_DISCONNECTED'))
    throw new Error('net::ERR_INTERNET_DISCONNECTED')
  }

  const controller = new AppUpdaterController({
    isPackaged: true,
    currentVersion: '0.1.0',
    driver,
    onStateChanged: (s) => states.push(s.status),
    prepareForQuit: () => {},
    log: (level, event, fields) => logs.push({ level, event, fields }),
  })

  const background = await controller.checkForUpdates()
  assert.equal(background.status, 'IDLE')
  assert.equal(background.errorCode, null)
  assert.equal(logs.filter((l) => l.event === 'api.request.fail').length, 1)

  const interactive = await controller.checkForUpdates({ interactive: true })
  assert.equal(interactive.status, 'ERROR')
  assert.equal(interactive.errorCode, 'UPDATE_CHECK_FAILED')
  assert.deepEqual(states, ['CHECKING', 'IDLE', 'CHECKING', 'ERROR'])
  controller.dispose()
})

test('dismiss는 같은 버전을 숨기고 더 높은 새 버전이 나오면 다시 안내한다', async () => {
  const driver = new FakeUpdaterDriver()
  let version = '0.2.0'
  driver.onCheck = async () => {
    driver.emit('update-available', { version, releaseDate: '2026-12-10T00:00:00Z' })
  }

  const controller = new AppUpdaterController({
    isPackaged: true,
    currentVersion: '0.1.0',
    driver,
    onStateChanged: () => {},
    prepareForQuit: () => {},
  })

  const first = await controller.checkForUpdates()
  assert.equal(first.status, 'AVAILABLE')
  assert.equal(first.dismissed, false)

  const dismissed = controller.dismiss()
  assert.equal(dismissed.dismissed, true)

  const repeatSame = await controller.checkForUpdates()
  assert.equal(repeatSame.latestVersion, '0.2.0')
  assert.equal(repeatSame.dismissed, true)

  version = '0.3.0'
  const newer = await controller.checkForUpdates()
  assert.equal(newer.latestVersion, '0.3.0')
  assert.equal(newer.dismissed, false)
  controller.dispose()
})

test('다운로드 진행률 보정·중복 방지 후 완료 시 자동 prepareForQuit 및 재시작한다', async () => {
  const driver = new FakeUpdaterDriver()
  const order = []
  let releaseDownload
  driver.onCheck = async () => {
    driver.emit('update-available', { version: '0.2.0', releaseDate: '2026-12-10T00:00:00Z' })
  }
  driver.onDownload = () => new Promise((resolve) => {
    releaseDownload = () => {
      driver.emit('download-progress', { percent: -5 })
      driver.emit('download-progress', { percent: 64.4 })
      driver.emit('download-progress', { percent: 64.4 })
      driver.emit('download-progress', { percent: 120 })
      driver.emit('update-downloaded', { version: '0.2.0', releaseDate: '2026-12-10T00:00:00Z' })
      resolve()
    }
  })
  driver.onQuit = () => order.push('quitAndInstall')

  const progressHistory = []
  const controller = new AppUpdaterController({
    isPackaged: true,
    currentVersion: '0.1.0',
    driver,
    autoInstallDelayMs: 10,
    onStateChanged: (s) => {
      if (s.status === 'DOWNLOADING' && s.progressPercent !== null) progressHistory.push(s.progressPercent)
    },
    prepareForQuit: () => order.push('prepareForQuit'),
  })

  await controller.checkForUpdates()
  const p1 = controller.downloadUpdate()
  const p2 = controller.downloadUpdate()
  assert.equal(driver.downloadCalls, 1)
  assert.equal(controller.dismiss().dismissed, false)
  releaseDownload()
  const [r1, r2] = await Promise.all([p1, p2])

  assert.equal(r1.status, 'DOWNLOADED')
  assert.equal(r2.status, 'DOWNLOADED')
  assert.deepEqual(progressHistory, [0, 64, 100])

  await new Promise((resolve) => setTimeout(resolve, 35))
  assert.deepEqual(order, ['prepareForQuit', 'quitAndInstall'])
  assert.deepEqual(driver.quitCalls, [{ isSilent: false, isForceRunAfter: true }])
  controller.dispose()
})

test('다운로드 및 설치 실패 시 ERROR 상태로 전환되고 재시도로 복구한다', async () => {
  const driver = new FakeUpdaterDriver()
  let shouldFailDownload = true
  let shouldFailQuit = true
  driver.onCheck = async () => {
    driver.emit('update-available', { version: '0.2.0' })
  }
  driver.onDownload = async () => {
    if (shouldFailDownload) throw new Error('network error')
    driver.emit('update-downloaded', { version: '0.2.0' })
  }
  driver.onQuit = () => {
    if (shouldFailQuit) throw new Error('install failed')
  }

  const controller = new AppUpdaterController({
    isPackaged: true,
    currentVersion: '0.1.0',
    driver,
    autoInstallDelayMs: 5_000,
    onStateChanged: () => {},
    prepareForQuit: () => {},
  })

  await controller.checkForUpdates()
  const failedDownload = await controller.downloadUpdate()
  assert.equal(failedDownload.status, 'ERROR')
  assert.equal(failedDownload.errorCode, 'UPDATE_DOWNLOAD_FAILED')

  shouldFailDownload = false
  const recoveredDownload = await controller.downloadUpdate()
  assert.equal(recoveredDownload.status, 'DOWNLOADED')

  const failedInstall = controller.installUpdate()
  assert.deepEqual(failedInstall, { restarting: false })
  assert.equal(controller.getSnapshot().status, 'ERROR')
  assert.equal(controller.getSnapshot().errorCode, 'UPDATE_INSTALL_FAILED')

  shouldFailQuit = false
  const retriedInstall = controller.installUpdate()
  assert.deepEqual(retriedInstall, { restarting: true })
  assert.equal(driver.quitCalls.length, 2)
  controller.dispose()
})

test('registerUpdateIpc는 신뢰된 Main 발신자와 빈 인자만 허용한다', async () => {
  const handlers = new Map()
  const fakeWindow = { isDestroyed: () => false, webContents: { mainFrame: { url: 'app://focuson/dashboard/' } } }
  fakeWindow.webContents.mainFrame = fakeWindow.webContents
  const fakeElectron = {
    ipcMain: {
      handle: (channel, fn) => { handlers.set(channel, fn) },
    },
  }
  const load = Module._load
  const ipcPath = require.resolve('../../dist-electron/main/update-ipc.cjs')
  delete require.cache[ipcPath]
  Module._load = function (request, parent, main) {
    if (request === 'electron') return fakeElectron
    if (request === './auth-ipc.cjs') {
      return {
        isTrustedAuthSender: (event) => event.trusted === true,
      }
    }
    return load.call(this, request, parent, main)
  }
  try {
    const { registerUpdateIpc } = require(ipcPath)
    const driver = new FakeUpdaterDriver()
    const controller = new AppUpdaterController({
      isPackaged: true,
      currentVersion: '0.1.0',
      driver,
      onStateChanged: () => {},
      prepareForQuit: () => {},
    })
    registerUpdateIpc(() => fakeWindow, 'app://focuson/', controller)

    const getState = handlers.get(UPDATE_CHANNELS.getState)
    assert.deepEqual(await getState({ trusted: false }), { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } })
    assert.deepEqual(await getState({ trusted: true }, 'extra'), { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } })
    const ok = await getState({ trusted: true })
    assert.equal(ok.success, true)
    assert.equal(ok.data.currentVersion, '0.1.0')
    controller.dispose()
  } finally {
    Module._load = load
    delete require.cache[ipcPath]
  }
})

test('업데이트 필요: 래치·닫기 불가·확인 시작, 낮은 업데이트는 찾지 못함으로 본다', async () => {
  const driver = new FakeUpdaterDriver()
  const states = []
  const logs = []
  const controller = new AppUpdaterController({
    isPackaged: true,
    currentVersion: '0.1.0',
    driver,
    onStateChanged: (s) => states.push(s),
    prepareForQuit: () => {},
    log: (level, event, fields) => logs.push({ level, event, ...fields }),
  })
  driver.onCheck = async () => { driver.emit('update-available', { version: '0.1.5', releaseDate: '2026-12-10T00:00:00Z' }) }

  controller.markUpdateRequired('0.2.0')
  controller.markUpdateRequired('0.2.0')
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(driver.checkCalls, 1)
  assert.equal(states[0].required, true)
  // 0.1.5 < 최소 0.2.0 이므로 새 버전 없음(IDLE)
  assert.equal(controller.getSnapshot().status, 'IDLE')
  assert.equal(controller.getSnapshot().required, true)
  assert.equal(controller.dismiss().dismissed, false)
  assert.deepEqual(logs.filter((l) => l.code === 'APP_UPDATE_REQUIRED').map((l) => [l.appVersion, l.minimumAppVersion]), [['0.1.0', '0.2.0']])

  driver.onCheck = async () => { driver.emit('update-available', { version: '0.2.0' }) }
  await controller.checkForUpdates({ interactive: true })
  assert.equal(controller.getSnapshot().status, 'AVAILABLE')
  assert.equal(controller.getSnapshot().dismissed, false)
  assert.equal(controller.dismiss().dismissed, false)
  controller.dispose()
})

test('업데이트 필요: 개발 실행은 IDLE로 남고 확인 실패는 조용히 숨기지 않으며 릴리스 페이지는 고정 주소로 연다', async () => {
  const opened = []
  const dev = new AppUpdaterController({
    isPackaged: false, currentVersion: '0.1.0', driver: null, onStateChanged: () => {}, prepareForQuit: () => {},
    openExternal: async (url) => { opened.push(url) },
  })
  dev.markUpdateRequired(null)
  assert.equal(dev.getSnapshot().status, 'IDLE')
  assert.equal(dev.getSnapshot().required, true)
  assert.deepEqual(await dev.openReleasePage(), { opened: true })
  assert.deepEqual(opened, ['https://github.com/What-a-move/FocusOn/releases/latest'])

  const failing = new AppUpdaterController({
    isPackaged: false, currentVersion: '0.1.0', driver: null, onStateChanged: () => {}, prepareForQuit: () => {},
    openExternal: async () => { throw new Error('x') },
  })
  assert.deepEqual(await failing.openReleasePage(), { opened: false })

  const driver = new FakeUpdaterDriver()
  const packaged = new AppUpdaterController({ isPackaged: true, currentVersion: '0.1.0', driver, onStateChanged: () => {}, prepareForQuit: () => {} })
  driver.onCheck = async () => { throw new Error('offline') }
  packaged.markUpdateRequired(null)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(packaged.getSnapshot().status, 'ERROR')
  assert.equal(packaged.getSnapshot().errorCode, 'UPDATE_CHECK_FAILED')
  packaged.dispose()
})

async function downloadedController(overrides = {}) {
  const driver = new FakeUpdaterDriver()
  driver.onCheck = async () => { driver.emit('update-available', { version: '0.2.0', releaseDate: '2026-12-10T00:00:00Z' }) }
  const events = []
  const controller = new AppUpdaterController({
    isPackaged: true, currentVersion: '0.1.0', driver, autoInstallDelayMs: 5,
    onStateChanged: () => {},
    prepareForQuit: () => events.push('prepare'),
    restoreAfterFailedInstall: () => events.push('restore'),
    ...overrides,
  })
  await controller.checkForUpdates()
  await controller.downloadUpdate()
  return { driver, controller, events }
}

test('집중 중에는 자동 재시작하지 않고, 집중이 끝나면 적용한다', async () => {
  let active = true
  const { driver, controller } = await downloadedController({ hasActiveSession: () => active })
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(driver.quitCalls.length, 0)
  assert.equal(controller.getSnapshot().status, 'DOWNLOADED')
  active = false
  controller.onSessionIdle()
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(driver.quitCalls.length, 1)
  controller.dispose()
})

test('deferrable은 집중 중 다운로드 완료일 때만 true이고 집중 종료·업데이트 필요 때 false가 된다', async () => {
  const idle = await downloadedController()
  assert.equal(idle.controller.getSnapshot().deferrable, false)
  idle.controller.dispose()

  let active = true
  const { controller } = await downloadedController({ hasActiveSession: () => active })
  assert.equal(controller.getSnapshot().deferrable, true)
  active = false
  controller.onSessionIdle()
  assert.equal(controller.getSnapshot().deferrable, false)
  controller.dispose()

  const required = await downloadedController({ hasActiveSession: () => true })
  assert.equal(required.controller.getSnapshot().deferrable, true)
  required.controller.markUpdateRequired('0.2.0')
  assert.equal(required.controller.getSnapshot().deferrable, false)
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(required.driver.quitCalls.length, 1)
  required.controller.dispose()
})

test('집중 끝난 뒤 적용을 고르면 모달을 숨기고 종료 때 적용하도록 켠다', async () => {
  const { driver, controller } = await downloadedController()
  assert.equal(controller.dismiss().dismissed, true)
  assert.equal(driver.autoInstallOnAppQuit, true)
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(driver.quitCalls.length, 0, '미룬 뒤에는 자동 재시작 타이머가 돌지 않는다')
  controller.onSessionIdle()
  assert.equal(controller.getSnapshot().dismissed, false)
  controller.dispose()
})

test('재시작 직전 활성 세션이 있으면 beforeInstall을 짧게 기다리고, 끝나지 않아도 재시작한다', async () => {
  const order = []
  const { driver, controller } = await downloadedController({
    hasActiveSession: () => true,
    beforeInstall: () => new Promise(() => order.push('before')),
    beforeInstallTimeoutMs: 10,
  })
  assert.deepEqual(controller.installUpdate(), { restarting: true })
  assert.equal(driver.quitCalls.length, 0)
  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.deepEqual(order, ['before'])
  assert.equal(driver.quitCalls.length, 1)
  controller.dispose()
})

test('DOWNLOADED 뒤 Squirrel 비동기 오류는 설치 실패로 복구하고 종료 상태를 되돌린다', async () => {
  const { driver, controller, events } = await downloadedController({ autoInstallDelayMs: 5_000 })
  assert.deepEqual(controller.installUpdate(), { restarting: true })
  driver.emit('error', new Error('squirrel'))
  const snapshot = controller.getSnapshot()
  assert.equal(snapshot.status, 'ERROR')
  assert.equal(snapshot.errorCode, 'UPDATE_INSTALL_FAILED')
  assert.deepEqual(events, ['prepare', 'restore'])
  assert.deepEqual(controller.installUpdate(), { restarting: true }, '실패 뒤 다시 시도할 수 있다')
  controller.dispose()
})

test('quitAndInstall 동기 예외도 종료 상태를 되돌린다', async () => {
  const { driver, controller, events } = await downloadedController({ autoInstallDelayMs: 5_000 })
  driver.quitAndInstall = () => { throw new Error('boom') }
  assert.deepEqual(controller.installUpdate(), { restarting: false })
  assert.deepEqual(events, ['prepare', 'restore'])
  controller.dispose()
})
