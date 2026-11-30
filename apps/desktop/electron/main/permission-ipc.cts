import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { app, desktopCapturer, ipcMain, Notification, shell, systemPreferences } from 'electron'
import type { IpcResult } from '../shared/auth-contract.cjs'
import {
  NOTIFICATION_TEXT,
  PERMISSION_CHANNELS,
  isNotificationCode,
  toPermissionStatus,
} from '../shared/permission-contract.cjs'
import type { PermissionStatus } from '../shared/permission-contract.cjs'
import { isTrustedAuthSender } from './auth-ipc.cjs'
import { log } from './logger.cjs'
import type { NotificationReadiness } from './notification-readiness.cjs'

const INVALID_REQUEST = { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } } as const
const LOCAL_APP_ERROR = { success: false, error: { code: 'LOCAL_APP_ERROR', retryable: true } } as const
// macOS 시스템 설정 › 개인정보 보호 및 보안 › 화면 기록
const SCREEN_SETTINGS_URL = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
const CAMERA_SETTINGS_URL = 'x-apple.systempreferences:com.apple.preference.security?Privacy_Camera'
// macOS 시스템 설정 › 알림
const NOTIFICATION_SETTINGS_URL = 'x-apple.systempreferences:com.apple.Notifications-Settings.extension'

export function mediaStatus(media: 'screen' | 'camera'): PermissionStatus {
  if (process.platform !== 'darwin') return 'unknown'
  return toPermissionStatus(systemPreferences.getMediaAccessStatus(media))
}

export function isValidNotificationInput(args: unknown[]): args is [{ titleCode: keyof typeof NOTIFICATION_TEXT; bodyCode: keyof typeof NOTIFICATION_TEXT }] {
  if (args.length !== 1) return false
  const input = args[0]
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return false
  const { titleCode, bodyCode, ...rest } = input as Record<string, unknown>
  return Object.keys(rest).length === 0 && isNotificationCode(titleCode) && isNotificationCode(bodyCode)
}

export function registerPermissionIpc(getMainWindow: () => BrowserWindow | null, rendererUrl: string, notificationReadiness: NotificationReadiness, camera?: { issue(): 'denied' | 'missing' | null; clear(): void }): void {
  const trusted = (event: IpcMainInvokeEvent) => isTrustedAuthSender(event, getMainWindow(), rendererUrl)

  function handleVoid<T>(channel: string, run: () => Promise<T> | T): void {
    ipcMain.handle(channel, async (event, ...args: unknown[]): Promise<IpcResult<T>> => {
      if (args.length !== 0 || !trusted(event)) return INVALID_REQUEST
      try {
        return { success: true, data: await run() }
      } catch {
        // [주의] macOS·Electron 내부 오류 메시지는 Renderer로 보내지 않는다.
        return LOCAL_APP_ERROR
      }
    })
  }

  handleVoid(PERMISSION_CHANNELS.screenStatus, () => ({ status: mediaStatus('screen') }))

  handleVoid(PERMISSION_CHANNELS.screenOpenSettings, async () => {
    // [주의] 화면 기록은 앱 안에서 허용 창을 띄우는 API가 없다. 캡처 목록을 조회해야 시스템 설정 목록에
    // FocusOn이 나타난다. macOS는 한 번도 묻지 않은 앱도 'denied'로 알려 줄 수 있어, 허용 전에는 항상 조회한다.
    if (mediaStatus('screen') !== 'granted') {
      await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }).catch(() => [])
    }
    await shell.openExternal(SCREEN_SETTINGS_URL)
    return { opened: true }
  })

  // [주의] macOS는 알림 허용 상태를 앱에 알려 주지 않는다. 온보딩은 시험 알림 + 사용자 확인으로 판단하고, 안 보이면 이 설정 화면을 연다.
  handleVoid(PERMISSION_CHANNELS.notificationOpenSettings, async () => {
    await shell.openExternal(NOTIFICATION_SETTINGS_URL)
    return { opened: true }
  })

  // [주의] macOS는 화면 기록을 켜도 실행 중인 앱에는 계속 꺼짐으로 알려 준다. 앱을 다시 켜야 반영된다.
  // 응답을 먼저 돌려준 뒤 종료한다. before-quit에서 창 닫기 막음이 풀린다.
  handleVoid(PERMISSION_CHANNELS.relaunch, () => {
    app.relaunch()
    setImmediate(() => app.quit())
    return { relaunching: true }
  })

  handleVoid(PERMISSION_CHANNELS.notificationStatus, () => ({ confirmed: notificationReadiness.isConfirmed() }))

  ipcMain.handle(PERMISSION_CHANNELS.notificationConfirm, async (event, ...args: unknown[]): Promise<IpcResult<{ confirmed: boolean }>> => {
    const input = args[0] as { seen?: unknown } | undefined
    if (!trusted(event) || args.length !== 1 || typeof input !== 'object' || input === null || Object.keys(input).length !== 1 || typeof input.seen !== 'boolean') return INVALID_REQUEST
    try {
      notificationReadiness.set(input.seen)
      return { success: true, data: { confirmed: input.seen } }
    } catch {
      return LOCAL_APP_ERROR
    }
  })

  handleVoid(PERMISSION_CHANNELS.cameraStatus, () => ({ status: mediaStatus('camera') }))

  handleVoid(PERMISSION_CHANNELS.cameraRequest, async () => {
    // [주의] 이미 거부했다면 OS 창을 반복해서 띄우지 않고 현재 상태만 돌려준다 (MACOS_PERMISSION_FLOW.md).
    if (mediaStatus('camera') === 'not-determined') await systemPreferences.askForMediaAccess('camera')
    return { status: mediaStatus('camera') }
  })
  handleVoid(PERMISSION_CHANNELS.cameraOpenSettings, async () => {
    await shell.openExternal(CAMERA_SETTINGS_URL)
    return { opened: true }
  })
  handleVoid(PERMISSION_CHANNELS.cameraIssue, () => ({ issue: camera?.issue() ?? null }))
  handleVoid(PERMISSION_CHANNELS.cameraIssueClear, () => { camera?.clear(); return { cleared: true as const } })

  ipcMain.handle(PERMISSION_CHANNELS.notificationShow, async (event, ...args: unknown[]): Promise<IpcResult<{ shown: boolean }>> => {
    if (!trusted(event) || !isValidNotificationInput(args)) return INVALID_REQUEST
    if (!Notification.isSupported()) return { success: true, data: { shown: false } }
    const { titleCode, bodyCode } = args[0]
    // macOS는 앱이 처음 알림을 보낼 때 허용 여부를 묻는다. 알림 상태를 직접 조회하는 API는 없다.
    // [주의] 거절(UNErrorDomain 1)이든 예외든 화면에는 '알림이 꺼져 있음'으로 알리고, 어느 쪽인지는 로그로 구분한다.
    try {
      const shown = await showAndWait(new Notification({ title: NOTIFICATION_TEXT[titleCode].title, body: NOTIFICATION_TEXT[bodyCode].body, silent: true }))
      if (!shown) log('WARN', 'notify.fire', { component: 'permission', code: 'LOCAL_NOTIFICATION_BLOCKED' })
      return { success: true, data: { shown } }
    } catch {
      log('WARN', 'notify.fire', { component: 'permission', code: 'LOCAL_NOTIFICATION_FAILED', errorClass: 'unknown' })
      return { success: true, data: { shown: false } }
    }
  })
}

/**
 * 알림을 띄우고 macOS의 결과(show·failed)를 기다린다. 거절되면(`UNErrorDomain 1` 등) false다.
 * 허용 창이 떠 있어 답이 늦으면 보냈다고 보고, 실제로 보였는지는 사용자의 ‘보였어요’로 확인한다.
 */
export function showAndWait(notification: Pick<Notification, 'once' | 'show'>, timeoutMs = 3000): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(true), timeoutMs)
    notification.once('show', () => { clearTimeout(timer); resolve(true) })
    notification.once('failed', () => { clearTimeout(timer); resolve(false) })
    notification.show()
  })
}
