import type { BrowserWindow } from 'electron'
import type { AnalysisSender } from './analysis-sender.cjs'
import { parseCameraReply, type CameraMonitor } from './camera-monitor.cjs'
import type { FloatingController } from './floating-controller.cjs'
import { COPY } from './intervention-watcher.cjs'
import { log } from './logger.cjs'
import type { ObservationContext } from './observation-context.cjs'
import type { ObserverHelper } from './observer-helper.cjs'
import { mediaStatus } from './permission-ipc.cjs'
import type { PreDistractionReminder } from './pre-distraction-reminder.cjs'
import { analyzeObservation } from './screen-analysis.cjs'
import { CHROME, parseFrontmost, type ScreenObserver } from './screen-observer.cjs'
import type { SessionRuntime } from './session-runtime.cjs'
import { notifySessionTarget } from './session-target-notification.cjs'
import { CAMERA_ID } from '../shared/intervention-contract.cjs'

export type SessionMonitoringLoopDeps = {
  runtime: SessionRuntime
  reminder: PreDistractionReminder | null
  helper: ObserverHelper | null
  observer: ScreenObserver
  sender: AnalysisSender | null
  context: ObservationContext | null
  cameraMonitor: CameraMonitor
  floating: FloatingController
  showMainWindow: () => void
  getMainWindow: () => BrowserWindow | null
  rendererUrl: string
}

/** 실행 중 세션의 타이머·화면 분석·카메라 감시·Heartbeat 주기 루프를 시작한다. */
export function startSessionMonitoringLoop(deps: SessionMonitoringLoopDeps): void {
  const { runtime, reminder, helper, observer, sender, context, cameraMonitor, floating, showMainWindow, getMainWindow, rendererUrl } = deps
  const loopFailed = () => log('WARN', 'api.request.fail', { component: 'session-loop', code: 'LOCAL_APP_ERROR' })
  let observing = false
  let frontChrome = false
  const chromeCameraReady = () => {
    const guard = context?.currentChromeGuard()
    // 확장 판정 전(null)에도 켠다. 끄면 탭을 바꿀 때마다 휴대폰 이탈 누적이 지워진다(#435).
    return !frontChrome || guard !== 'PRIVACY_BLOCKED'
  }
  // 카메라 분석(#222). 화면 판정은 같은 화면(key)일 때만 최신으로 본다. 화면이 바뀌면 이전 판정은 쓰지 않는다.
  let latestScreen: { key: string; relation: string } | null = null
  let cameraOn = false
  let cameraBusy = false

  // [유지보수] 창을 숨겨도 Main에서 목표 시간 도달(1초)과 서버 생존 신호(10초, 학습 세션 설계서·세션 상태 전이 정책)를 계속 처리한다.
  setInterval(() => {
    if (runtime.tick()) {
      const sessionId = runtime.snapshot()?.sessionId
      notifySessionTarget(() => {
        if (!sessionId || runtime.snapshot()?.sessionId !== sessionId) return
        appFocusAndOpen(showMainWindow, getMainWindow(), rendererUrl)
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
        if (front) floating.updateFullScreen(front.fullScreen === true)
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
      // [주의] 처리 중 예외가 잡히지 않은 거부로 번지지 않게 한다. 원문은 남기지 않는다.
      .catch(loopFailed)
      .finally(() => { observing = false })
  }, 1000)

  // 포키가 떠 있는 동안에만 0.25초마다 전체 화면 여부를 본다. 화면을 바꾼 직후 자리를 빨리 맞춘다(#225).
  setInterval(() => { if (floating.hasPending() && floating.isVisible()) void floating.refreshPlacement() }, 250)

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
      const { state, alert } = cameraMonitor.update(parseCameraReply(reply), { screenRelated: screenNow === 'RELATED', canShow: !floating.hasPending() })
      // 상태가 바뀔 때만 남긴다. 얼굴·시선 값은 남기지 않는다.
      if (state !== before) log('INFO', 'state.transition', { component: 'camera', from: before, to: state })
      runtime.setCameraOff(state === 'LOCAL_CAMERA_UNAVAILABLE')
      if (!alert) return
      const level = runtime.sessionOptions().interventionLevel
      void floating.show({ interventionId: CAMERA_ID, kind: 'OFF_TASK', level, goalText: current.goalText, ...COPY[level] })
      log('INFO', 'notify.fire', { component: 'camera', interventionType: 'CAMERA_AWAY', channels: ['MOLE_UI'] })
    }).catch(loopFailed).finally(() => { cameraBusy = false })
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
      if (current?.status === 'RUNNING') floating.pollAlerts(current.sessionId, current.goalText, runtime.sessionOptions())
      else if (floating.hasPendingDisconnected()) floating.hide()
    }
    void runtime.heartbeat(heartbeatContext).then((ok) => { if (ok && heartbeatContext) context?.renewed(heartbeatContext) }).catch(loopFailed).finally(pollAlerts)
    setTimeout(pollAlerts, 5_000)
  }, 10_000)
}

function appFocusAndOpen(showMainWindow: () => void, mainWindow: BrowserWindow | null, rendererUrl: string): void {
  // notifySessionTarget 클릭 시 창을 앞으로 가져오고 집중 화면을 연다.
  const { app } = require('electron') as typeof import('electron')
  app.focus({ steal: true })
  showMainWindow()
  void mainWindow?.loadURL(new URL('session/', rendererUrl).toString()).catch(() => {
    log('WARN', 'api.request.fail', { component: 'session', path: '/session/', code: 'LOCAL_APP_ERROR' })
  })
}
