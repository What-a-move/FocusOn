import { randomUUID } from 'node:crypto'
import type { ApiResult } from './auth-api.cjs'
import type { AuthService } from './auth-service.cjs'
import { log } from './logger.cjs'
import { parseCommandResult, parseHeartbeat, parseRemoteSession, parseSessionGoalState } from '../shared/session-contract.cjs'
import type { AddSessionGoalInput, CommandResult, RemoteSession, SessionGoal, SessionOptions, SessionSnapshot, SessionStatus, StartedSession } from '../shared/session-contract.cjs'

type Command = 'pause' | 'resume' | 'extend' | 'end'
type State = {
  sessionId: string
  goalText: string
  goals?: SessionGoal[]
  goalVersion?: number
  status: SessionStatus
  version: number
  targetDurationMs: number
  /** RUNNING이 아니거나 마지막으로 멈춘 시점까지 확정된 누적 시간 */
  baseActiveMs: number
  /** RUNNING일 때 다시 센 시작점 (monotonic ms) */
  resumedAt: number | null
  error: string | null
  busy: boolean
  pauseReason: string | null
  /** 목표 시간 도달 뒤 서버가 올린 version을 다시 받아 왔는지(#256). 연장해 다시 세면 지운다. */
  awaitSynced?: boolean
}

// ponytail: 앱을 다시 켜 이어받은 세션은 조회 응답에 옵션이 없어 기본값(포키·보통)으로 알림을 보여 준다.
const DEFAULT_OPTIONS: SessionOptions = { interventionLevel: 'NORMAL', notificationChannels: ['MOLE_UI'], cameraAnalysisEnabled: false }
const NONE = Symbol('no-active-session')
const SCREEN_PERMISSION_REVOKED = 'LOCAL_SCREEN_PERMISSION_REVOKED'
// 재실행 뒤 APP_RESTART 일시정지를 서버에 알리지 못했다. 로컬에서는 멈춰 있고 사용자가 직접 이어 간다.
const RESTART_PAUSE_UNSYNCED = 'LOCAL_RESTART_PAUSE_UNSYNCED'
const ACTIVE: readonly SessionStatus[] = ['RUNNING', 'PAUSED', 'AUTO_PAUSED', 'AWAITING_END_CONFIRMATION', 'ENDING']
const isActive = (status: SessionStatus) => ACTIVE.includes(status)

/**
 * 현재 학습 세션의 타이머와 상태 명령을 Main에서 맡는다 (로그인 설계서 8장, 세션 상태 전이 정책).
 * - 누적 시간은 monotonic clock으로만 센다. 시스템 시계를 바꿔도 변하지 않는다.
 * - 상태 명령은 Idempotency-Key·If-Match-Version을 붙이고 자동 재전송하지 않는다. 같은 의도(같은 명령·사유·연장 시간)로 다시 누를 때만
 *   처음 보낸 키와 본문을 그대로 다시 보낸다. 의도가 바뀌면 새 키를 만든다.
 * - 목표 시간에 닿으면 누적을 멈추고 사용자 확인(끝내기·더 공부하기)을 기다린다.
 */
export class SessionRuntime {
  private state: State | null = null
  private pending = new Map<Command, { intent: string; key: string; body?: object }>()
  // 서버에 아직 알리지 못한 로컬 이벤트. 다음 heartbeat 주기에 순서대로 다시 보낸다.
  private localEvents: { sessionId: string; localEventCode: string; occurredAt: string }[] = []
  private restoring: Promise<ApiResult<SessionSnapshot | null>> | null = null
  private flushing = false
  private options: SessionOptions = DEFAULT_OPTIONS
  // 집중 화면 안내용 상태. 세션이 바뀌면 지운다.
  private offline = false
  private screenNotice: Extract<SessionSnapshot['notice'], 'EXCLUDED_APP' | 'EXCLUDED_SITE' | 'CHROME_PROTECTED' | 'PRIVACY'> | null = null
  private cameraOff = false
  // 상태 전이 로그용: 직전에 알린 상태와 그 상태가 된 시각(monotonic·벽시계).
  private last: { sessionId: string; status: SessionStatus; mono: number; wall: number } | null = null

  constructor(
    private readonly auth: Pick<AuthService, 'authorizedRequest'>,
    private readonly emit: (snapshot: SessionSnapshot | null, trigger: string) => void,
    private readonly ready: { screen: () => boolean; notification: () => boolean },
    private readonly now: () => number = () => performance.now(),
    private readonly wallClock: () => Date = () => new Date(),
  ) {}

  snapshot(): SessionSnapshot | null {
    const s = this.state
    if (!s) return null
    // 오프라인이 가장 먼저다(시간은 계속 흐르지만 기록이 서버에 안 닿는다). 그다음 지금 화면, 카메라 순.
    const notice = s.status !== 'RUNNING' ? null : this.offline ? 'OFFLINE' : this.screenNotice ?? (this.cameraOff ? 'CAMERA_OFF' : null)
    return { ...(s.goals && s.goalVersion ? { goals: s.goals, goalVersion: s.goalVersion } : {}), sessionId: s.sessionId, goalText: s.goalText, status: s.status, targetDurationMs: s.targetDurationMs, accumulatedActiveMs: this.activeMs(), error: s.error, busy: s.busy, pauseReason: s.pauseReason, ...(notice ? { notice } : {}) }
  }

  /** 지금 화면(제외한 앱·민감한 화면)과 카메라 상태. 바뀔 때만 화면에 알린다. */
  setScreenNotice(notice: Extract<SessionSnapshot['notice'], 'EXCLUDED_APP' | 'EXCLUDED_SITE' | 'CHROME_PROTECTED' | 'PRIVACY'> | null): void {
    if (notice === this.screenNotice) return
    this.screenNotice = notice
    if (this.state) this.publish('notice')
  }

  setCameraOff(off: boolean): void {
    if (off === this.cameraOff) return
    this.cameraOff = off
    if (this.state) this.publish('notice')
  }

  /** 세션 설정에서 시작에 성공하면 그 응답으로 타이머를 시작한다. */
  begin(started: StartedSession, goalText: string, options: SessionOptions = DEFAULT_OPTIONS): void {
    this.pending.clear()
    this.options = options
    this.offline = false
    this.screenNotice = null
    this.cameraOff = false
    this.state = {
      sessionId: started.sessionId, goalText: started.goals?.[0]?.goalText ?? goalText, goals: started.goals, goalVersion: started.goalVersion, status: 'RUNNING', version: started.version, targetDurationMs: started.targetDurationMs,
      baseActiveMs: started.accumulatedActiveMs, resumedAt: this.now(), error: null, busy: false, pauseReason: null,
    }
    this.publish('start')
  }

  async addGoal(input: AddSessionGoalInput): Promise<ApiResult<SessionSnapshot>> {
    const state = this.state
    if (!state || state.sessionId !== input.sessionId || state.status !== 'RUNNING') return { success: false, error: { code: 'SESSION_STATE_INVALID', retryable: false } }
    const result = await this.auth.authorizedRequest({
      path: `/api/v1/sessions/${state.sessionId}/goals`, method: 'POST', expectedStatus: 200,
      withDeviceId: true, body: { goalId: input.goalId, goalVersion: input.goalVersion, ...(input.replaceGoalId === undefined ? {} : { replaceGoalId: input.replaceGoalId }) }, parse: parseSessionGoalState,
    })
    if (this.state !== state) return { success: false, error: { code: 'SESSION_NOT_FOUND', retryable: false } }
    if (!result.success) {
      if (result.error.code === 'SESSION_VERSION_CONFLICT' && await this.refresh(state)) this.publish('version-conflict')
      return result
    }
    if (result.data.goalVersion >= (state.goalVersion ?? 0)) {
      state.goals = result.data.goals
      state.goalVersion = result.data.goalVersion
      this.publish('goal-added')
    }
    return { success: true, data: this.snapshot() as SessionSnapshot }
  }

  /** 세션 시작 때 고른 개입 강도·알림 채널. */
  sessionOptions(): SessionOptions {
    return this.options
  }

  /** 앱을 다시 켰을 때 서버의 활성 세션을 이어받는다. 실행 중이었다면 사용자 확인 없이 다시 세지 않도록 APP_RESTART로 멈춘다. */
  restore(): Promise<ApiResult<SessionSnapshot | null>> {
    // [유지보수] 홈과 집중 화면이 동시에 물어도 서버 조회·APP_RESTART 일시정지는 한 번만 보내고, 끝날 때까지 같은 결과를 기다린다.
    if (this.restoring) return this.restoring
    if (this.state && isActive(this.state.status)) return Promise.resolve({ success: true, data: this.snapshot() })
    const restoring = this.loadActive().finally(() => { if (this.restoring === restoring) this.restoring = null })
    this.restoring = restoring
    return restoring
  }

  private async loadActive(): Promise<ApiResult<SessionSnapshot | null>> {
    const before = this.state
    // 활성 세션이 없으면 서버는 204를 준다(parse(null) → NONE).
    const result = await this.auth.authorizedRequest<RemoteSession | typeof NONE>({
      path: '/api/v1/sessions/active', method: 'GET', expectedStatus: 200, parse: (value) => value === null ? NONE : parseRemoteSession(value),
    })
    // [주의] 조회하는 사이에 새 세션이 시작됐으면 늦게 온 복구 결과로 덮어쓰지 않는다.
    if (this.state !== before) return { success: true, data: this.snapshot() }
    if (!result.success) return result
    if (result.data === NONE || !isActive(result.data.status)) { this.state = null; this.publish('restore'); return { success: true, data: null } }
    const remote = result.data
    this.pending.clear()
    this.options = DEFAULT_OPTIONS
    // [주의] 실행 중이었어도 꺼져 있던 동안을 세지 않도록 처음부터 멈춤으로 둔다. 서버에는 APP_RESTART로 알린다.
    const restored: State = {
      sessionId: remote.sessionId, goalText: remote.goalText, goals: remote.goals, goalVersion: remote.goalVersion, status: remote.status === 'RUNNING' ? 'AUTO_PAUSED' : remote.status, version: remote.version,
      // [주의] 꺼져 있던 동안의 시간은 서버가 마지막으로 확정한 값만 쓴다. 로컬에서 추정해 더하지 않는다(resumedAt 없음).
      targetDurationMs: remote.targetDurationMs, baseActiveMs: remote.accumulatedActiveMs, resumedAt: null, error: null, busy: false,
      pauseReason: remote.status === 'RUNNING' ? 'APP_RESTART' : remote.pauseReason,
    }
    this.state = restored
    if (remote.status === 'RUNNING') {
      const paused = await this.pause('APP_RESTART')
      // 그사이 로그아웃·새 시작으로 상태가 바뀌었으면 이 복구의 실패를 새 상태에 붙이지 않는다.
      if (!paused.success && this.state === restored) { restored.error = RESTART_PAUSE_UNSYNCED; this.publish() }
    }
    this.publish('restore')
    return { success: true, data: this.snapshot() }
  }

  /** 로그아웃하면 다음 사용자가 이전 세션을 보지 않도록 비운다. */
  reset(): void {
    this.state = null
    this.restoring = null
    this.pending.clear()
    this.localEvents = []
    this.publish('logout')
  }

  /** 1초마다 불린다. 목표 시간에 닿으면 누적을 멈추고 확인을 기다린다. */
  tick(): boolean {
    const s = this.state
    if (!s || s.status !== 'RUNNING' || this.activeMs() < s.targetDurationMs) return false
    s.baseActiveMs = s.targetDurationMs
    s.resumedAt = null
    s.status = 'AWAITING_END_CONFIRMATION'
    this.publish('target-reached')
    return true
  }

  /** 10초마다 불린다. 서버가 세션을 살아 있다고 보도록 Desktop이 확정한 누적 시간을 보낸다. */
  /** 생존 신호. observationContextId는 지금 전경을 확인한 context일 때만 넘긴다(#182). 서버가 받았으면 true. */
  async heartbeat(observationContextId: string | null = null): Promise<boolean> {
    void this.flushLocalEvents()
    const s = this.state
    if (!s || !isActive(s.status) || s.busy) return false
    const result = await this.auth.authorizedRequest({
      path: `/api/v1/sessions/${s.sessionId}/heartbeats`, method: 'POST', expectedStatus: 200, parse: parseHeartbeat, withDeviceId: true,
      body: { clientObservedAt: this.wallClock().toISOString(), accumulatedActiveMs: this.activeMs(), ...(observationContextId ? { observationContextId } : {}) },
    })
    if (this.state !== s) return false
    // 인터넷이 끊겨 신호가 안 닿으면 화면에 알린다. 서버 장애(5xx)는 오프라인이 아니다.
    const offline = !result.success && (result.error.code === 'LOCAL_NETWORK_UNAVAILABLE' || result.error.code === 'REQUEST_TIMEOUT')
    if (offline !== this.offline) { this.offline = offline; this.publish('notice') }
    // 서버가 Desktop 밖의 이유(확장 연결 끊김·Chrome 사이트 접근 꺼짐)로 멈췄으면 서버 시간으로 같이 멈춘다(Notion 권한 정책 2.4).
    // [주의] 명령 처리 중이거나 로컬에서 이미 멈췄으면 건드리지 않는다. 화면 기록 권한은 Desktop이 먼저 멈춘다.
    if (result.success && s.status === 'RUNNING' && !s.busy && (result.data.status === 'AUTO_PAUSED' || result.data.status === 'PAUSED')) {
      this.settle(result.data.status, result.data.accumulatedActiveMs)
      s.pauseReason = result.data.pauseReason
      this.publish('server-paused')
      return false
    }
    // [주의] 목표 시간에 닿은 heartbeat로 서버는 AWAITING_END_CONFIRMATION으로 바꾸며 version을 1 올린다.
    // heartbeat 응답에는 version이 없어, 그대로 두면 첫 끝내기·연장이 SESSION_VERSION_CONFLICT로 실패한다. 한 번 다시 조회해 맞춘다(#256).
    if (result.success && result.data.status === 'AWAITING_END_CONFIRMATION' && !s.awaitSynced && !s.busy) {
      if (await this.refresh(s)) { s.awaitSynced = true; this.publish() }
      return false
    }
    if (!result.success && result.error.code === 'SESSION_ABANDONED') {
      // 서버가 응답 없음으로 이미 끝낸 세션은 되살리지 않는다. 서버가 확정한 시간만 남는다.
      this.settle('ABANDONED')
      this.publish('server-abandoned')
    }
    // 서버가 진행 중으로 받은 신호만 전경 lease를 잇는다(목표 도달·멈춤·오류는 아님).
    return result.success && result.data.status === 'RUNNING'
  }

  pause(reason: 'USER' | 'APP_RESTART' = 'USER'): Promise<ApiResult<SessionSnapshot>> {
    // APP_RESTART는 복구 때 이미 로컬에서 멈춘 세션(AUTO_PAUSED)을 서버에 알린다.
    return this.command('pause', reason, reason === 'APP_RESTART' ? ['AUTO_PAUSED'] : ['RUNNING'], (s) => ({ path: `/api/v1/sessions/${s.sessionId}/pause`, body: { pauseReason: reason, accumulatedActiveMs: this.activeMs() } }), (s, data) => {
      this.settle(data.status ?? (reason === 'USER' ? 'PAUSED' : 'AUTO_PAUSED'), data.accumulatedActiveMs)
      s.pauseReason = reason
    })
  }

  /**
   * 세션 중 화면 기록 권한이 사라지면 서버 응답을 기다리지 않고 바로 멈춘다(Notion 화면 분석 7.2).
   * 서버에는 local-events로 알리고, 서버가 AUTO_PAUSED로 맞춘다. 권한을 다시 켜야 재개할 수 있다.
   */
  screenPermissionLost(): void {
    const s = this.state
    if (!s || s.status !== 'RUNNING') return
    this.settle('AUTO_PAUSED')
    s.error = SCREEN_PERMISSION_REVOKED
    s.pauseReason = 'REQUIRED_PERMISSION'
    this.localEvents.push({ sessionId: s.sessionId, localEventCode: SCREEN_PERMISSION_REVOKED, occurredAt: this.wallClock().toISOString() })
    this.publish('screen-permission-lost')
    void this.flushLocalEvents()
  }

  resume(): Promise<ApiResult<SessionSnapshot>> {
    if (this.state && !this.ready.screen()) return Promise.resolve(this.fail(SCREEN_PERMISSION_REVOKED))
    // [주의] 서버는 알림 권한을 검증하지 않는다. 시작과 같이 Desktop이 사용자 확인 기록으로 막는다(결정 022).
    if (this.state && !this.ready.notification()) return Promise.resolve(this.fail('LOCAL_NOTIFICATION_NOT_CONFIRMED'))
    return this.command('resume', 'resume', ['PAUSED', 'AUTO_PAUSED'], (s) => ({ path: `/api/v1/sessions/${s.sessionId}/resume`, body: { readiness: { screenAnalysisReady: this.ready.screen() } } }), (s) => {
      s.status = 'RUNNING'
      s.resumedAt = this.now()
      s.pauseReason = null
    })
  }

  extend(minutes: number): Promise<ApiResult<SessionSnapshot>> {
    return this.command('extend', String(minutes), ['RUNNING', 'PAUSED', 'AUTO_PAUSED', 'AWAITING_END_CONFIRMATION'], (s) => ({ path: `/api/v1/sessions/${s.sessionId}/extend`, body: { additionalDurationMs: minutes * 60_000 } }), (s, data) => {
      s.targetDurationMs = data.targetDurationMs ?? s.targetDurationMs + minutes * 60_000
      // 시간이 끝나 기다리던 중이면 연장과 함께 다시 센다.
      if (s.status === 'AWAITING_END_CONFIRMATION') { s.status = 'RUNNING'; s.resumedAt = this.now(); s.awaitSynced = false }
    })
  }

  /** 종료 버튼 시점의 전체 누적값을 보낸다(server session-end-frontend-handoff). 재시도에는 command가 처음 값·키를 그대로 쓴다. */
  end(): Promise<ApiResult<SessionSnapshot>> {
    return this.command('end', 'end', ACTIVE.filter((status) => status !== 'ENDING'), (s) => ({ path: `/api/v1/sessions/${s.sessionId}/end`, body: { accumulatedActiveMs: this.activeMs() } }), (s, data) => {
      this.settle('ENDED', data.accumulatedActiveMs)
    })
  }

  private activeMs(): number {
    const s = this.state
    if (!s) return 0
    const running = s.status === 'RUNNING' && s.resumedAt !== null ? this.now() - s.resumedAt : 0
    // 서버와 화면에는 정수 ms만 보낸다.
    return Math.floor(Math.min(s.targetDurationMs, s.baseActiveMs + Math.max(0, running)))
  }

  /** 지금까지 센 시간을 확정하고 멈춘다. 서버가 확정값을 주면 그 값을 쓴다. */
  private settle(status: SessionStatus, serverActiveMs?: number): void {
    const s = this.state
    if (!s) return
    s.baseActiveMs = serverActiveMs ?? this.activeMs()
    s.resumedAt = null
    s.status = status
  }

  private fail(code: string): ApiResult<SessionSnapshot> {
    if (this.state) { this.state.error = code; this.publish() }
    return { success: false, error: { code, retryable: false } }
  }

  private async command(
    name: Command,
    intent: string,
    allowed: readonly SessionStatus[],
    request: (s: State) => { path: string; body?: object },
    apply: (s: State, data: CommandResult) => void,
  ): Promise<ApiResult<SessionSnapshot>> {
    const s = this.state
    if (!s) return { success: false, error: { code: 'SESSION_NOT_FOUND', retryable: false } }
    if (s.busy || !allowed.includes(s.status)) return this.fail('SESSION_STATE_INVALID')
    // 같은 의도로 실패 뒤 다시 누르면 처음 보낸 키와 본문을 그대로 보내 서버가 두 번 처리하지 않게 한다.
    // (일시정지 본문의 누적 시간은 시간이 지나면 달라지므로 본문도 처음 것을 쓴다.)
    const { path, body: freshBody } = request(s)
    const saved = this.pending.get(name)
    const attempt = saved && saved.intent === intent ? saved : { intent, key: randomUUID(), body: freshBody }
    this.pending.set(name, attempt)
    const body = attempt.body
    const key = attempt.key
    s.busy = true
    s.error = null
    this.publish()
    const result = await this.auth.authorizedRequest({
      path, method: 'POST', expectedStatus: 200, parse: parseCommandResult, body,
      headers: { 'Idempotency-Key': key, 'If-Match-Version': String(s.version) },
    })
    if (this.state !== s) return { success: false, error: { code: 'SESSION_NOT_FOUND', retryable: false } }
    s.busy = false
    if (!result.success) {
      if (result.error.code === 'SESSION_VERSION_CONFLICT') { await this.refresh(s); this.publish('version-conflict') }
      // 서버가 무신호로 이미 끝낸 세션은 명령으로 되살리지 않는다(heartbeat와 같은 규칙, API_CONTRACT 세션 종료).
      if (result.error.code === 'SESSION_ABANDONED') { this.pending.clear(); this.settle('ABANDONED'); this.publish('server-abandoned') }
      return this.fail(result.error.code)
    }
    this.pending.delete(name)
    s.version = result.data.version
    apply(s, result.data)
    this.publish(name === 'pause' ? `pause:${intent}` : name)
    return { success: true, data: this.snapshot() as SessionSnapshot }
  }

  /** 다른 기기에서 상태가 바뀌었으면 서버 최신값으로 맞춘다. 로컬 값으로 서버를 덮어쓰지 않는다. */
  private async refresh(s: State): Promise<boolean> {
    const latest = await this.auth.authorizedRequest({ path: `/api/v1/sessions/${s.sessionId}`, method: 'GET', expectedStatus: 200, parse: parseRemoteSession })
    if (!latest.success || this.state !== s) return false
    this.pending.clear()
    s.version = latest.data.version
    if (latest.data.goals && latest.data.goalVersion && latest.data.goalVersion >= (s.goalVersion ?? 0)) {
      s.goals = latest.data.goals
      s.goalVersion = latest.data.goalVersion
    }
    s.targetDurationMs = latest.data.targetDurationMs
    // 권한 상실 이벤트를 서버에 전달하는 도중에는 최신 조회도 RUNNING을 돌려줄 수 있다.
    if (latest.data.status === 'RUNNING' && s.status === 'AUTO_PAUSED' && s.pauseReason === 'REQUIRED_PERMISSION') return true
    s.baseActiveMs = latest.data.accumulatedActiveMs
    s.status = latest.data.status
    s.resumedAt = latest.data.status === 'RUNNING' ? this.now() : null
    return true
  }

  private async flushLocalEvents(): Promise<void> {
    if (this.flushing) return
    this.flushing = true
    try {
      while (this.localEvents.length) {
        const { sessionId, ...body } = this.localEvents[0]
        const result = await this.auth.authorizedRequest({ path: `/api/v1/sessions/${sessionId}/local-events`, method: 'POST', expectedStatus: 200, parse: () => true, body, withDeviceId: true })
        // 일시적인 실패면 다음 주기에 다시 보낸다. 세션이 없는 등 다시 보내도 안 되는 실패는 버린다.
        if (!result.success && result.error.retryable) break
        this.localEvents.shift()
      }
    } finally {
      this.flushing = false
    }
  }

  /** 화면에 현재 상태를 알린다. 상태가 바뀌었으면 state.transition을 남긴다(trigger: 바꾼 원인). */
  private publish(trigger = 'sync'): void {
    const snapshot = this.snapshot()
    const mono = this.now()
    const wall = this.wallClock().getTime()
    const prev = this.last
    if (snapshot && (!prev || prev.sessionId !== snapshot.sessionId || prev.status !== snapshot.status)) {
      const same = prev?.sessionId === snapshot.sessionId
      const heldMono = same ? Math.round(mono - prev.mono) : 0
      const heldWall = same ? wall - prev.wall : 0
      // macOS 절전 중에는 monotonic clock이 멈출 수 있어 두 값이 5초 넘게 벌어지면 절전이 있었다고 표시한다.
      log('INFO', 'state.transition', { component: 'session', sessionId: snapshot.sessionId, from: same ? prev.status : null, to: snapshot.status, trigger, heldMono, heldWall, sleepSuspected: heldWall - heldMono > 5_000 })
      this.last = { sessionId: snapshot.sessionId, status: snapshot.status, mono, wall }
    }
    if (!snapshot && prev) {
      log('INFO', 'state.transition', { component: 'session', sessionId: prev.sessionId, from: prev.status, to: null, trigger, heldMono: Math.round(mono - prev.mono), heldWall: wall - prev.wall, sleepSuspected: (wall - prev.wall) - (mono - prev.mono) > 5_000 })
      this.last = null
    }
    this.emit(snapshot, trigger)
  }
}
