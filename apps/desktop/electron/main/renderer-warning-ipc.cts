import { ipcMain, type BrowserWindow } from 'electron'
import { isRendererWarningCode, RENDERER_WARNING_CHANNEL, type RendererWarningCode } from '../shared/renderer-warning.cjs'
import { isTrustedAuthSender } from './auth-ipc.cjs'
import { log } from './logger.cjs'

export function registerRendererWarningIpc(getMainWindow: () => BrowserWindow | null, rendererUrl: string): void {
  // 정해진 코드만 앱 실행 중 각 한 번 기록한다. 문구, 저장소 키, 오류 원문은 받지 않는다.
  const reported = new Set<RendererWarningCode>()
  ipcMain.on(RENDERER_WARNING_CHANNEL, (event, ...args: unknown[]) => {
    const [code] = args
    if (args.length !== 1 || !isTrustedAuthSender(event, getMainWindow(), rendererUrl) || !isRendererWarningCode(code) || reported.has(code)) return
    reported.add(code)
    log('WARN', 'state.transition', { component: 'renderer', code })
  })
}
