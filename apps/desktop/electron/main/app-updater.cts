import { autoUpdater } from 'electron-updater'
import type { UpdateErrorCode, UpdateSnapshot } from '../shared/update-contract.cjs'
import { compareAppVersions, RELEASES_URL } from '../shared/app-version.cjs'

type SnapshotInput = Omit<UpdateSnapshot, 'required' | 'deferrable'>

export type UpdaterInfo = {
  version?: unknown
  releaseDate?: unknown
}

export type UpdaterProgress = {
  percent?: unknown
}

export type UpdaterDriver = {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  logger: unknown
  on(event: 'checking-for-update', listener: () => void): unknown
  on(event: 'update-available', listener: (info: UpdaterInfo) => void): unknown
  on(event: 'update-not-available', listener: (info: UpdaterInfo) => void): unknown
  on(event: 'download-progress', listener: (progress: UpdaterProgress) => void): unknown
  on(event: 'update-downloaded', listener: (info: UpdaterInfo) => void): unknown
  on(event: 'error', listener: (error: unknown) => void): unknown
  removeListener(event: string, listener: (...args: any[]) => void): unknown
  checkForUpdates(): Promise<unknown>
  downloadUpdate(): Promise<unknown>
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void
}

export type UpdaterLogger = (
  level: 'INFO' | 'WARN',
  event: 'state.transition' | 'api.request.fail',
  fields: { component: 'updater'; from?: string; to?: string; code?: string; appVersion?: string; minimumAppVersion?: string },
) => void

export type AppUpdaterDeps = {
  isPackaged: boolean
  currentVersion: string
  driver: UpdaterDriver | null
  onStateChanged: (snapshot: UpdateSnapshot) => void
  prepareForQuit: () => void
  /** 재시작을 취소·실패했을 때 prepareForQuit()로 올린 종료 상태를 되돌린다. */
  restoreAfterFailedInstall?: () => void
  /** 활성 집중 세션이 있으면 true. 자동 재시작을 미루는 데 쓴다. */
  hasActiveSession?: () => boolean
  /** 재시작 직전 세션 일시정지·하트비트 정리. 실패해도 재시작은 막지 않는다. */
  beforeInstall?: () => Promise<void>
  /** beforeInstall을 기다리는 최대 시간(ms). */
  beforeInstallTimeoutMs?: number
  log?: UpdaterLogger
  autoInstallDelayMs?: number
  openExternal?: (url: string) => Promise<void>
}

const DEFAULT_AUTO_INSTALL_DELAY_MS = 800
const DEFAULT_BEFORE_INSTALL_TIMEOUT_MS = 2_000

function nonEmptyText(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function clampProgress(percent: unknown): number | null {
  if (typeof percent !== 'number' || !Number.isFinite(percent)) return null
  return Math.max(0, Math.min(100, Math.round(percent)))
}

export function createElectronUpdaterDriver(): UpdaterDriver {
  // 다운로드 경로·URL·헤더가 로그에 남지 않도록 기본 로거를 비활성화한다.
  autoUpdater.logger = null
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  return autoUpdater as unknown as UpdaterDriver
}

export class AppUpdaterController {
  private snapshot: UpdateSnapshot
  private dismissedVersion: string | null = null
  private interactiveCheck = false
  private checkPromise: Promise<UpdateSnapshot> | null = null
  private downloadPromise: Promise<UpdateSnapshot> | null = null
  private checkErrorHandled = false
  private downloadErrorHandled = false
  private installing = false
  private updateRequired = false
  private minimumVersion: string | null = null
  private autoInstallTimer: ReturnType<typeof setTimeout> | null = null
  /** 집중 중이라 사용자가 '집중 끝난 뒤 적용'을 고른 상태. */
  private installDeferred = false

  private readonly onCheckingForUpdateListener = () => {
    // checkForUpdates() 시작 시점에 이미 CHECKING으로 전환하므로 중복 송신하지 않는다.
  }

  private readonly onUpdateAvailableListener = (info: UpdaterInfo) => {
    const version = nonEmptyText(info?.version)
    if (!version) {
      this.handleCheckFailure()
      return
    }
    // 서버가 요구한 최소 버전보다 낮은 업데이트는 해결책이 아니므로 '찾지 못함'으로 본다.
    if (this.updateRequired && this.minimumVersion && (compareAppVersions(version, this.minimumVersion) ?? 0) < 0) {
      this.setSnapshot(this.idleSnapshot())
      return
    }
    const releaseDate = nonEmptyText(info?.releaseDate)
    const alreadyDismissed = !this.updateRequired && this.dismissedVersion === version
    this.setSnapshot({
      status: 'AVAILABLE',
      currentVersion: this.deps.currentVersion,
      latestVersion: version,
      releaseDate,
      progressPercent: null,
      dismissed: alreadyDismissed,
      errorCode: null,
    })
  }

  private readonly onUpdateNotAvailableListener = () => {
    if (this.snapshot.status === 'CHECKING') {
      this.setSnapshot({
        status: 'IDLE',
        currentVersion: this.deps.currentVersion,
        latestVersion: null,
        releaseDate: null,
        progressPercent: null,
        dismissed: false,
        errorCode: null,
      })
    }
  }

  private readonly onDownloadProgressListener = (progress: UpdaterProgress) => {
    if (this.snapshot.status !== 'DOWNLOADING') return
    const nextPercent = clampProgress(progress?.percent)
    if (nextPercent === null || nextPercent === this.snapshot.progressPercent) return
    this.setSnapshot({
      ...this.snapshot,
      progressPercent: nextPercent,
    })
  }

  private readonly onUpdateDownloadedListener = (info: UpdaterInfo) => {
    if (this.snapshot.status !== 'DOWNLOADING' && this.snapshot.status !== 'AVAILABLE') return
    const latestVersion = nonEmptyText(info?.version) ?? this.snapshot.latestVersion
    const releaseDate = nonEmptyText(info?.releaseDate) ?? this.snapshot.releaseDate
    // 집중 중에는 자동 재시작하지 않는다. 모달에서 '지금 다시 시작'과 '집중 끝난 뒤 적용' 중 고르게 한다.
    const shouldDefer = !this.updateRequired && Boolean(this.deps.hasActiveSession?.())
    this.installDeferred = shouldDefer
    this.setSnapshot({
      status: 'DOWNLOADED',
      currentVersion: this.deps.currentVersion,
      latestVersion,
      releaseDate,
      progressPercent: 100,
      dismissed: false,
      errorCode: null,
    })
    if (shouldDefer) return
    this.scheduleAutoInstall()
  }

  private readonly onErrorListener = () => {
    // Squirrel.Mac은 quitAndInstall() 뒤에 비동기로 실패한다(DMG 안 실행, 읽기 전용 경로, App Translocation, 서명 불일치).
    if (this.snapshot.status === 'DOWNLOADED') {
      this.handleInstallFailure()
      return
    }
    if (this.snapshot.status === 'CHECKING') {
      this.handleCheckFailure()
      return
    }
    if (this.snapshot.status === 'DOWNLOADING') {
      this.handleDownloadFailure()
    }
  }

  constructor(private readonly deps: AppUpdaterDeps) {
    this.snapshot = {
      status: 'IDLE',
      currentVersion: deps.currentVersion,
      latestVersion: null,
      releaseDate: null,
      progressPercent: null,
      dismissed: false,
      errorCode: null,
      required: false,
      deferrable: false,
    }
    if (deps.isPackaged && deps.driver) {
      deps.driver.autoDownload = false
      deps.driver.autoInstallOnAppQuit = false
      deps.driver.logger = null
      deps.driver.on('checking-for-update', this.onCheckingForUpdateListener)
      deps.driver.on('update-available', this.onUpdateAvailableListener)
      deps.driver.on('update-not-available', this.onUpdateNotAvailableListener)
      deps.driver.on('download-progress', this.onDownloadProgressListener)
      deps.driver.on('update-downloaded', this.onUpdateDownloadedListener)
      deps.driver.on('error', this.onErrorListener)
    }
  }

  getSnapshot(): UpdateSnapshot {
    return { ...this.snapshot }
  }

  async checkForUpdates(options?: { interactive?: boolean }): Promise<UpdateSnapshot> {
    if (!this.deps.isPackaged || !this.deps.driver) return this.getSnapshot()
    if (this.checkPromise) {
      if (options?.interactive) this.interactiveCheck = true
      return this.checkPromise
    }
    if (this.snapshot.status === 'DOWNLOADING' || this.snapshot.status === 'DOWNLOADED') {
      return this.getSnapshot()
    }

    this.interactiveCheck = options?.interactive === true
    this.checkErrorHandled = false
    this.setSnapshot({
      ...this.snapshot,
      status: 'CHECKING',
      progressPercent: null,
      errorCode: null,
    })

    const promise = (async () => {
      try {
        await this.deps.driver!.checkForUpdates()
        if (this.snapshot.status === 'CHECKING') {
          this.setSnapshot({
            status: 'IDLE',
            currentVersion: this.deps.currentVersion,
            latestVersion: null,
            releaseDate: null,
            progressPercent: null,
            dismissed: false,
            errorCode: null,
          })
        }
      } catch {
        this.handleCheckFailure()
      } finally {
        this.checkPromise = null
      }
      return this.getSnapshot()
    })()

    this.checkPromise = promise
    return promise
  }

  async downloadUpdate(): Promise<UpdateSnapshot> {
    if (!this.deps.isPackaged || !this.deps.driver) return this.getSnapshot()
    if (this.downloadPromise) return this.downloadPromise
    if (this.snapshot.status === 'DOWNLOADING' || this.snapshot.status === 'DOWNLOADED') {
      return this.getSnapshot()
    }
    if (this.snapshot.status !== 'AVAILABLE' && !(this.snapshot.status === 'ERROR' && this.snapshot.latestVersion !== null)) {
      return this.getSnapshot()
    }

    this.downloadErrorHandled = false
    this.setSnapshot({
      ...this.snapshot,
      status: 'DOWNLOADING',
      progressPercent: 0,
      dismissed: false,
      errorCode: null,
    })

    const promise = (async () => {
      try {
        await this.deps.driver!.downloadUpdate()
      } catch {
        this.handleDownloadFailure()
      } finally {
        this.downloadPromise = null
      }
      return this.getSnapshot()
    })()

    this.downloadPromise = promise
    return promise
  }

  installUpdate(): { restarting: boolean } {
    this.clearAutoInstallTimer()
    if (!this.deps.isPackaged || !this.deps.driver) return { restarting: false }
    if (this.installing) return { restarting: true }
    if (
      this.snapshot.status !== 'DOWNLOADED'
      && !(this.snapshot.status === 'ERROR' && this.snapshot.errorCode === 'UPDATE_INSTALL_FAILED')
    ) {
      return { restarting: false }
    }

    this.installing = true
    this.installDeferred = false
    // quitAndInstall()은 before-quit보다 먼저 모든 창을 닫으므로 Main close 숨김 가드를 미리 해제한다.
    this.deps.prepareForQuit()
    // 활성 세션이 남아 있으면 일시정지와 마지막 하트비트를 짧게 기다린 뒤 재시작한다(실패해도 막지 않는다).
    if (this.deps.hasActiveSession?.() && this.deps.beforeInstall) {
      void this.settleBeforeInstall().then(() => this.runQuitAndInstall())
      return { restarting: true }
    }
    return { restarting: this.runQuitAndInstall() }
  }

  /** 집중이 끝났다. '집중 끝난 뒤 적용'을 골랐거나 아직 고르지 않았다면 이제 재시작한다. */
  onSessionIdle(): void {
    if (!this.installDeferred || this.snapshot.status !== 'DOWNLOADED' || this.installing) return
    this.installDeferred = false
    this.setSnapshot({ ...this.snapshot, dismissed: false })
    this.scheduleAutoInstall()
  }

  /** 서버가 426 APP_UPDATE_REQUIRED로 이 버전을 거절했다. 모달을 닫을 수 없게 하고 업데이트 확인을 바로 시작한다. */
  markUpdateRequired(minimumVersion: string | null): void {
    if (this.updateRequired) return
    this.updateRequired = true
    this.minimumVersion = minimumVersion
    this.installDeferred = false
    this.dismissedVersion = null
    this.deps.log?.('WARN', 'state.transition', {
      component: 'updater', from: 'NORMAL', to: 'UPDATE_REQUIRED', code: 'APP_UPDATE_REQUIRED',
      appVersion: this.deps.currentVersion, ...(minimumVersion ? { minimumAppVersion: minimumVersion } : {}),
    })
    this.setSnapshot({ ...this.snapshot, dismissed: false })
    if (this.snapshot.status === 'DOWNLOADED' && !this.installing) {
      if (!minimumVersion || !this.snapshot.latestVersion || (compareAppVersions(this.snapshot.latestVersion, minimumVersion) ?? 0) >= 0) {
        this.scheduleAutoInstall()
        return
      }
    }
    void this.checkForUpdates({ interactive: true })
  }

  async openReleasePage(): Promise<{ opened: boolean }> {
    if (!this.deps.openExternal) return { opened: false }
    try {
      await this.deps.openExternal(RELEASES_URL)
      return { opened: true }
    } catch {
      this.deps.log?.('WARN', 'api.request.fail', { component: 'updater', code: 'UPDATE_RELEASE_OPEN_FAILED' })
      return { opened: false }
    }
  }

  dismiss(): UpdateSnapshot {
    if (this.updateRequired) return this.getSnapshot()
    // 다운로드가 끝난 업데이트를 미룬다. 집중이 끝나면 적용하고, 그 전에 앱을 끄면 종료 때 적용한다.
    if (this.snapshot.status === 'DOWNLOADED') {
      this.clearAutoInstallTimer()
      this.installDeferred = true
      if (this.deps.driver) this.deps.driver.autoInstallOnAppQuit = true
      this.setSnapshot({ ...this.snapshot, dismissed: true })
      return this.getSnapshot()
    }
    if (this.snapshot.status !== 'AVAILABLE' && this.snapshot.status !== 'ERROR') {
      return this.getSnapshot()
    }
    if (this.snapshot.latestVersion) {
      this.dismissedVersion = this.snapshot.latestVersion
    }
    this.setSnapshot({
      ...this.snapshot,
      dismissed: true,
    })
    return this.getSnapshot()
  }

  dispose(): void {
    this.clearAutoInstallTimer()
    if (this.deps.driver) {
      this.deps.driver.removeListener('checking-for-update', this.onCheckingForUpdateListener)
      this.deps.driver.removeListener('update-available', this.onUpdateAvailableListener)
      this.deps.driver.removeListener('update-not-available', this.onUpdateNotAvailableListener)
      this.deps.driver.removeListener('download-progress', this.onDownloadProgressListener)
      this.deps.driver.removeListener('update-downloaded', this.onUpdateDownloadedListener)
      this.deps.driver.removeListener('error', this.onErrorListener)
    }
  }

  private async settleBeforeInstall(): Promise<void> {
    const timeoutMs = this.deps.beforeInstallTimeoutMs ?? DEFAULT_BEFORE_INSTALL_TIMEOUT_MS
    let timer: ReturnType<typeof setTimeout> | undefined
    const expired = new Promise<void>((resolve) => { timer = setTimeout(resolve, timeoutMs) })
    try {
      await Promise.race([this.deps.beforeInstall?.().catch(() => {}), expired])
    } finally {
      clearTimeout(timer)
    }
  }

  private runQuitAndInstall(): boolean {
    try {
      this.deps.driver?.quitAndInstall(false, true)
      return true
    } catch {
      this.handleInstallFailure()
      return false
    }
  }

  private handleInstallFailure(): void {
    this.clearAutoInstallTimer()
    this.installing = false
    this.installDeferred = false
    this.deps.restoreAfterFailedInstall?.()
    this.logError('UPDATE_INSTALL_FAILED')
    this.setSnapshot({
      ...this.snapshot,
      status: 'ERROR',
      progressPercent: 100,
      dismissed: false,
      errorCode: 'UPDATE_INSTALL_FAILED',
    })
  }

  private scheduleAutoInstall(): void {
    this.clearAutoInstallTimer()
    const delayMs = this.deps.autoInstallDelayMs ?? DEFAULT_AUTO_INSTALL_DELAY_MS
    this.autoInstallTimer = setTimeout(() => {
      this.autoInstallTimer = null
      this.installUpdate()
    }, delayMs)
  }

  private clearAutoInstallTimer(): void {
    if (this.autoInstallTimer !== null) {
      clearTimeout(this.autoInstallTimer)
      this.autoInstallTimer = null
    }
  }

  private idleSnapshot(): SnapshotInput {
    return {
      status: 'IDLE',
      currentVersion: this.deps.currentVersion,
      latestVersion: null,
      releaseDate: null,
      progressPercent: null,
      dismissed: false,
      errorCode: null,
    }
  }

  private handleCheckFailure(): void {
    if (this.checkErrorHandled) return
    this.checkErrorHandled = true
    this.logError('UPDATE_CHECK_FAILED')
    if (this.interactiveCheck || this.updateRequired) {
      this.setSnapshot({
        ...this.snapshot,
        status: 'ERROR',
        progressPercent: null,
        dismissed: false,
        errorCode: 'UPDATE_CHECK_FAILED',
      })
      return
    }
    // 앱 시작/주기 확인 실패는 모달을 띄우지 않고 IDLE로 조용히 되돌린다.
    this.setSnapshot({
      status: 'IDLE',
      currentVersion: this.deps.currentVersion,
      latestVersion: null,
      releaseDate: null,
      progressPercent: null,
      dismissed: false,
      errorCode: null,
    })
  }

  private handleDownloadFailure(): void {
    if (this.downloadErrorHandled) return
    this.downloadErrorHandled = true
    this.logError('UPDATE_DOWNLOAD_FAILED')
    this.setSnapshot({
      ...this.snapshot,
      status: 'ERROR',
      progressPercent: null,
      dismissed: false,
      errorCode: 'UPDATE_DOWNLOAD_FAILED',
    })
  }

  private logError(code: UpdateErrorCode): void {
    this.deps.log?.('WARN', 'api.request.fail', { component: 'updater', code })
  }

  private setSnapshot(next: SnapshotInput): void {
    const prevStatus = this.snapshot.status
    const deferrable = next.status === 'DOWNLOADED' && !this.updateRequired && this.installDeferred
    this.snapshot = { ...next, required: this.updateRequired, deferrable }
    if (prevStatus !== next.status) {
      this.deps.log?.('INFO', 'state.transition', { component: 'updater', from: prevStatus, to: next.status })
    }
    this.deps.onStateChanged(this.getSnapshot())
  }
}
