import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { version as displayedConsentVersion } from '../shared/consent-document.json'
import { cleanTelemetryProps, isTelemetryEvent, type TelemetryState } from '../shared/telemetry-contract.cjs'

type Stored = { choice: TelemetryState['choice']; consentVersion: string | null; lapsed?: boolean; distinctId: string; queue: Array<{ event: string; properties: Record<string, unknown>; timestamp: string }> }
export type TelemetryDeps = {
  file: string
  apiKey: string | null
  host: string
  appVersion: string
  osVersion: string
  fetch?: typeof fetch
  now?: () => Date
  flushDelayMs?: number
  log?: (code: string) => void
}

const MAX_QUEUE = 200
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const BATCH = 50
const MAX_RETRIES = 3

/**
 * PostHog 이벤트 전송. 동의 전에는 기기에만 쌓고, 온보딩 저장이 끝나면 보낸다. 동의 철회나 계정 삭제 시 전송을 멈추고 큐를 비운다.
 * [주의] 키가 없거나(개발·QA 빌드) 주소가 https가 아니면 아무것도 보내지 않는다.
 */
export class Telemetry {
  private data: Stored
  private timer: ReturnType<typeof setTimeout> | null = null
  private activeFlush: AbortController | null = null
  private retryCount = 0
  private readonly send: typeof fetch
  private readonly now: () => Date
  private readonly active: boolean
  /** 상태 파일이 없던 첫 실행인지. app_first_launch를 한 번만 보내는 데 쓴다. */
  readonly firstRun: boolean

  constructor(private readonly deps: TelemetryDeps) {
    this.send = deps.fetch ?? fetch
    this.now = deps.now ?? (() => new Date())
    this.active = Boolean(deps.apiKey) && /^https:\/\//.test(deps.host)
    this.firstRun = !existsSync(deps.file)
    this.data = this.load()
    if (!this.firstRun && this.data.choice === 'off') this.save()
    // 이전 실행에서 못 보낸 큐가 남아 있으면 동의한 사용자에게 다시 보낸다.
    if (this.data.choice === 'on' && this.data.queue.length > 0) this.schedule()
  }

  getState(): TelemetryState { return { choice: this.data.choice } }

  setEnabled(enabled: boolean): TelemetryState {
    this.data.choice = enabled ? 'on' : 'off'
    this.data.consentVersion = enabled ? displayedConsentVersion : null
    delete this.data.lapsed
    if (!enabled) {
      this.dispose()
      this.activeFlush?.abort()
      this.activeFlush = null
      this.data.queue = []
    }
    this.save()
    if (enabled) this.schedule()
    return this.getState()
  }

  /**
   * 동의 문서 버전이 올라 자동으로 꺼진 기기를, 서버가 필수 동의를 확인해 준 로그인 상태에서 다시 켠다.
   * 로그아웃으로 선택이 비워진(undecided) 기기도 같다. 사용자가 직접 끈 선택(lapsed 아님)은 그대로 둔다.
   */
  restoreLapsedConsent(): TelemetryState {
    const { choice, lapsed } = this.data
    return choice === 'undecided' || (choice === 'off' && lapsed) ? this.setEnabled(true) : this.getState()
  }

  /** 로그아웃하면 이전 계정의 동의 선택·기기 식별자·보내지 못한 이벤트를 모두 지운다. 다음 로그인에서 서버 동의를 다시 확인한다. */
  resetOnSignOut(): TelemetryState {
    this.dispose()
    this.activeFlush?.abort()
    this.activeFlush = null
    this.retryCount = 0
    this.data = { choice: 'undecided', consentVersion: null, distinctId: randomUUID(), queue: [] }
    this.save()
    return this.getState()
  }

  track(event: unknown, props?: unknown): void {
    if (!this.active || this.data.choice === 'off' || !isTelemetryEvent(event)) return
    const clean = cleanTelemetryProps(event, props)
    if (!clean) return
    const timestamp = this.now().toISOString()
    this.data.queue.push({ event, timestamp, properties: { ...clean, appVersion: this.deps.appVersion, osVersion: this.deps.osVersion, $process_person_profile: false } })
    this.prune()
    this.save()
    if (this.data.choice === 'on') this.schedule()
  }

  /** 테스트와 종료 직전에 바로 보낸다. */
  async flush(): Promise<void> {
    if (!this.active || this.data.choice !== 'on' || this.activeFlush || this.data.queue.length === 0) return
    const controller = new AbortController()
    this.activeFlush = controller
    try {
      const batch = this.data.queue.slice(0, BATCH)
      const response = await this.send(`${this.deps.host.replace(/\/$/, '')}/batch/`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ api_key: this.deps.apiKey, batch: batch.map((item) => ({ event: item.event, timestamp: item.timestamp, properties: { ...item.properties, distinct_id: this.data.distinctId } })) }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
      })
      if (controller.signal.aborted) return
      if (!response.ok) { this.deps.log?.('TELEMETRY_SEND_FAILED'); this.retryLater(controller); return }
      this.retryCount = 0
      const sent = new Set(batch)
      this.data.queue = this.data.queue.filter((item) => !sent.has(item))
      this.save()
      if (this.data.queue.length > 0) this.schedule()
    } catch {
      if (!controller.signal.aborted) { this.deps.log?.('TELEMETRY_SEND_FAILED'); this.retryLater(controller) }
    } finally {
      if (this.activeFlush === controller) this.activeFlush = null
    }
  }

  /** 종료 직전에 짧게 한 번 보낸다. 늦으면 포기하고 다음 실행의 큐에 맡긴다. */
  async flushBeforeQuit(timeoutMs = 1_500): Promise<void> {
    this.dispose()
    let timer: ReturnType<typeof setTimeout> | undefined
    const expired = new Promise<void>((resolve) => { timer = setTimeout(resolve, timeoutMs) })
    try { await Promise.race([this.flush(), expired]) } finally {
      clearTimeout(timer)
      this.activeFlush?.abort()
    }
  }

  dispose(): void { if (this.timer) clearTimeout(this.timer); this.timer = null }

  /** 전송 실패 뒤 지수 백오프(기본 지연 × 2^n)로 최대 3번 다시 보낸다. 3번 넘게 실패하면 다음 이벤트·실행이 이어 간다. */
  private retryLater(controller: AbortController): void {
    if (controller.signal.aborted || this.data.choice !== 'on' || this.retryCount >= MAX_RETRIES || this.timer) return
    const delay = (this.deps.flushDelayMs ?? 5_000) * 2 ** this.retryCount
    this.retryCount += 1
    this.timer = setTimeout(() => { this.timer = null; void this.flush() }, delay)
    this.timer.unref?.()
  }

  private schedule(): void {
    if (this.timer) return
    this.timer = setTimeout(() => { this.timer = null; void this.flush() }, this.deps.flushDelayMs ?? 5_000)
    this.timer.unref?.()
  }

  private prune(): void {
    const oldest = this.now().getTime() - MAX_AGE_MS
    this.data.queue = this.data.queue.filter((item) => Date.parse(item.timestamp) >= oldest).slice(-MAX_QUEUE)
  }

  private load(): Stored {
    try {
      const raw = JSON.parse(readFileSync(this.deps.file, 'utf8')) as Partial<Stored>
      let choice: Stored['choice'] = 'undecided'
      if (raw.choice === 'off') choice = 'off'
      let lapsed = raw.choice === 'off' && raw.lapsed === true
      if (raw.choice === 'on') {
        choice = raw.consentVersion === displayedConsentVersion ? 'on' : 'off'
        lapsed = choice === 'off'
      }
      return {
        choice,
        ...(lapsed ? { lapsed } : {}),
        consentVersion: choice === 'on' ? displayedConsentVersion : null,
        distinctId: typeof raw.distinctId === 'string' && raw.distinctId ? raw.distinctId : randomUUID(),
        queue: choice !== 'off' && Array.isArray(raw.queue) ? raw.queue.slice(-MAX_QUEUE) : [],
      }
    } catch {
      return { choice: 'undecided', consentVersion: null, distinctId: randomUUID(), queue: [] }
    }
  }

  private save(): void {
    try {
      const tmp = `${this.deps.file}.tmp`
      writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 })
      renameSync(tmp, this.deps.file)
    } catch { this.deps.log?.('TELEMETRY_STORE_FAILED') }
  }
}
