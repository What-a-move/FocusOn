import type { IpcResult } from './auth-contract.cjs'

export const UPDATE_CHANNELS = {
  getState: 'app:update:get-state',
  check: 'app:update:check',
  download: 'app:update:download',
  install: 'app:update:install',
  dismiss: 'app:update:dismiss',
  openRelease: 'app:update:open-release',
  stateChanged: 'app:update:state-changed',
} as const

export type UpdateStatus = 'IDLE' | 'CHECKING' | 'AVAILABLE' | 'DOWNLOADING' | 'DOWNLOADED' | 'ERROR'
export type UpdateErrorCode = 'UPDATE_CHECK_FAILED' | 'UPDATE_DOWNLOAD_FAILED' | 'UPDATE_INSTALL_FAILED'

export type UpdateSnapshot = {
  status: UpdateStatus
  currentVersion: string
  latestVersion: string | null
  releaseDate: string | null
  progressPercent: number | null
  dismissed: boolean
  errorCode: UpdateErrorCode | null
  /** 서버가 426 APP_UPDATE_REQUIRED로 이 버전을 거절했다. true면 모달을 닫을 수 없다. */
  required: boolean
  /** 집중 중이라 다운로드 완료 뒤 자동 재시작을 미룬 상태. true일 때만 '집중 끝난 뒤 적용'을 보여 준다. */
  deferrable: boolean
}

export type UpdatesApi = {
  getState(): Promise<IpcResult<UpdateSnapshot>>
  checkForUpdates(): Promise<IpcResult<UpdateSnapshot>>
  downloadUpdate(): Promise<IpcResult<UpdateSnapshot>>
  installUpdate(): Promise<IpcResult<{ restarting: boolean }>>
  dismiss(): Promise<IpcResult<UpdateSnapshot>>
  openReleasePage(): Promise<IpcResult<{ opened: boolean }>>
  onStateChanged(listener: (snapshot: UpdateSnapshot) => void): () => void
}

const UPDATE_STATUSES: readonly UpdateStatus[] = ['IDLE', 'CHECKING', 'AVAILABLE', 'DOWNLOADING', 'DOWNLOADED', 'ERROR']
const UPDATE_ERROR_CODES: readonly UpdateErrorCode[] = ['UPDATE_CHECK_FAILED', 'UPDATE_DOWNLOAD_FAILED', 'UPDATE_INSTALL_FAILED']

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isNullableNonEmptyText = (value: unknown): value is string | null =>
  value === null || (typeof value === 'string' && value.trim().length > 0)

export function parseUpdateSnapshot(value: unknown): UpdateSnapshot | null {
  if (!isRecord(value)) return null
  if (!UPDATE_STATUSES.includes(value.status as UpdateStatus)) return null
  if (typeof value.currentVersion !== 'string' || !value.currentVersion.trim()) return null
  if (!isNullableNonEmptyText(value.latestVersion)) return null
  if (!isNullableNonEmptyText(value.releaseDate)) return null
  if (
    value.progressPercent !== null
    && (typeof value.progressPercent !== 'number'
      || !Number.isFinite(value.progressPercent)
      || value.progressPercent < 0
      || value.progressPercent > 100)
  ) {
    return null
  }
  if (typeof value.dismissed !== 'boolean') return null
  if (typeof value.required !== 'boolean') return null
  if (typeof value.deferrable !== 'boolean') return null
  if (value.errorCode !== null && !UPDATE_ERROR_CODES.includes(value.errorCode as UpdateErrorCode)) return null

  return {
    status: value.status as UpdateStatus,
    currentVersion: value.currentVersion,
    latestVersion: value.latestVersion,
    releaseDate: value.releaseDate,
    progressPercent: value.progressPercent,
    dismissed: value.dismissed,
    errorCode: value.errorCode as UpdateErrorCode | null,
    required: value.required,
    deferrable: value.deferrable,
  }
}
