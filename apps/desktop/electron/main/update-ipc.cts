import type { BrowserWindow } from 'electron'
import { ipcMain } from 'electron'
import { UPDATE_CHANNELS } from '../shared/update-contract.cjs'
import { isTrustedAuthSender } from './auth-ipc.cjs'
import type { AppUpdaterController } from './app-updater.cjs'

const INVALID_REQUEST = { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } } as const

export function registerUpdateIpc(
  getMainWindow: () => BrowserWindow | null,
  rendererUrl: string,
  controller: Pick<AppUpdaterController, 'getSnapshot' | 'checkForUpdates' | 'downloadUpdate' | 'installUpdate' | 'dismiss' | 'openReleasePage'>,
): void {
  const isAuthorized = (event: Electron.IpcMainInvokeEvent, args: unknown[]) =>
    args.length === 0 && isTrustedAuthSender(event, getMainWindow(), rendererUrl)

  ipcMain.handle(UPDATE_CHANNELS.getState, (event, ...args) => {
    if (!isAuthorized(event, args)) return INVALID_REQUEST
    return { success: true, data: controller.getSnapshot() }
  })

  ipcMain.handle(UPDATE_CHANNELS.check, async (event, ...args) => {
    if (!isAuthorized(event, args)) return INVALID_REQUEST
    return { success: true, data: await controller.checkForUpdates({ interactive: true }) }
  })

  ipcMain.handle(UPDATE_CHANNELS.download, async (event, ...args) => {
    if (!isAuthorized(event, args)) return INVALID_REQUEST
    return { success: true, data: await controller.downloadUpdate() }
  })

  ipcMain.handle(UPDATE_CHANNELS.install, (event, ...args) => {
    if (!isAuthorized(event, args)) return INVALID_REQUEST
    return { success: true, data: controller.installUpdate() }
  })

  ipcMain.handle(UPDATE_CHANNELS.dismiss, (event, ...args) => {
    if (!isAuthorized(event, args)) return INVALID_REQUEST
    return { success: true, data: controller.dismiss() }
  })

  ipcMain.handle(UPDATE_CHANNELS.openRelease, async (event, ...args) => {
    if (!isAuthorized(event, args)) return INVALID_REQUEST
    return { success: true, data: await controller.openReleasePage() }
  })
}
