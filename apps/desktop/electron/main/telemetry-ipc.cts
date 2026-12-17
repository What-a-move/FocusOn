import type { BrowserWindow } from 'electron'
import { ipcMain } from 'electron'
import { TELEMETRY_CHANNELS } from '../shared/telemetry-contract.cjs'
import { isTrustedAuthSender } from './auth-ipc.cjs'
import type { Telemetry } from './telemetry.cjs'

const INVALID_REQUEST = { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } } as const

export function registerTelemetryIpc(getMainWindow: () => BrowserWindow | null, rendererUrl: string, telemetry: Pick<Telemetry, 'track' | 'getState' | 'setEnabled'>): void {
  const trusted = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => isTrustedAuthSender(event as Electron.IpcMainInvokeEvent, getMainWindow(), rendererUrl)
  // 이벤트 이름·속성 검사는 Telemetry.track이 허용 목록으로 한다. 여기서는 보낸 창만 확인한다.
  ipcMain.on(TELEMETRY_CHANNELS.track, (event, ...args: unknown[]) => {
    if (args.length < 1 || args.length > 2 || !trusted(event)) return
    try {
      telemetry.track(args[0], args[1])
    } catch {
      // 측정 실패가 앱 동작을 막지 않는다. 내용은 남기지 않는다.
    }
  })
  ipcMain.handle(TELEMETRY_CHANNELS.getState, (event, ...args: unknown[]) => {
    if (args.length !== 0 || !trusted(event)) return INVALID_REQUEST
    return { success: true, data: telemetry.getState() }
  })
  ipcMain.handle(TELEMETRY_CHANNELS.setEnabled, (event, ...args: unknown[]) => {
    const [value] = args
    // 계정 삭제 화면은 통계를 끌 수 있다. 켜기는 Main의 동의 저장 흐름에서만 한다.
    if (args.length !== 1 || value !== false || !trusted(event)) return INVALID_REQUEST
    return { success: true, data: telemetry.setEnabled(false) }
  })
}
