import { createHash } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, crashReporter, Menu, nativeImage, nativeTheme, net, Notification, powerMonitor, powerSaveBlocker, protocol, shell, Tray } from 'electron'
import {
  APP_HOST,
  DEV_RENDERER_URL,
  PROD_RENDERER_URL,
  isAllowedNavigation,
  resolveRendererFile,
} from './renderer-path.cjs'
import { AuthSessionStore, registerAuthIpc } from './auth-ipc.cjs'
import { AUTH_CHANNELS } from '../shared/auth-contract.cjs'
import { GoogleOAuthFlow } from './google-oauth.cjs'
import { AuthApiClient, resolveAuthApiBaseUrl } from './auth-api.cjs'
import { createApiKeepAliveFetch } from './api-keepalive-fetch.cjs'
import { createLogger, initLogger, log } from './logger.cjs'
import { installMainErrorGuard } from './main-error-guard.cjs'
import { pruneCrashDumps, startCrashReporter, CRASH_CODES } from './crash-reporter.cjs'
import { MacKeychainRefreshTokenVault } from './auth-keychain.cjs'
import { getDesktopDeviceName, getInstallationId } from './desktop-identity.cjs'
import { AuthService } from './auth-service.cjs'
import { mediaStatus, registerPermissionIpc } from './permission-ipc.cjs'
import { OnboardingService } from './onboarding-service.cjs'
import { registerRendererWarningIpc } from './renderer-warning-ipc.cjs'
import { Telemetry } from './telemetry.cjs'
import { registerTelemetryIpc } from './telemetry-ipc.cjs'
import { registerOnboardingIpc } from './onboarding-ipc.cjs'
import { ReportService, registerReportIpc } from './report-ipc.cjs'
import { ProgressSurfaces, progressMenuLines } from './progress-surfaces.cjs'
import { createWidgetPublisher } from './widget-publisher.cjs'
import { GoalService, registerGoalIpc } from './goal-ipc.cjs'
import { SessionService, registerSessionIpc } from './session-ipc.cjs'
import { PreDistractionReminder } from './pre-distraction-reminder.cjs'
import { NotificationReadiness } from './notification-readiness.cjs'
import { SessionOptionsStore, SessionRuntime } from './session-runtime.cjs'
import { createMainWindowRecovery } from './main-window-recovery.cjs'
import { showRetainedNotification } from './retained-notification.cjs'
import { SESSION_CHANNELS, type SessionSnapshot } from '../shared/session-contract.cjs'
import { ExcludedApps } from './excluded-apps.cjs'
import { ObserverHelper } from './observer-helper.cjs'
import { ScreenObserver } from './screen-observer.cjs'
import { ObservationContext } from './observation-context.cjs'
import { AnalysisSender } from './analysis-sender.cjs'
import { registerAnalysisIpc } from './analysis-ipc.cjs'
import { SettingsService, ThemePreference, registerSettingsIpc } from './settings-ipc.cjs'
import { CameraMonitor } from './camera-monitor.cjs'
import { createFloatingController, type FloatingController } from './floating-controller.cjs'
import { startSessionMonitoringLoop } from './session-monitoring-loop.cjs'
import { UPDATE_CHANNELS } from '../shared/update-contract.cjs'
import { AppUpdaterController, createElectronUpdaterDriver } from './app-updater.cjs'
import { registerUpdateIpc } from './update-ipc.cjs'
import { scheduleUpdateChecks } from './update-schedule.cjs'

const useProductionRenderer = app.isPackaged || process.env.FOCUSON_RENDERER_MODE === 'production'
const rendererUrl = useProductionRenderer ? PROD_RENDERER_URL : DEV_RENDERER_URL
// 패키지 앱에는 .env가 없어 빌드할 때 넣은 값을 쓴다(scripts/write-build-config.cjs). 개발 실행은 환경 변수가 우선한다.
const LEGAL_URLS = new Set(['https://focuson-landing.vercel.app/terms', 'https://focuson-landing.vercel.app/privacy'])
const buildConfig: { apiBaseUrl?: string; googleClientId?: string; posthogKey?: string } = (() => {
  try { return JSON.parse(readFileSync(path.join(__dirname, '../build-config.json'), 'utf8')) } catch { return {} }
})()

// 사용 통계(PostHog). 키가 없는 개발·QA 빌드에서는 아무것도 보내지 않는다. whenReady에서 만든다.
let telemetry: Telemetry | null = null

// 잡히지 않은 예외·거부는 코드만 남긴다. 로거는 whenReady에서 연결되므로 그 전 오류는 기록되지 않는다.
installMainErrorGuard()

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
  // 네이티브 크래시 덤프는 기기에만 남긴다(업로드 없음). userData 지정 뒤·창 생성 전에 시작해야 렌더러·GPU도 잡힌다.
  const crashReporterStarted = startCrashReporter(crashReporter)
  let mainWindow: BrowserWindow | null = null
  let sessionRuntime: SessionRuntime | null = null
  let isQuitting = false
  let updateInstalling = false
  let progressSurfaces: ProgressSurfaces | null = null
  const authStore = new AuthSessionStore((snapshot) => {
    // 로그아웃하면 Main에 남은 세션 타이머를 비운다.
    if (snapshot.status === 'SIGNED_OUT') {
      sessionRuntime?.reset()
      // 이전 계정의 동의 선택·기기 식별자·보내지 못한 이벤트를 비운다(렌더러 once 표시는 SIGNED_OUT 수신 때 지운다).
      telemetry?.resetOnSignOut()
    } else if (snapshot.status === 'SIGNED_IN' && snapshot.onboardingStatus === 'COMPLETED') {
      // 서버가 필수 동의를 확인한 계정은 동의 문서 버전이 올라 꺼진 통계를 다시 켠다.
      telemetry?.restoreLapsedConsent()
    }
    progressSurfaces?.setAuth(snapshot)
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(AUTH_CHANNELS.sessionChanged, snapshot)
    }
  })
  let authService: AuthService | null = null
  // AuthApiClient가 먼저 만들어지고 updater는 나중에 만들어져서 늦게 연결한다.
  let appUpdater: AppUpdaterController | null = null
  const googleClientId = process.env.FOCUSON_GOOGLE_CLIENT_ID?.trim() || buildConfig.googleClientId
  const oauthFlow = googleClientId ? new GoogleOAuthFlow({
    clientId: googleClientId,
    openBrowser: (url) => shell.openExternal(url),
    onOutcome: (outcome) => {
      if (authService) {
        // 브라우저에서 돌아온 로그인이 성공했을 때만 앱 창을 앞으로 가져온다. 실패·취소·시작 복구에서는 포커스를 뺏지 않는다.
        void authService.handleOAuthOutcome(outcome).then((signedIn) => {
          if (!signedIn) return
          app.focus({ steal: true })
          showMainWindow()
        })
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

    const recovery = createMainWindowRecovery({
      isQuitting: () => isQuitting,
      isDestroyed: () => window.isDestroyed(),
      getUrl: () => window.webContents.getURL(),
      reload: () => window.reload(),
      loadHome: () => {
        void window.loadURL(rendererUrl).catch(() => {
          log('WARN', 'api.request.fail', { component: 'main-window', path: '/', code: 'LOCAL_APP_ERROR' })
        })
      },
      log: (level, to, code) => log(level, 'state.transition', { component: 'main-window', from: 'ALIVE', to, code }),
    })

    window.webContents.on('render-process-gone', (_event, details) => {
      recovery.onRenderProcessGone(details.reason)
      telemetry?.track('render_process_gone', { reason: details.reason })
    })

    window.webContents.on('will-navigate', (event, targetUrl) => {
      if (!isAllowedNavigation(targetUrl, rendererUrl)) event.preventDefault()
    })

    window.webContents.on('will-redirect', (event, targetUrl) => {
      if (!isAllowedNavigation(targetUrl, rendererUrl)) event.preventDefault()
    })

    // 로그인 화면의 약관 링크만 기본 브라우저로 연다. 다른 새 창은 모두 막는다.
    window.webContents.setWindowOpenHandler(({ url }) => {
      if (LEGAL_URLS.has(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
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
    void window.loadURL(startUrl).catch(() => {
      log('WARN', 'api.request.fail', { component: 'main-window', path: '/', code: 'LOCAL_APP_ERROR' })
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
    const fileLogger = createLogger(path.join(app.getPath('userData'), 'logs', 'focuson.log'), { echo: !app.isPackaged })
    // ERROR 로그에 이미 남기는 오류 코드만 main_error로 센다(상태 전이는 도착 상태 이름, 예: RENDERER_CRASH_LOOP). 코드 형식이 아니면 허용 목록이 버린다.
    initLogger((level, event, fields) => {
      fileLogger(level, event, fields)
      const code = event === 'state.transition' ? fields?.to : fields?.code
      if (level === 'ERROR' && typeof code === 'string') telemetry?.track('main_error', { code })
    })
    // 로거가 연결된 뒤에야 시작 실패를 남길 수 있다. WARN만 쓴다(ERROR는 main_error 통계로 센다).
    if (!crashReporterStarted) log('WARN', 'state.transition', { component: 'crash', code: CRASH_CODES.start })
    pruneCrashDumps(app.getPath('crashDumps'))
    telemetry = new Telemetry({
      file: path.join(app.getPath('userData'), 'telemetry.json'),
      apiKey: process.env.FOCUSON_POSTHOG_KEY?.trim() || buildConfig.posthogKey || null,
      host: 'https://us.i.posthog.com',
      appVersion: app.getVersion(),
      osVersion: process.getSystemVersion(),
      log: (code) => log('WARN', 'api.request.fail', { component: 'telemetry', code }),
    })
    if (telemetry.firstRun) telemetry.track('app_first_launch')
    // 종료 직전에 남은 통계를 짧게 보낸다. 업데이트 재시작 중에는 종료를 늦추지 않는다.
    let telemetryFlushedOnQuit = false
    app.on('will-quit', (event) => {
      if (telemetryFlushedOnQuit || updateInstalling || !telemetry) { telemetry?.dispose(); return }
      telemetryFlushedOnQuit = true
      event.preventDefault()
      // [주의] 보낼 통계가 없으면 바로 끝난다. will-quit 처리 중에 부른 app.quit()은 무시되므로 다음 차례로 미룬다.
      void telemetry.flushBeforeQuit().catch(() => {}).finally(() => { telemetry?.dispose(); setImmediate(() => app.quit()) })
    })
    // 집중 중에는 Mac이 잠들지 않게 하고(RUNNING 동안만), 절전·화면 잠금 때는 세션을 바로 멈춘다.
    let sleepBlockerId: number | null = null
    const setSleepBlocker = (on: boolean) => {
      if (on && sleepBlockerId === null) sleepBlockerId = powerSaveBlocker.start('prevent-app-suspension')
      else if (!on && sleepBlockerId !== null) {
        if (powerSaveBlocker.isStarted(sleepBlockerId)) powerSaveBlocker.stop(sleepBlockerId)
        sleepBlockerId = null
      }
    }
    app.on('before-quit', () => setSleepBlocker(false))
    powerMonitor.on('lock-screen', () => { void sessionRuntime?.pauseForSystem() })
    // 절전 시간을 집중 시간에 넣을지는 아직 정하지 않았다. 판단 근거로 쓰도록 두 시계의 차이만 남긴다.
    let suspendedAt: { mono: number; wall: number } | null = null
    powerMonitor.on('suspend', () => {
      suspendedAt = { mono: performance.now(), wall: Date.now() }
      void sessionRuntime?.pauseForSystem()
      log('INFO', 'power.suspend', { component: 'power' })
    })
    powerMonitor.on('resume', () => {
      const heldMono = suspendedAt ? Math.round(performance.now() - suspendedAt.mono) : null
      const heldWall = suspendedAt ? Date.now() - suspendedAt.wall : null
      log('INFO', 'power.resume', { component: 'power', heldMono, heldWall, sleepSuspected: heldMono !== null && heldWall !== null && heldWall - heldMono > 5_000 })
      suspendedAt = null
    })
    const apiBaseUrl = resolveAuthApiBaseUrl(process.env.FOCUSON_API_BASE_URL || buildConfig.apiBaseUrl)
    let authApi: AuthApiClient | null = null
    if (apiBaseUrl && process.platform === 'darwin') {
      authApi = new AuthApiClient(apiBaseUrl, createApiKeepAliveFetch(), {
        appVersion: app.getVersion(),
        onUpdateRequired: (minimum) => appUpdater?.markUpdateRequired(minimum),
      })
      authService = new AuthService(
        authStore,
        authApi,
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
    const settings = authService ? new SettingsService(authService, () => {
      void progressSurfaces?.refresh(true)
    }, (enabled) => { telemetry?.setEnabled(enabled) }) : null
    registerSettingsIpc(() => mainWindow, rendererUrl, settings, {
      get: () => nativeTheme.themeSource,
      set: (theme) => { themePreference.write(theme); nativeTheme.themeSource = theme },
    })
    const notificationReadiness = new NotificationReadiness(path.join(app.getPath('userData'), 'notification-readiness.json'))
    registerPermissionIpc(() => mainWindow, rendererUrl, notificationReadiness, { issue: () => cameraMonitor.issue(), clear: () => cameraMonitor.clearIssue() })
    // [주의] 화면 기록 준비 상태는 Renderer 주장이 아니라 Main이 macOS에서 직접 확인한 값으로 서버에 보낸다.
    const screenReady = () => mediaStatus('screen') === 'granted'
    const onboarding = authService ? new OnboardingService(authService, screenReady, () => {
      telemetry?.setEnabled(true)
    }) : null
    registerOnboardingIpc(() => mainWindow, rendererUrl, onboarding)
    registerRendererWarningIpc(() => mainWindow, rendererUrl)
    if (telemetry) registerTelemetryIpc(() => mainWindow, rendererUrl, telemetry)
    registerAuthIpc(() => mainWindow, rendererUrl, authStore, oauthFlow, authService)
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
    const isActiveStatus = (status: SessionSnapshot['status'] | undefined) => !!status && ['RUNNING', 'PAUSED', 'AUTO_PAUSED', 'AWAITING_END_CONFIRMATION'].includes(status)
    let floating: FloatingController | null = null
    sessionRuntime = authService ? new SessionRuntime(authService, (snapshot) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(SESSION_CHANNELS.changed, snapshot)
      floating?.handleSessionTransition(lastSession, snapshot)
      if ((snapshot?.status === 'ENDED' || snapshot?.status === 'ABANDONED')
        && (lastSession?.sessionId !== snapshot.sessionId || lastSession.status !== snapshot.status)) {
        void progressSurfaces?.refresh(true)
      }
      const wasActive = isActiveStatus(lastSession?.status)
      lastSession = snapshot
      setSleepBlocker(snapshot?.status === 'RUNNING')
      if (wasActive && !isActiveStatus(snapshot?.status)) appUpdater?.onSessionIdle()
    }, sessionReady, undefined, undefined, {
      clockOffsetMs: () => authApi?.clockOffsetMs() ?? 0,
      optionsStore: new SessionOptionsStore(path.join(app.getPath('userData'), 'session-options.json')),
    }) : null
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
        const shown = showRetainedNotification({ title: 'FocusOn', body: '곧 평소에 흐트러지던 시간이야. 5분만 더 버텨 볼까?' }, {
          onClick: () => {
            const current = runtime.snapshot()
            if (current?.sessionId !== sessionId || !['RUNNING', 'PAUSED', 'AUTO_PAUSED', 'AWAITING_END_CONFIRMATION'].includes(current.status)
              || authStore.getSnapshot().user?.userId !== account) return
            app.focus({ steal: true })
            showMainWindow()
            void mainWindow?.loadURL(new URL('session/', rendererUrl).toString()).catch(() => {
              log('WARN', 'api.request.fail', { component: 'reminder', path: '/session/', code: 'LOCAL_APP_ERROR' })
            })
          },
          onFailed: () => log('WARN', 'notify.fire', { component: 'reminder', code: 'LOCAL_NOTIFICATION_BLOCKED' }),
        })
        if (!shown) return
        writeFileSync(`${reminderReceipt}.tmp`, key, { mode: 0o600 })
        renameSync(`${reminderReceipt}.tmp`, reminderReceipt)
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
    const cameraMonitor = new CameraMonitor(() => performance.now())
    floating = createFloatingController({
      rendererUrl,
      preloadPath: path.join(__dirname, '../preload/index.cjs'),
      authService,
      runtime,
      authStore,
      helper,
      context,
      showMainWindow,
      getMainWindow: () => mainWindow,
      journalFile: path.join(app.getPath('userData'), 'intervention-receipts.json'),
    })
    if (runtime) {
      startSessionMonitoringLoop({
        runtime,
        reminder,
        helper,
        observer,
        sender,
        context,
        cameraMonitor,
        floating,
        showMainWindow,
        getMainWindow: () => mainWindow,
        rendererUrl,
      })
    }
    appUpdater = new AppUpdaterController({
      isPackaged: app.isPackaged,
      currentVersion: app.getVersion(),
      driver: app.isPackaged ? createElectronUpdaterDriver() : null,
      onStateChanged: (snapshot) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send(UPDATE_CHANNELS.stateChanged, snapshot)
        }
      },
      prepareForQuit: () => {
        isQuitting = true
        updateInstalling = true
      },
      // 재시작이 막히면(Squirrel.Mac 비동기 오류 등) 창을 숨기는 close 가드를 되살려 앱이 종료 상태에 갇히지 않게 한다.
      restoreAfterFailedInstall: () => {
        isQuitting = false
        updateInstalling = false
      },
      hasActiveSession: () => isActiveStatus(runtime?.snapshot()?.status),
      beforeInstall: async () => { await runtime?.pauseForSystem() },
      log: (level, event, fields) => log(level, event, fields),
      openExternal: (url) => shell.openExternal(url),
    })
    const updater = appUpdater
    registerUpdateIpc(() => mainWindow, rendererUrl, updater)
    const stopUpdateChecks = scheduleUpdateChecks(app.isPackaged, () => { void updater.checkForUpdates() })
    app.once('will-quit', () => {
      stopUpdateChecks()
      updater.dispose()
    })
    createMainWindow()
    void authService?.restore()
  })
}
