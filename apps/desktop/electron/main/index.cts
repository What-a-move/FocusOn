import { createHash } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, net, Notification, powerMonitor, protocol, screen, shell, Tray } from 'electron'
import {
  APP_HOST,
  DEV_RENDERER_URL,
  PROD_RENDERER_URL,
  isAllowedNavigation,
  resolveRendererFile,
} from './renderer-path.cjs'
import { AuthSessionStore, isTrustedAuthSender, registerAuthIpc } from './auth-ipc.cjs'
import { AUTH_CHANNELS, type AuthSessionSnapshot, type IpcResult } from '../shared/auth-contract.cjs'
import { GoogleOAuthFlow } from './google-oauth.cjs'
import { AuthApiClient, resolveAuthApiBaseUrl } from './auth-api.cjs'
import { createLogger, initLogger, log } from './logger.cjs'
import { MacKeychainRefreshTokenVault } from './auth-keychain.cjs'
import { getDesktopDeviceName, getInstallationId } from './desktop-identity.cjs'
import { AuthService } from './auth-service.cjs'
import { mediaStatus, registerPermissionIpc } from './permission-ipc.cjs'
import { OnboardingService } from './onboarding-service.cjs'
import { registerOnboardingIpc } from './onboarding-ipc.cjs'
import { ReportService, registerReportIpc } from './report-ipc.cjs'
import { ProgressSurfaces, progressMenuLines } from './progress-surfaces.cjs'
import { createWidgetPublisher } from './widget-publisher.cjs'
import { GoalService, registerGoalIpc } from './goal-ipc.cjs'
import { SessionService, registerSessionIpc } from './session-ipc.cjs'
import { PreDistractionReminder } from './pre-distraction-reminder.cjs'
import { NotificationReadiness } from './notification-readiness.cjs'
import { connectDemoChrome } from './demo-chrome.cjs'
import { DemoPokiTimer } from './demo-poki-timer.cjs'
import { SessionRuntime } from './session-runtime.cjs'
import { notifySessionTarget } from './session-target-notification.cjs'
import { SESSION_CHANNELS, type SessionSnapshot } from '../shared/session-contract.cjs'
import { ExcludedApps } from './excluded-apps.cjs'
import { ObserverHelper } from './observer-helper.cjs'
import { CHROME, ScreenObserver, parseFrontmost } from './screen-observer.cjs'
import { ObservationContext } from './observation-context.cjs'
import { AnalysisSender } from './analysis-sender.cjs'
import { analyzeObservation } from './screen-analysis.cjs'
import { registerAnalysisIpc } from './analysis-ipc.cjs'
import { SettingsService, ThemePreference, registerSettingsIpc } from './settings-ipc.cjs'
import { COPY, InterventionWatcher, nextOffTaskStage } from './intervention-watcher.cjs'
import { createFloatingWindow, hasFloatingBackdrop, pinFloatingWindow } from './floating-window.cjs'
import { CameraMonitor, parseCameraReply } from './camera-monitor.cjs'
import { CAMERA_ID, DEMO_POKI_ID, DISCONNECTED_ID, INTERVENTION_CHANNELS, isActInput, type FloatingShow, type OffTaskPresentation } from '../shared/intervention-contract.cjs'

const useProductionRenderer = app.isPackaged || process.env.FOCUSON_RENDERER_MODE === 'production'
const rendererUrl = useProductionRenderer ? PROD_RENDERER_URL : DEV_RENDERER_URL
// 패키지 앱에는 .env가 없어 빌드할 때 넣은 값을 쓴다(scripts/write-build-config.cjs). 개발 실행은 환경 변수가 우선한다.
const buildConfig: { apiBaseUrl?: string; googleClientId?: string; demoUserId?: string } = (() => {
  try { return JSON.parse(readFileSync(path.join(__dirname, '../build-config.json'), 'utf8')) } catch { return {} }
})()

// [주의] Scheme 권한은 app.whenReady() 전에 등록해야 한다.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])

// 설치한 앱은 `FocusOn` 폴더에 데이터를 둔다. 개발 실행(@focuson/desktop)과 섞이지 않고 함께 띄울 수 있다.
// [주의] 단일 실행 잠금과 userData를 쓰기 전에 정해야 한다.
if (app.isPackaged) app.setPath('userData', path.join(app.getPath('appData'), 'FocusOn'))
const hasSingleInstanceLock = app.requestSingleInstanceLock()

if (!hasSingleInstanceLock) {
  app.quit()
} else {
  let mainWindow: BrowserWindow | null = null
  let sessionRuntime: SessionRuntime | null = null
  let isQuitting = false
  let progressSurfaces: ProgressSurfaces | null = null
  const demoUserId = app.isPackaged ? buildConfig.demoUserId : process.env.FOCUSON_DEMO_USER_ID?.trim()
  const demoShortcut = 'CommandOrControl+Shift+D'
  let demoActive = false
  let demoPoki: DemoPokiTimer | undefined
  const isDemoAccount = (snapshot: AuthSessionSnapshot) => Boolean(demoUserId
    && snapshot.status === 'SIGNED_IN' && snapshot.user?.userId === demoUserId)
  const authStore = new AuthSessionStore((snapshot) => {
    if (demoActive && !isDemoAccount(snapshot)) {
      demoActive = false
      demoPoki?.cancel()
      globalShortcut.unregister(demoShortcut)
    }
    // 로그아웃하면 Main에 남은 세션 타이머를 비운다.
    if (snapshot.status === 'SIGNED_OUT') sessionRuntime?.reset()
    progressSurfaces?.setAuth(snapshot)
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(AUTH_CHANNELS.sessionChanged, snapshot)
    }
  }, (snapshot) => Boolean(demoUserId && (snapshot.status === 'SIGNED_OUT' || (isDemoAccount(snapshot) && !demoActive))))
  let authService: AuthService | null = null
  const googleClientId = process.env.FOCUSON_GOOGLE_CLIENT_ID?.trim() || buildConfig.googleClientId
  const oauthFlow = googleClientId ? new GoogleOAuthFlow({
    clientId: googleClientId,
    openBrowser: (url) => shell.openExternal(url),
    onOutcome: (outcome) => {
      if (authService) {
        void authService.handleOAuthOutcome(outcome)
      } else {
        // [주의] API 설정이 없으면 callback 수신만으로 로그인 성공을 만들지 않는다.
        authStore.publish({
          status: 'SIGNED_OUT', user: null, onboardingStatus: null,
          error: outcome.type === 'cancelled' ? null : { code: 'LOCAL_APP_CONFIG_MISSING', retryable: false },
        })
      }
    },
  }) : null

  function showMainWindow(): void {
    if (!mainWindow || mainWindow.isDestroyed()) {
      createMainWindow()
      return
    }

    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  }

  function createMainWindow(): void {
    if (mainWindow && !mainWindow.isDestroyed()) {
      showMainWindow()
      return
    }

    const window = new BrowserWindow({
      width: 1200,
      height: 800,
      minWidth: 800,
      minHeight: 600,
      show: false,
      // [디자인] 화면을 읽기 전에도 macOS의 라이트·다크 배경색을 맞춰 깜빡임을 줄인다.
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#141416' : '#ffffff',
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      },
    })

    mainWindow = window

    window.once('ready-to-show', () => {
      if (!window.isDestroyed()) window.show()
    })

    window.on('close', (event) => {
      if (!isQuitting) {
        event.preventDefault()
        window.hide()
      }
    })

    window.on('closed', () => {
      if (mainWindow === window) mainWindow = null
    })

    window.webContents.on('will-navigate', (event, targetUrl) => {
      if (!isAllowedNavigation(targetUrl, rendererUrl)) event.preventDefault()
    })

    window.webContents.on('will-redirect', (event, targetUrl) => {
      if (!isAllowedNavigation(targetUrl, rendererUrl)) event.preventDefault()
    })

    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-attach-webview', (event) => event.preventDefault())

    // [주의] 기능별 권한 UX가 구현되기 전에는 화면·카메라 등 권한을 자동 승인하지 않는다.
    // 클립보드 쓰기(연결 코드 복사)만 허용한다. 읽기는 막는다.
    window.webContents.session.setPermissionRequestHandler((_contents, permission, callback) => callback(permission === 'clipboard-sanitized-write'))
    window.webContents.session.setPermissionCheckHandler((_contents, permission) => permission === 'clipboard-sanitized-write')

    // [유지보수] 개발 실행에서만 FOCUSON_DEV_START_PATH(예: /onboarding/permissions/)로 첫 화면을 바로 열 수 있다.
    // 같은 앱 출처의 경로만 허용하고, 패키징된 앱에서는 무시한다.
    const devStartPath = app.isPackaged ? '' : process.env.FOCUSON_DEV_START_PATH?.trim() ?? ''
    const devStartUrl = devStartPath.startsWith('/') ? new URL(devStartPath, rendererUrl).toString() : ''
    const startUrl = devStartUrl && isAllowedNavigation(devStartUrl, rendererUrl) ? devStartUrl : rendererUrl
    void window.loadURL(startUrl).catch((error: unknown) => {
      console.error('Renderer를 열지 못했어요.', error)
    })
  }

  function installMenu(): void {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      {
        label: 'FocusOn',
        submenu: [
          { label: 'FocusOn 열기', accelerator: 'CommandOrControl+Shift+O', click: showMainWindow },
          { type: 'separator' },
          { label: 'FocusOn 종료', role: 'quit' },
        ],
      },
      { role: 'editMenu' },
      { role: 'windowMenu' },
    ]))
  }

  app.on('before-quit', () => {
    isQuitting = true
    oauthFlow?.dispose()
  })
  app.on('second-instance', () => showMainWindow())
  app.on('activate', () => showMainWindow())
  app.on('open-url', (event, url) => {
    if (url !== 'focuson://progress') return
    event.preventDefault()
    void app.whenReady().then(showMainWindow)
  })

  void app.whenReady().then(() => {
    // 모듈 연동 로그 (Notion 모듈 연동 로깅 규칙). 개발 중에는 터미널에도 찍는다.
    initLogger(createLogger(path.join(app.getPath('userData'), 'logs', 'focuson.log'), { echo: !app.isPackaged }))
    // 절전 시간을 집중 시간에 넣을지는 아직 정하지 않았다. 판단 근거로 쓰도록 두 시계의 차이만 남긴다.
    let suspendedAt: { mono: number; wall: number } | null = null
    powerMonitor.on('suspend', () => {
      suspendedAt = { mono: performance.now(), wall: Date.now() }
      log('INFO', 'power.suspend', { component: 'power' })
    })
    powerMonitor.on('resume', () => {
      const heldMono = suspendedAt ? Math.round(performance.now() - suspendedAt.mono) : null
      const heldWall = suspendedAt ? Date.now() - suspendedAt.wall : null
      log('INFO', 'power.resume', { component: 'power', heldMono, heldWall, sleepSuspected: heldMono !== null && heldWall !== null && heldWall - heldMono > 5_000 })
      suspendedAt = null
    })
    const apiBaseUrl = resolveAuthApiBaseUrl(process.env.FOCUSON_API_BASE_URL || buildConfig.apiBaseUrl)
    if (apiBaseUrl && process.platform === 'darwin') {
      authService = new AuthService(
        authStore,
        new AuthApiClient(apiBaseUrl),
        // [주의] 같은 Mac에서 설치 앱과 개발 실행이 같은 서버를 써도 로그인이 서로 풀리지 않게 Keychain 항목을 나눈다. 개발 실행 항목은 그대로 둔다.
        new MacKeychainRefreshTokenVault(app.isPackaged ? `${apiBaseUrl}#installed` : apiBaseUrl),
        async () => ({
          installationId: await getInstallationId(app.getPath('userData')),
          deviceName: getDesktopDeviceName(),
          platform: 'MACOS',
        }),
      )
    }
    const outDirectory = path.join(app.getAppPath(), 'out')

    protocol.handle('app', async (request) => {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response(null, { status: 405 })
      }

      const filePath = resolveRendererFile(outDirectory, request.url)
      if (!filePath || new URL(request.url).hostname !== APP_HOST) {
        return new Response(null, { status: 404 })
      }

      try {
        return await net.fetch(pathToFileURL(filePath).toString())
      } catch {
        return new Response(null, { status: 404 })
      }
    })

    installMenu()
    // 화면 모드는 창을 만들기 전에 적용해야 첫 화면부터 맞는 색으로 그린다.
    const themePreference = new ThemePreference(path.join(app.getPath('userData'), 'preferences.json'))
    nativeTheme.themeSource = themePreference.read()
    const settings = authService ? new SettingsService(authService, () => { void progressSurfaces?.refresh(true) }) : null
    registerSettingsIpc(() => mainWindow, rendererUrl, settings, {
      get: () => nativeTheme.themeSource,
      set: (theme) => { themePreference.write(theme); nativeTheme.themeSource = theme },
    })
    const notificationReadiness = new NotificationReadiness(path.join(app.getPath('userData'), 'notification-readiness.json'))
    registerPermissionIpc(() => mainWindow, rendererUrl, notificationReadiness, { issue: () => cameraMonitor.issue(), clear: () => cameraMonitor.clearIssue() })
    // [주의] 화면 기록 준비 상태는 Renderer 주장이 아니라 Main이 macOS에서 직접 확인한 값으로 서버에 보낸다.
    const screenReady = () => mediaStatus('screen') === 'granted'
    const onboarding = authService ? new OnboardingService(authService, screenReady) : null
    registerOnboardingIpc(() => mainWindow, rendererUrl, onboarding)
    const demoTicketVault = demoUserId && apiBaseUrl && authService
      ? new MacKeychainRefreshTokenVault(`${apiBaseUrl}#demo-ticket`) : null
    registerAuthIpc(() => mainWindow, rendererUrl, authStore, oauthFlow, authService, async (): Promise<IpcResult<{ started: true }>> => {
      const notReady = { success: false, error: { code: 'LOCAL_DEMO_NOT_READY', retryable: true } } as const
      if (!authService || !settings || !onboarding || !demoUserId) return notReady
      const initial = authStore.getSnapshot()
      if (!initial.demoPending) return notReady
      if (initial.status === 'SIGNED_OUT') {
        const devTicket = app.isPackaged ? undefined : process.env.FOCUSON_DEMO_TICKET?.trim()
        const ticket = devTicket || await demoTicketVault?.read()
        if (!ticket) return { success: false, error: { code: 'LOCAL_DEMO_TICKET_MISSING', retryable: false } }
        const signedIn = await authService.signInDemo(ticket, demoUserId)
        if (!signedIn.success) return signedIn
        if (!devTicket) await demoTicketVault?.clear().catch(() => {
          log('WARN', 'api.request.fail', { component: 'auth', code: 'LOCAL_KEYCHAIN_UNAVAILABLE' })
        })
      }
      const devices = await settings.getDevices()
      if (!devices.success) return devices
      let connection: { code: string } | { deviceId: string }
      if (devices.data.extension) {
        connection = { deviceId: devices.data.extension.deviceId }
      } else {
        const issued = await onboarding.issuePairingCode()
        if (!issued.success) return issued
        connection = { code: issued.data.codeDisplay }
      }
      const extensionId = await connectDemoChrome(connection)
      if (!extensionId || isQuitting || !isDemoAccount(authStore.getSnapshot())) return notReady
      const linked = await settings.getDevices()
      if (!linked.success) return linked
      if (linked.data.extension?.deviceId !== extensionId) return notReady
      const readiness = await onboarding.getReadiness()
      if (!readiness.success) return readiness
      const snapshot = authStore.getSnapshot()
      if (!isDemoAccount(snapshot) || !readiness.data.steps.extensionLinked) return notReady
      if (!globalShortcut.register(demoShortcut, () => showDemoPoki())) {
        return { success: false, error: { code: 'LOCAL_DEMO_SHORTCUT_UNAVAILABLE', retryable: true } }
      }
      demoActive = true
      authStore.publish(snapshot)
      app.focus({ steal: true })
      showMainWindow()
      return { success: true, data: { started: true } }
    })
    const reportService = authService ? new ReportService(authService) : null
    registerReportIpc(() => mainWindow, rendererUrl, reportService)
    if (process.platform === 'darwin' && reportService) {
      const icon = nativeImage.createFromPath(path.join(app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources'), 'focuson-statusTemplate.png'))
      icon.setTemplateImage(true)
      const tray = new Tray(icon)
      tray.setToolTip('FocusOn')
      progressSurfaces = new ProgressSurfaces(reportService, (view) => {
        tray.setContextMenu(Menu.buildFromTemplate([
          ...progressMenuLines(view).map((label) => ({ label, enabled: false })),
          { type: 'separator' },
          { label: 'FocusOn 열기', click: showMainWindow },
          { label: 'FocusOn 종료', role: 'quit' },
        ]))
      }, app.isPackaged ? createWidgetPublisher(process.resourcesPath) : () => {})
      progressSurfaces.setAuth(authStore.getSnapshot())
      const refresh = () => { void progressSurfaces?.refresh() }
      app.on('browser-window-focus', refresh)
      powerMonitor.on('resume', refresh)
      const poll = setInterval(refresh, 60_000)
      app.once('will-quit', () => { clearInterval(poll); tray.destroy() })
    }
    registerGoalIpc(() => mainWindow, rendererUrl, authService ? new GoalService(authService) : null)
    const sessionReady = { screen: screenReady, notification: () => notificationReadiness.isConfirmed() }
    let lastSession: SessionSnapshot | null = null
    const demoTimer = new DemoPokiTimer(showDemoPoki)
    demoPoki = demoTimer
    powerMonitor.on('suspend', () => demoTimer.cancel())
    app.once('will-quit', () => {
      demoTimer.cancel()
      if (demoActive) globalShortcut.unregister(demoShortcut)
    })
    sessionRuntime = authService ? new SessionRuntime(authService, (snapshot, trigger) => {
      demoTimer.update(snapshot?.status === 'RUNNING' ? snapshot.sessionId : null,
        demoActive && trigger === 'start' && snapshot?.sessionId !== lastSession?.sessionId
          && sessionRuntime?.sessionOptions().interventionLevel === 'ACTIVE')
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(SESSION_CHANNELS.changed, snapshot)
      const disconnected = disconnectedNotice(lastSession, snapshot)
      if (disconnected) void showFloating(disconnected)
      else if (pendingShow && (snapshot?.status !== 'RUNNING' || snapshot.sessionId !== lastSession?.sessionId || pendingShow.interventionId === DISCONNECTED_ID)) hideFloating()
      if (!snapshot || snapshot.status === 'ENDED' || snapshot.status === 'ABANDONED' || snapshot.sessionId !== lastSession?.sessionId) watcher?.reset()
      if ((snapshot?.status === 'ENDED' || snapshot?.status === 'ABANDONED')
        && (lastSession?.sessionId !== snapshot.sessionId || lastSession.status !== snapshot.status)) {
        void progressSurfaces?.refresh(true)
      }
      lastSession = snapshot
    }, sessionReady) : null
    const runtime = sessionRuntime
    const sessionService = authService && runtime ? new SessionService(authService, sessionReady.screen, sessionReady.notification, runtime) : null
    registerSessionIpc(() => mainWindow, rendererUrl, sessionService, runtime)
    const reminderReceipt = path.join(app.getPath('userData'), 'pre-distraction-reminder.txt')
    const reminder = runtime && reportService && sessionService ? new PreDistractionReminder({
      session: () => runtime.snapshot(),
      account: () => authStore.getSnapshot().user?.userId ?? null,
      estimate: () => reportService.getReminderEstimate(),
      enabled: async () => {
        if (!sessionReady.notification() || !Notification.isSupported()) return false
        const settings = await sessionService.getFocusSettings()
        return settings.success && (settings.data.preDistractionReminderEnabled ?? true) && sessionReady.notification()
      },
      deliver: (account, sessionId) => {
        const key = createHash('sha256').update(JSON.stringify([apiBaseUrl, account, sessionId])).digest('hex')
        // 가장 최근에 보낸 회차만 남겨 앱 재시작 후 같은 알림을 반복하지 않는다.
        if (existsSync(reminderReceipt) && readFileSync(reminderReceipt, 'utf8') === key) return
        writeFileSync(`${reminderReceipt}.tmp`, key, { mode: 0o600 })
        renameSync(`${reminderReceipt}.tmp`, reminderReceipt)
        const notification = new Notification({ title: 'FocusOn', body: '곧 평소에 흐트러지던 시간이야. 5분만 더 버텨 볼까?' })
        notification.on('click', () => {
          const current = runtime.snapshot()
          if (current?.sessionId !== sessionId || !['RUNNING', 'PAUSED', 'AUTO_PAUSED', 'AWAITING_END_CONFIRMATION'].includes(current.status)
            || authStore.getSnapshot().user?.userId !== account) return
          app.focus({ steal: true })
          showMainWindow()
          void mainWindow?.loadURL(new URL('session/', rendererUrl).toString()).catch(() => {
            log('WARN', 'api.request.fail', { component: 'reminder', path: '/session/', code: 'LOCAL_APP_ERROR' })
          })
        })
        notification.show()
      },
      onError: () => log('WARN', 'api.request.fail', { component: 'reminder', code: 'LOCAL_APP_ERROR' }),
    }) : null
    const excludedApps = new ExcludedApps(path.join(app.getPath('userData'), 'excluded-apps.json'))
    const helper = process.platform === 'darwin'
      ? new ObserverHelper(app.isPackaged ? path.join(process.resourcesPath, 'focuson-observer') : path.join(app.getAppPath(), 'build/native/focuson-observer'))
      : null
    registerAnalysisIpc(() => mainWindow, rendererUrl, excludedApps, helper)
    app.on('will-quit', () => helper?.dispose())
    const observer = new ScreenObserver({ selfPid: process.pid, isExcluded: (bundleId) => excludedApps.has(bundleId), now: () => performance.now(), wallClock: () => new Date() })
    // 관측은 바로 서버로 보내고 Desktop에 쌓아 두지 않는다(결정 024). 창 제목은 로그에 남기지 않는다.
    const sender = authService ? new AnalysisSender(authService, path.join(app.getPath('userData'), 'analysis-sequence.json')) : null
    // 지금 앞에 떠 있는 화면(전경 context)을 서버에 알린다(#182). 알림은 이 context 기준으로만 만들어지고 표시된다.
    const context = authService ? new ObservationContext(authService, path.join(app.getPath('userData'), 'observation-context.json')) : null
    let observing = false
    let frontChrome = false
    const chromeCameraReady = () => {
      const guard = context?.currentChromeGuard()
      // 확장 판정 전(null)에도 켠다. 끄면 탭을 바꿀 때마다 휴대폰 이탈 누적이 지워진다(#435).
      return !frontChrome || guard !== 'PRIVACY_BLOCKED'
    }
    // 맨 앞 창이 전체 화면인지. 바뀌면 떠 있는 포키도 바닥 위치를 다시 맞춘다(#225).
    let frontFullScreen = false
    // 카메라 분석(#222). 화면 판정은 같은 화면(key)일 때만 최신으로 본다. 화면이 바뀌면 이전 판정은 쓰지 않는다.
    let latestScreen: { key: string; relation: string } | null = null
    const cameraMonitor = new CameraMonitor(() => performance.now())
    let cameraOn = false
    let cameraBusy = false
    let floatingWindow: BrowserWindow | null = null
    let floatingReady = false
    let floatingLoad: Promise<boolean> | null = null
    let floatingBackdrop = false
    let pendingShow: FloatingShow | null = null
    let offTaskResponded = false
    let lastActiveArt: 1 | 2 | 3 | null = null

    function showDemoPoki(expectedSessionId?: string): void {
      const session = runtime?.snapshot()
      if (!runtime || !session || pendingShow || !demoActive || session.status !== 'RUNNING'
        || (expectedSessionId && session.sessionId !== expectedSessionId)) return
      const canShow = () => {
        const current = runtime.snapshot()
        return demoActive && !isQuitting && screenReady() && current?.sessionId === session.sessionId
          && current.status === 'RUNNING' && !current.busy
      }
      const { interventionLevel: level } = runtime.sessionOptions()
      void showFloating({
        interventionId: DEMO_POKI_ID, kind: 'OFF_TASK', sessionId: session.sessionId,
        level, goalText: session.goalText, ...COPY[level],
      }, undefined, canShow).catch(() => {
        log('WARN', 'api.request.fail', { component: 'intervention', code: 'LOCAL_APP_ERROR' })
      })
    }

    async function showFloating(raw: FloatingShow, selectStage = (): OffTaskPresentation['stage'] | undefined => undefined, canShow = () => true): Promise<boolean> {
      if (!canShow()) return false
      const stage = selectStage() ?? nextOffTaskStage(raw.level, 0).stage
      let payload = raw
      if (payload.kind === 'OFF_TASK') {
        let presentation: OffTaskPresentation
        if (stage === 'active') {
          const arts = ([1, 2, 3] as const).filter((art) => art !== lastActiveArt)
          presentation = { stage, art: arts[Math.floor(Math.random() * arts.length)] }
        } else if (stage === 'normal') {
          presentation = { stage }
        } else {
          presentation = { stage, side: Math.random() < .5 ? 'left' : 'right' }
        }
        payload = { ...payload, presentation }
      }

      const backdrop = hasFloatingBackdrop(payload)
      if (floatingWindow && !floatingWindow.isDestroyed() && backdrop !== floatingBackdrop) floatingWindow.destroy()
      pendingShow = payload
      offTaskResponded = false
      if (!floatingWindow || floatingWindow.isDestroyed()) {
        const window = createFloatingWindow(path.join(__dirname, '../preload/index.cjs'), backdrop)
        floatingWindow = window
        floatingBackdrop = backdrop
        floatingReady = false
        window.webContents.on('render-process-gone', () => {
          if (window === floatingWindow && !window.isDestroyed()) window.destroy()
        })
        window.on('closed', () => {
          if (floatingWindow !== window) return
          floatingWindow = null
          floatingReady = false
          floatingLoad = null
          pendingShow = null
        })
        let timeout: ReturnType<typeof setTimeout>
        const expired = new Promise<false>((resolve) => {
          timeout = setTimeout(() => {
            resolve(false)
            if (!window.isDestroyed()) window.destroy()
          }, 4000)
        })
        const loaded = window.loadURL(new URL('floating/', rendererUrl).toString()).then(() => {
          if (window !== floatingWindow || window.isDestroyed()) return false
          floatingReady = true
          return true
        }, () => {
          if (!window.isDestroyed()) window.destroy()
          return false
        })
        floatingLoad = Promise.race([loaded, expired]).finally(() => clearTimeout(timeout))
      }

      const window = floatingWindow
      if (!window || (!floatingReady && !await floatingLoad) || window !== floatingWindow || window.isDestroyed() || pendingShow !== payload) return false
      if (!canShow()) {
        hideFloating()
        return false
      }
      const selected = selectStage()
      if (selected && selected !== stage) return showFloating(raw, selectStage, canShow)
      if (floatingBackdrop) window.setVibrancy('hud')
      window.setIgnoreMouseEvents(!floatingBackdrop, { forward: true })
      window.webContents.send(INTERVENTION_CHANNELS.show, payload)
      window.showInactive()
      pinFloatingWindow(window, payload)
      sendLift(window)
      if (!window.isVisible()) return false
      if (payload.presentation?.stage === 'active') lastActiveArt = payload.presentation.art
      return true
    }
    screen.on('display-metrics-changed', () => {
      if (!floatingWindow?.isVisible() || !pendingShow) return
      pinFloatingWindow(floatingWindow, pendingShow)
      sendLift(floatingWindow)
    })

    /** Dock이 보이면 Dock 높이만큼, 전체 화면 앱이라 Dock이 숨겨지면 0만큼 포키를 올린다. Dock 자동 숨기기면 둘 다 0이다. */
    function sendLift(window: BrowserWindow): void {
      const display = screen.getPrimaryDisplay()
      const dock = display.bounds.y + display.bounds.height - (display.workArea.y + display.workArea.height)
      window.webContents.send(INTERVENTION_CHANNELS.lift, frontFullScreen ? 0 : Math.max(0, dock))
    }
    /** 맨 앞 창의 전체 화면 여부를 다시 보고, 바뀌었으면 떠 있는 포키 자리를 옮긴다. */
    let placing = false
    async function refreshPlacement(): Promise<void> {
      if (!helper || placing) return
      placing = true
      try {
        // 도우미가 답하지 못하면(null) 전체 화면 여부를 모르는 것이라 지금 자리를 그대로 둔다.
        const front = parseFrontmost(await helper.request('frontmost', { timeoutMs: 500 }))
        if (!front) return
        const fullScreen = front.fullScreen === true
        if (fullScreen === frontFullScreen) return
        frontFullScreen = fullScreen
        if (pendingShow && floatingWindow && !floatingWindow.isDestroyed()) sendLift(floatingWindow)
      } finally {
        placing = false
      }
    }
    /**
     * F07: 실행 중이던 세션을 서버가 Chrome 쪽 이유로 멈췄을 때만 포키로 알린다(floating-poki.html disconnected).
     * 화면 기록 권한은 Desktop이 직접 멈추고 집중 화면이 안내하므로 띄우지 않는다. 이유를 모르면 추측하지 않고 띄우지 않는다.
     */
    function disconnectedNotice(prev: SessionSnapshot | null, next: SessionSnapshot | null): FloatingShow | null {
      if (prev?.status !== 'RUNNING' || next?.status !== 'AUTO_PAUSED' || next.sessionId !== prev.sessionId) return null
      const base = { interventionId: DISCONNECTED_ID, kind: 'DISCONNECTED' as const, level: 'NORMAL' as const, goalText: next.goalText }
      if (next.pauseReason === 'EXTENSION_UNLINKED') return { ...base, say: 'Chrome 연결이 끊겼어요.', sub: '집중을 잠시 멈췄어요.\n앱에서 다시 연결해 주세요.' }
      if (next.pauseReason === 'REQUIRED_PERMISSION' && next.error === null) return { ...base, say: '사이트 접근이 꺼졌어요.', sub: '집중을 잠시 멈췄어요.\nChrome에서 다시 허용해 주세요.' }
      return null
    }
    function hideFloating(): void {
      pendingShow = null
      if (floatingWindow && !floatingWindow.isDestroyed()) {
        floatingWindow.setIgnoreMouseEvents(true, { forward: true })
        if (floatingReady) floatingWindow.webContents.send(INTERVENTION_CHANNELS.show, null)
        floatingWindow.hide()
      }
    }
    async function openAddGoal(sessionId?: string): Promise<boolean> {
      const session = runtime?.snapshot()
      if (!sessionId || session?.sessionId !== sessionId || session.status !== 'RUNNING'
        || !session.goalVersion || (session.goals?.length ?? 3) >= 3) return false
      app.focus({ steal: true })
      showMainWindow()
      const destination = new URL('session/', rendererUrl)
      destination.searchParams.set('addGoal', sessionId)
      if (!mainWindow) return false
      try {
        await mainWindow.loadURL(destination.toString())
        return true
      } catch {
        log('WARN', 'api.request.fail', { component: 'intervention', path: '/session/', code: 'LOCAL_APP_ERROR' })
        return false
      }
    }

    const watcher = authService && runtime ? new InterventionWatcher({
      auth: authService,
      show: showFloating,
      notify: (payload, sound) => {
        if (!Notification.isSupported()) return false
        const notification = new Notification({ title: 'FocusOn', body: `${payload.say} ${payload.sub}`, silent: !sound })
        if (payload.kind === 'GOAL_ADD') notification.on('click', () => { void openAddGoal(payload.sessionId) })
        notification.show()
        return true
      },
      pause: () => runtime.pause('USER'),
      isCurrent: (sessionId) => { const current = runtime.snapshot(); return current?.status === 'RUNNING' && current.sessionId === sessionId },
      currentContext: () => context?.currentId() ?? null,
      journalFile: path.join(app.getPath('userData'), 'intervention-receipts.json'),
    }) : null
    ipcMain.on(INTERVENTION_CHANNELS.interactive, (event, interactive: unknown) => {
      // 포키 창이 보낸 boolean만 받는다. 다른 창이 클릭 통과를 바꾸지 못하게 한다.
      if (!floatingWindow || floatingWindow.isDestroyed() || event.sender !== floatingWindow.webContents || typeof interactive !== 'boolean') return
      if (!pendingShow || offTaskResponded) return
      if (!floatingBackdrop) floatingWindow.setIgnoreMouseEvents(!interactive, { forward: true })
      // 비활성 창이라 CSS 커서가 안 먹는다. 포키·버튼 위면 손가락, 벗어나면 기본 화살표로 직접 바꾼다(#246).
      void helper?.request('cursor', { kind: interactive ? 'pointer' : 'arrow', timeoutMs: 300 })
    })
    ipcMain.handle(INTERVENTION_CHANNELS.act, async (event, ...args: unknown[]) => {
      if (args.length !== 1 || !isActInput(args[0]) || !isTrustedAuthSender(event, floatingWindow, rendererUrl)) return { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } }
      const { interventionId, action } = args[0]
      const shown = pendingShow
      if (!shown || shown.interventionId !== interventionId || !floatingWindow) return { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } }
      if (shown.kind === 'OFF_TASK') {
        if (action === 'ACK' && offTaskResponded) {
          hideFloating()
        } else if (!offTaskResponded && (action === 'RECENTER' || action === 'CLOSE' || (action === 'NOT_OFF_TASK' && interventionId !== CAMERA_ID && interventionId !== DEMO_POKI_ID))) {
          offTaskResponded = true
          floatingWindow.setIgnoreMouseEvents(true, { forward: true })
          if (floatingBackdrop) floatingWindow.setVibrancy(null, { animationDuration: 1000 })
          void helper?.request('cursor', { kind: 'arrow', timeoutMs: 300 })
          if (interventionId !== CAMERA_ID && interventionId !== DEMO_POKI_ID) await watcher?.act(interventionId, action).catch(() => {})
        } else {
          return { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } }
        }
        return { success: true, data: { done: true } }
      }
      // F07은 서버 알림이 아니라 기록하지 않는다. 앱 열기는 FocusOn 창을 앞으로 가져온다.
      if (interventionId === DISCONNECTED_ID) {
        hideFloating()
        // [주의] macOS에서 창 focus()만으로는 비활성 앱이 앞으로 오지 않는다. 사용자가 누른 버튼이라 앱을 직접 활성화한다.
        if (action === 'OPEN_APP') { app.focus({ steal: true }); showMainWindow() }
        return { success: true, data: { done: true } }
      }
      if (shown.kind === 'GOAL_ADD' && action !== 'OPEN_APP' && action !== 'CLOSE') {
        return { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } }
      }
      if (shown.kind === 'GOAL_ADD' && action === 'OPEN_APP' && !await openAddGoal(shown.sessionId)) {
        return { success: false, error: { code: 'LOCAL_APP_ERROR', retryable: true } }
      }
      const done = await watcher?.act(interventionId, action).catch(() => action !== 'REST') ?? true
      // 잠시 쉬기에서 일시정지에 실패하면 창을 그대로 두고 포키 창이 안내한다. 확인했어는 같은 창에서 목표 안내로 이어진다.
      if (!done) return { success: false, error: { code: 'SESSION_PAUSE_FAILED', retryable: true } }
      if (pendingShow === shown) hideFloating()
      return { success: true, data: { done: true } }
    })

    // [유지보수] 창을 숨겨도 Main에서 목표 시간 도달(1초)과 서버 생존 신호(10초, 학습 세션 설계서·세션 상태 전이 정책)를 계속 처리한다.
    if (runtime) {
      setInterval(() => {
        if (runtime.tick()) {
          const sessionId = runtime.snapshot()?.sessionId
          notifySessionTarget(() => {
            if (!sessionId || runtime.snapshot()?.sessionId !== sessionId) return
            app.focus({ steal: true })
            showMainWindow()
            void mainWindow?.loadURL(new URL('session/', rendererUrl).toString()).catch(() => {
              log('WARN', 'api.request.fail', { component: 'session', path: '/session/', code: 'LOCAL_APP_ERROR' })
            })
          })
        }
        // 세션이 RUNNING일 때만 맨 앞 앱을 본다(결정 024). 멈추면 15초 계산을 처음부터 다시 한다.
        const session = runtime.snapshot()
        void reminder?.tick()
        if (session?.status !== 'RUNNING') {
          observer.reset(); context?.reset(); frontChrome = false; runtime.setScreenNotice(null); return
        }
        if (!helper || observing) return
        observing = true
        void helper.request('frontmost')
          .then((reply) => {
            // [주의] 확인하는 사이 세션이 멈췄거나 바뀌었으면 그 결과는 버린다. 멈춘 동안의 앱 정보를 보내지 않는다.
            const current = runtime.snapshot()
            if (current?.status !== 'RUNNING' || current.sessionId !== session.sessionId) return
            const front = parseFrontmost(reply)
            const fullScreen = front?.fullScreen === true
            if (front && fullScreen !== frontFullScreen) {
              frontFullScreen = fullScreen
              if (pendingShow && floatingWindow && !floatingWindow.isDestroyed()) sendLift(floatingWindow)
            }
            // 맨 앞 앱이 바뀌면 15초를 기다리지 않고 바로 전경 context를 바꾼다. Chrome은 Extension이 관측을 맡는다.
            // Chrome은 탭마다 보호 상태를 따로 받아야 해서 제목까지 본다. 다른 앱은 제목만 바뀌어도 같은 창이다(#434).
            const foreground = front?.bundleId ? `${front.bundleId}\n${CHROME.has(front.bundleId) ? front.windowTitle ?? '' : front.windowId ?? front.windowTitle ?? ''}` : null
            const wasChrome = frontChrome
            if (front?.bundleId) frontChrome = CHROME.has(front.bundleId)
            void context?.update(session.sessionId, foreground, !foreground ? 'NONE' : frontChrome ? 'EXTENSION' : 'DESKTOP')
            if (frontChrome) {
              const guard = context?.currentChromeGuard()
              runtime.setScreenNotice(guard === 'EXCLUDED_SITE' ? 'EXCLUDED_SITE' : guard === 'PRIVACY_BLOCKED' ? 'CHROME_PROTECTED' : null)
              void context?.refreshChromeGuard().catch(() => {
                log('WARN', 'api.request.fail', { component: 'observation-context', code: 'LOCAL_APP_ERROR' })
              })
            }
            const previousKey = observer.currentKey()
            const observation = observer.observe(front)
            const key = observer.currentKey()
            if (!frontChrome && front && key && key !== previousKey) {
              const notice = observer.screenNotice(front)
              runtime.setScreenNotice(notice)
              latestScreen = notice === 'PRIVACY' ? { key, relation: 'PRIVACY_BLOCKED' } : null
            } else if (!frontChrome && wasChrome) runtime.setScreenNotice(null)
            if (!observation || !sender) return
            // 관측한 시점의 context를 분석 요청에 붙인다. 화면이 바뀌는 중이면 붙이지 않는다(서버가 정책에 쓰지 않음).
            const observedContext = context?.currentId() ?? null
            void analyzeObservation({
              send: async (sessionId, next) => {
                // OCR에서 보호 화면을 찾으면 서버 응답을 기다리지 않고 표시한다.
                if (next.guardStatus === 'PRIVACY_BLOCKED' && key) {
                  runtime.setScreenNotice('PRIVACY')
                  latestScreen = { key, relation: 'PRIVACY_BLOCKED' }
                }
                const run = await sender.send(sessionId, next, observedContext)
                const current = runtime.snapshot()
                if (!next.guardStatus && run?.relation && key && key === observer.currentKey()
                  && current?.status === 'RUNNING' && current.sessionId === sessionId) latestScreen = { key, relation: run.relation }
                return run
              },
              // 창 캡처·Vision OCR은 몇 초 걸릴 수 있다. 글자만 받고 이미지는 도우미 안에서 버린다.
              ocr: async (windowId) => {
                const result = await helper.request('ocr', { windowId, timeoutMs: 5000 })
                return typeof result?.text === 'string' ? result.text : null
              },
              stillShowing: (key, sessionId) => {
                const current = runtime.snapshot()
                return observer.currentKey() === key && current?.status === 'RUNNING' && current.sessionId === sessionId
              },
              now: () => new Date(),
            }, session.sessionId, observation)
          })
          .finally(() => { observing = false })
      }, 1000)
      // 포키가 떠 있는 동안에만 0.25초마다 전체 화면 여부를 본다. 화면을 바꾼 직후 자리를 빨리 맞춘다(#225).
      setInterval(() => { if (pendingShow && floatingWindow?.isVisible()) void refreshPlacement() }, 250)
      // 카메라는 2초마다 한 번 본다(설계서 7.3 샘플링). RUNNING·카메라 켬·권한 허용·보호 화면 아님일 때만 켜고, 아니면 바로 해제한다.
      setInterval(() => {
        const session = runtime.snapshot()
        const cameraScreenKey = observer.currentKey()
        const screenNow = latestScreen && latestScreen.key === cameraScreenKey ? latestScreen.relation : null
        const enabled = session?.status === 'RUNNING' && cameraScreenKey !== null && runtime.sessionOptions().cameraAnalysisEnabled && screenNow !== 'PRIVACY_BLOCKED' && chromeCameraReady()
        const wanted = enabled && !!helper && mediaStatus('camera') === 'granted'
        if (!wanted) {
          runtime.setCameraOff(enabled)
          if (cameraOn) {
            cameraOn = false
            log('INFO', 'state.transition', { component: 'camera', from: cameraMonitor.current(), to: 'CAMERA_PAUSED' })
            cameraMonitor.reset()
            void helper?.request('cameraStop')
          }
          return
        }
        if (cameraBusy || !helper) return
        cameraBusy = true
        cameraOn = true
        void helper.request('camera', { timeoutMs: 1500 }).then((reply) => {
          const current = runtime.snapshot()
          if (current?.status !== 'RUNNING' || current.sessionId !== session?.sessionId || !cameraOn || !chromeCameraReady()
            || observer.currentKey() !== cameraScreenKey) return
          const before = cameraMonitor.current()
          const { state, alert } = cameraMonitor.update(parseCameraReply(reply), { screenRelated: screenNow === 'RELATED', canShow: pendingShow === null })
          // 상태가 바뀔 때만 남긴다. 얼굴·시선 값은 남기지 않는다.
          if (state !== before) log('INFO', 'state.transition', { component: 'camera', from: before, to: state })
          runtime.setCameraOff(state === 'LOCAL_CAMERA_UNAVAILABLE')
          if (!alert) return
          const level = runtime.sessionOptions().interventionLevel
          void showFloating({ interventionId: CAMERA_ID, kind: 'OFF_TASK', level, goalText: current.goalText, ...COPY[level] })
          log('INFO', 'notify.fire', { component: 'camera', interventionType: 'CAMERA_AWAY', channels: ['MOLE_UI'] })
        }).finally(() => { cameraBusy = false })
      }, 2000)
      setInterval(() => {
        // 세션 중 화면 기록 권한이 꺼지면 바로 멈춘다(Notion 화면 분석 7.2).
        if (runtime.snapshot()?.status === 'RUNNING' && mediaStatus('screen') !== 'granted') runtime.screenPermissionLost()
        // 확정된 전경 context가 있을 때만 heartbeat에 붙여 lease(30초)를 이어 간다.
        const heartbeatContext = context?.currentId() ?? null
        // 서버는 heartbeat를 받을 때 알림을 만든다. 그래서 heartbeat 응답 직후에 바로 조회하고, 5초 뒤 한 번 더 본다.
        // 포키는 딴짓 시작부터 강도 기준 시간(적극 30초) 안에 떠야 해서 전달 지연을 5초 안으로 줄인다.
        const pollAlerts = () => {
          const current = runtime.snapshot()
          if (current?.status === 'RUNNING') void watcher?.poll(current.sessionId, current.goalText, runtime.sessionOptions())
          else if (pendingShow?.kind === 'DISCONNECTED') hideFloating()
        }
        void runtime.heartbeat(heartbeatContext).then((ok) => { if (ok && heartbeatContext) context?.renewed(heartbeatContext) }).finally(pollAlerts)
        setTimeout(pollAlerts, 5_000)
      }, 10_000)
    }
    createMainWindow()
    void authService?.restore()
  })
}
