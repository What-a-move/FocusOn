import { app, BrowserWindow, ipcMain, screen } from 'electron'
import { AuthSessionStore, isTrustedAuthSender } from './auth-ipc.cjs'
import type { AuthService } from './auth-service.cjs'
import { activeDisplay, createFloatingWindow, hasFloatingBackdrop, pinFloatingWindow } from './floating-window.cjs'
import { COPY, InterventionWatcher, nextOffTaskStage } from './intervention-watcher.cjs'
import { log } from './logger.cjs'
import type { ObservationContext } from './observation-context.cjs'
import type { ObserverHelper } from './observer-helper.cjs'
import { showRetainedNotification } from './retained-notification.cjs'
import { parseFrontmost } from './screen-observer.cjs'
import type { SessionRuntime } from './session-runtime.cjs'
import {
  CAMERA_ID,
  DISCONNECTED_ID,
  INTERVENTION_CHANNELS,
  isActInput,
  type FloatingShow,
  type OffTaskPresentation,
} from '../shared/intervention-contract.cjs'
import type { SessionOptions, SessionSnapshot } from '../shared/session-contract.cjs'

/**
 * F07: 실행 중이던 세션을 서버가 Chrome 쪽 이유로 멈췄을 때만 포키로 알린다(floating-poki.html disconnected).
 * 화면 기록 권한은 Desktop이 직접 멈추고 집중 화면이 안내하므로 띄우지 않는다. 이유를 모르면 추측하지 않고 띄우지 않는다.
 */
export function disconnectedNotice(prev: SessionSnapshot | null, next: SessionSnapshot | null): FloatingShow | null {
  if (prev?.status !== 'RUNNING' || next?.status !== 'AUTO_PAUSED' || next.sessionId !== prev.sessionId) return null
  const base = { interventionId: DISCONNECTED_ID, kind: 'DISCONNECTED' as const, level: 'NORMAL' as const, goalText: next.goalText }
  if (next.pauseReason === 'EXTENSION_UNLINKED') return { ...base, say: 'Chrome 연결이 끊겼어요.', sub: '집중을 잠시 멈췄어요.\n앱에서 다시 연결해 주세요.' }
  if (next.pauseReason === 'REQUIRED_PERMISSION' && next.error === null) return { ...base, say: '사이트 접근이 꺼졌어요.', sub: '집중을 잠시 멈췄어요.\nChrome에서 다시 허용해 주세요.' }
  return null
}

export type FloatingControllerDeps = {
  rendererUrl: string
  preloadPath: string
  authService: AuthService | null
  runtime: SessionRuntime | null
  authStore: AuthSessionStore
  helper: ObserverHelper | null
  context: ObservationContext | null
  showMainWindow: () => void
  getMainWindow: () => BrowserWindow | null
  journalFile: string
}

export type FloatingController = {
  show: (raw: FloatingShow, selectStage?: () => OffTaskPresentation['stage'] | undefined, canShow?: () => boolean) => Promise<boolean>
  hide: () => void
  hasPending: () => boolean
  hasPendingDisconnected: () => boolean
  isVisible: () => boolean
  refreshPlacement: () => Promise<void>
  updateFullScreen: (fullScreen: boolean) => void
  handleSessionTransition: (lastSession: SessionSnapshot | null, snapshot: SessionSnapshot | null) => void
  pollAlerts: (sessionId: string, goalText: string, options: SessionOptions) => void
}

/** 부유 포키 창 생성·배치·알림·IPC 처리 및 세션 알림 감시(`InterventionWatcher`)를 전담한다. */
export function createFloatingController(deps: FloatingControllerDeps): FloatingController {
  // 맨 앞 창이 전체 화면인지. 바뀌면 떠 있는 포키도 바닥 위치를 다시 맞춘다(#225).
  let frontFullScreen = false
  let floatingWindow: BrowserWindow | null = null
  let floatingReady = false
  let floatingLoad: Promise<boolean> | null = null
  let floatingBackdrop = false
  let pendingShow: FloatingShow | null = null
  let offTaskResponded = false
  let lastActiveArt: 1 | 2 | 3 | null = null
  let placing = false

  /** Dock이 보이면 Dock 높이만큼, 전체 화면 앱이라 Dock이 숨겨지면 0만큼 포키를 올린다. Dock 자동 숨기기면 둘 다 0이다. */
  function sendLift(window: BrowserWindow, display: Electron.Display = activeDisplay()): void {
    const dock = display.bounds.y + display.bounds.height - (display.workArea.y + display.workArea.height)
    window.webContents.send(INTERVENTION_CHANNELS.lift, frontFullScreen ? 0 : Math.max(0, dock))
  }

  function hide(): void {
    pendingShow = null
    if (floatingWindow && !floatingWindow.isDestroyed()) {
      floatingWindow.setIgnoreMouseEvents(true, { forward: true })
      if (floatingReady) floatingWindow.webContents.send(INTERVENTION_CHANNELS.show, null)
      floatingWindow.hide()
    }
  }

  async function show(raw: FloatingShow, selectStage = (): OffTaskPresentation['stage'] | undefined => undefined, canShow = () => true): Promise<boolean> {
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
      const window = createFloatingWindow(deps.preloadPath, backdrop)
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
      const loaded = window.loadURL(new URL('floating/', deps.rendererUrl).toString()).then(() => {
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
      hide()
      return false
    }
    const selected = selectStage()
    if (selected && selected !== stage) return show(raw, selectStage, canShow)
    if (floatingBackdrop) window.setVibrancy('hud')
    window.setIgnoreMouseEvents(!floatingBackdrop, { forward: true })
    window.webContents.send(INTERVENTION_CHANNELS.show, payload)
    window.showInactive()
    sendLift(window, pinFloatingWindow(window, payload))
    if (!window.isVisible()) {
      // 보이지 못한 알림은 대기 상태로 남기지 않는다. 남기면 이후 알림이 이미 떠 있다고 오해한다.
      if (pendingShow === payload) pendingShow = null
      return false
    }
    if (payload.presentation?.stage === 'active') lastActiveArt = payload.presentation.art
    return true
  }

  // 모니터를 꽂거나 빼거나 해상도를 바꾸면 떠 있는 포키를 지금 쓰는 화면으로 다시 맞춘다.
  const repin = () => {
    if (!floatingWindow || floatingWindow.isDestroyed() || !floatingWindow.isVisible() || !pendingShow) return
    sendLift(floatingWindow, pinFloatingWindow(floatingWindow, pendingShow))
  }
  screen.on('display-metrics-changed', repin)
  screen.on('display-added', repin)
  screen.on('display-removed', repin)

  function updateFullScreen(fullScreen: boolean): void {
    if (fullScreen === frontFullScreen) return
    frontFullScreen = fullScreen
    if (pendingShow && floatingWindow && !floatingWindow.isDestroyed()) sendLift(floatingWindow)
  }

  /** 맨 앞 창의 전체 화면 여부를 다시 보고, 바뀌었으면 떠 있는 포키 자리를 옮긴다. */
  async function refreshPlacement(): Promise<void> {
    if (!deps.helper || placing) return
    placing = true
    try {
      // 도우미가 답하지 못하면(null) 전체 화면 여부를 모르는 것이라 지금 자리를 그대로 둔다.
      const front = parseFrontmost(await deps.helper.request('frontmost', { timeoutMs: 500 }))
      if (!front) return
      updateFullScreen(front.fullScreen === true)
    } finally {
      placing = false
    }
  }

  async function openAddGoal(sessionId?: string): Promise<boolean> {
    const session = deps.runtime?.snapshot()
    if (!sessionId || session?.sessionId !== sessionId || session.status !== 'RUNNING'
      || !session.goalVersion || (session.goals?.length ?? 3) >= 3) return false
    app.focus({ steal: true })
    deps.showMainWindow()
    const destination = new URL('session/', deps.rendererUrl)
    destination.searchParams.set('addGoal', sessionId)
    const mainWindow = deps.getMainWindow()
    if (!mainWindow) return false
    try {
      await mainWindow.loadURL(destination.toString())
      return true
    } catch {
      log('WARN', 'api.request.fail', { component: 'intervention', path: '/session/', code: 'LOCAL_APP_ERROR' })
      return false
    }
  }

  function notifyIntervention(payload: FloatingShow, sound: boolean): boolean {
    return showRetainedNotification(
      { title: 'FocusOn', body: `${payload.say} ${payload.sub}`, silent: !sound },
      {
        onClick: payload.kind === 'GOAL_ADD' ? () => { void openAddGoal(payload.sessionId) } : undefined,
        onFailed: () => log('WARN', 'notify.fire', { component: 'intervention', code: 'LOCAL_NOTIFICATION_BLOCKED' }),
      },
    )
  }

  const watcher = deps.authService && deps.runtime ? new InterventionWatcher({
    auth: deps.authService,
    show,
    notify: notifyIntervention,
    pause: () => deps.runtime?.pause('USER') ?? Promise.resolve({ success: false }),
    isCurrent: (sessionId) => { const current = deps.runtime?.snapshot(); return current?.status === 'RUNNING' && current.sessionId === sessionId },
    currentContext: () => deps.context?.currentId() ?? null,
    journalFile: deps.journalFile,
  }) : null

  ipcMain.on(INTERVENTION_CHANNELS.interactive, (event, interactive: unknown) => {
    // 포키 창이 보낸 boolean만 받는다. 다른 창이 클릭 통과를 바꾸지 못하게 한다.
    if (!floatingWindow || floatingWindow.isDestroyed() || event.sender !== floatingWindow.webContents || typeof interactive !== 'boolean') return
    if (!pendingShow || offTaskResponded) return
    if (!floatingBackdrop) floatingWindow.setIgnoreMouseEvents(!interactive, { forward: true })
    // 비활성 창이라 CSS 커서가 안 먹는다. 포키·버튼 위면 손가락, 벗어나면 기본 화살표로 직접 바꾼다(#246).
    void deps.helper?.request('cursor', { kind: interactive ? 'pointer' : 'arrow', timeoutMs: 300 })
  })

  ipcMain.handle(INTERVENTION_CHANNELS.act, async (event, ...args: unknown[]) => {
    if (args.length !== 1 || !isActInput(args[0]) || !isTrustedAuthSender(event, floatingWindow, deps.rendererUrl)) {
      return { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } }
    }
    const { interventionId, action } = args[0]
    const shown = pendingShow
    if (!shown || shown.interventionId !== interventionId || !floatingWindow) {
      return { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } }
    }
    if (shown.kind === 'OFF_TASK') {
      if (action === 'ACK' && offTaskResponded) {
        hide()
      } else if (!offTaskResponded && (action === 'RECENTER' || action === 'CLOSE' || (action === 'NOT_OFF_TASK' && interventionId !== CAMERA_ID))) {
        offTaskResponded = true
        floatingWindow.setIgnoreMouseEvents(true, { forward: true })
        if (floatingBackdrop) floatingWindow.setVibrancy(null, { animationDuration: 1000 })
        void deps.helper?.request('cursor', { kind: 'arrow', timeoutMs: 300 })
        if (interventionId !== CAMERA_ID) await watcher?.act(interventionId, action).catch(() => {})
      } else {
        return { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } }
      }
      return { success: true, data: { done: true } }
    }
    // F07은 서버 알림이 아니라 기록하지 않는다. 앱 열기는 FocusOn 창을 앞으로 가져온다.
    if (interventionId === DISCONNECTED_ID) {
      hide()
      // [주의] macOS에서 창 focus()만으로는 비활성 앱이 앞으로 오지 않는다. 사용자가 누른 버튼이라 앱을 직접 활성화한다.
      if (action === 'OPEN_APP') { app.focus({ steal: true }); deps.showMainWindow() }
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
    if (pendingShow === shown) hide()
    return { success: true, data: { done: true } }
  })

  return {
    show,
    hide,
    hasPending: () => pendingShow !== null,
    hasPendingDisconnected: () => pendingShow?.kind === 'DISCONNECTED',
    isVisible: () => Boolean(floatingWindow?.isVisible()),
    refreshPlacement,
    updateFullScreen,
    handleSessionTransition(lastSession, snapshot) {
      const disconnected = disconnectedNotice(lastSession, snapshot)
      if (disconnected) void show(disconnected)
      else if (pendingShow && (snapshot?.status !== 'RUNNING' || snapshot.sessionId !== lastSession?.sessionId || pendingShow.interventionId === DISCONNECTED_ID)) hide()
      if (!snapshot || snapshot.status === 'ENDED' || snapshot.status === 'ABANDONED' || snapshot.sessionId !== lastSession?.sessionId) watcher?.reset()
    },
    pollAlerts(sessionId, goalText, options) {
      void watcher?.poll(sessionId, goalText, options)
    },
  }
}
