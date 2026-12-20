import type { SessionStatus } from '@focuson/shared-types'
import type { IpcResult } from './auth-contract.cjs'
import { isValidStoredGoalText } from './goal-contract.cjs'

// IPC_CONTRACT.md 세션 Channel. 세션 설정(D09)·집중 화면(D10)이 쓴다.
export const SESSION_CHANNELS = {
  focusSettings: 'session:focus-settings:get',
  start: 'session:start',
  addGoal: 'session:addGoal',
  current: 'session:current:get',
  changed: 'session:changed',
  pause: 'session:pause',
  resume: 'session:resume',
  extend: 'session:extend',
  end: 'session:end',
} as const

export type InterventionLevel = 'GENTLE' | 'NORMAL' | 'ACTIVE'
export type NotificationChannel = 'MOLE_UI' | 'MACOS_NOTIFICATION' | 'SOUND'
export type SessionOptions = { interventionLevel: InterventionLevel; notificationChannels: NotificationChannel[]; cameraAnalysisEnabled: boolean }
/** GET·PUT /users/me/focus-settings. 세션 시작 sessionOptions에는 breakSuggestionEnabled를 넣지 않는다(API_CONTRACT). */
const LEARNING_MESSENGERS = ['DISCORD', 'SLACK', 'KAKAOTALK', 'TEAMS', 'OTHER'] as const
export type LearningMessenger = typeof LEARNING_MESSENGERS[number]
export type FocusSettings = SessionOptions & { breakSuggestionEnabled: boolean; dailyTargetMs?: number; weeklyTargetMs?: number | null; retrospectiveEnabled?: boolean; preDistractionReminderEnabled?: boolean; learningMessengers?: LearningMessenger[] }
/** goalText는 집중 화면 표시용이며 서버로 보내지 않는다(서버는 goalId로 snapshot을 만든다). */
export type StartSessionInput = { goalText: string; targetDurationMs: number; timeZone: string; sessionOptions: SessionOptions; idempotencyKey: string }
  & ({ goalId: string; goalIds?: never } | { goalIds: string[]; goalId?: never })
export type SessionGoal = { goalId: string; goalText: string }
type GoalState = { goals: SessionGoal[]; goalVersion: number }
export type AddSessionGoalInput = { sessionId: string; goalId: string; goalVersion: number; replaceGoalId?: string }
export type StartedSession = Partial<GoalState> & { sessionId: string; status: string; version: number; targetDurationMs: number; accumulatedActiveMs: number; startedAt: string; interventionPolicyVersion: string }

/** 서버 세션 상태 (세션 상태 전이 정책). */
// 서버 계약 타입은 Desktop·Extension이 shared-types에서 함께 쓴다(타입만, 결정 025).
export type { SessionStatus }
/** GET /sessions/active · GET /sessions/{id} 응답 중 화면에 필요한 값 (2026-10-25 확정, 결정 023). */
export type RemoteSession = Partial<GoalState> & { sessionId: string; status: SessionStatus; version: number; goalText: string; targetDurationMs: number; accumulatedActiveMs: number; pauseReason: string | null }

// 멈춘 이유. 서버가 아직 보내지 않으면 null이고, 화면은 이유를 추측하지 않고 "자동으로 멈췄어요"라고만 한다.
const pauseReasonOf = (value: unknown) => typeof value === 'string' && /^[A-Z_]{1,40}$/u.test(value) ? value : null

/**
 * Main이 Renderer에 보내는 현재 세션. 누적 시간은 Main의 monotonic clock으로 계산한 값이며,
 * Renderer는 `RUNNING`일 때만 받은 뒤 흐른 시간을 더해 1초마다 다시 그린다.
 */
/** 집중 중 화면에 알릴 상태(session-states.html). Desktop이 직접 아는 것만: 생존 신호 실패·제외한 앱·민감한 화면·카메라 못 씀. */
export type SessionNotice = 'OFFLINE' | 'EXCLUDED_APP' | 'EXCLUDED_SITE' | 'CHROME_PROTECTED' | 'PRIVACY' | 'CAMERA_OFF'
export type SessionSnapshot = Partial<GoalState> & {
  sessionId: string
  goalText: string
  status: SessionStatus
  targetDurationMs: number
  accumulatedActiveMs: number
  /** 마지막 명령이 실패한 이유. 화면 안내용이며 상태는 바꾸지 않는다. */
  error: string | null
  busy: boolean
  /** 멈춘 이유(USER·APP_RESTART·REQUIRED_PERMISSION·EXTENSION_UNLINKED 등). 모르면 null. */
  pauseReason: string | null
  /** RUNNING일 때만. 없으면 빠진다. */
  notice?: SessionNotice
}

export type SessionsApi = {
  getFocusSettings(): Promise<IpcResult<FocusSettings>>
  start(input: StartSessionInput): Promise<IpcResult<StartedSession>>
  addGoal(input: AddSessionGoalInput): Promise<IpcResult<SessionSnapshot>>
  /** 진행 중 세션. Main에 없으면 서버의 활성 세션을 복구한다. 없으면 null. */
  getCurrent(): Promise<IpcResult<SessionSnapshot | null>>
  onChanged(callback: (snapshot: SessionSnapshot | null) => void): () => void
  pause(): Promise<IpcResult<SessionSnapshot>>
  resume(): Promise<IpcResult<SessionSnapshot>>
  extend(input: { minutes: number }): Promise<IpcResult<SessionSnapshot>>
  end(): Promise<IpcResult<SessionSnapshot>>
}

const LEVELS: readonly InterventionLevel[] = ['GENTLE', 'NORMAL', 'ACTIVE']
const CHANNELS: readonly NotificationChannel[] = ['MOLE_UI', 'MACOS_NOTIFICATION', 'SOUND']
export const MIN_MINUTES = 5
export const MAX_MINUTES = 720

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/u.test(value)
const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value)

function isChannelList(value: unknown): value is NotificationChannel[] {
  return Array.isArray(value) && value.length > 0 && new Set(value).size === value.length && value.every((item) => CHANNELS.includes(item as NotificationChannel))
}

export function isSessionOptions(value: unknown): value is SessionOptions {
  return isRecord(value) && Object.keys(value).length === 3 && LEVELS.includes(value.interventionLevel as InterventionLevel)
    && isChannelList(value.notificationChannels) && typeof value.cameraAnalysisEnabled === 'boolean'
}

/** IANA 시간대 이름인지 Intl로 확인한다. 서버는 이상한 값이면 Asia/Seoul로 처리한다. */
export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 64) return false
  try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true } catch { return false }
}

/** 집중 시간은 5~720분(12시간), 분 단위다. MVP에는 종료 없는 세션이 없다. */
export function isValidStartInput(value: unknown): value is StartSessionInput {
  if (!isRecord(value) || Object.keys(value).length !== 6 || !isUuid(value.idempotencyKey)) return false
  if (value.goalIds === undefined ? !isId(value.goalId) : value.goalId !== undefined
    || !Array.isArray(value.goalIds) || value.goalIds.length < 1 || value.goalIds.length > 3
    || ![...value.goalIds].every(isId) || new Set(value.goalIds).size !== value.goalIds.length) return false
  // 이미 저장된 목표의 문구는 표시용이다. 서버는 목표 ID로 저장된 내용을 읽는다.
  if (!isValidStoredGoalText(value.goalText)) return false
  const ms = value.targetDurationMs
  return typeof ms === 'number' && Number.isInteger(ms) && ms % 60000 === 0 && ms >= MIN_MINUTES * 60000 && ms <= MAX_MINUTES * 60000
    && isValidTimeZone(value.timeZone) && isSessionOptions(value.sessionOptions)
}

const isTarget = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value % 60000 === 0 && value >= min * 60000 && value <= max * 60000

export function parseFocusSettings(value: unknown): FocusSettings | null {
  if (!isRecord(value) || !LEVELS.includes(value.interventionLevel as InterventionLevel) || !isChannelList(value.notificationChannels)
    || typeof value.cameraAnalysisEnabled !== 'boolean' || typeof value.breakSuggestionEnabled !== 'boolean') return null
  const { dailyTargetMs, weeklyTargetMs, retrospectiveEnabled, preDistractionReminderEnabled, learningMessengers } = value
  if (learningMessengers !== undefined && (!Array.isArray(learningMessengers) || learningMessengers.length > LEARNING_MESSENGERS.length
    || new Set(learningMessengers).size !== learningMessengers.length || !learningMessengers.every((item) => LEARNING_MESSENGERS.includes(item)))) return null
  if (preDistractionReminderEnabled !== undefined && typeof preDistractionReminderEnabled !== 'boolean') return null
  if (retrospectiveEnabled !== undefined && typeof retrospectiveEnabled !== 'boolean') return null
  if (dailyTargetMs !== undefined && !isTarget(dailyTargetMs, 10, 600)) return null
  if (weeklyTargetMs !== undefined && weeklyTargetMs !== null && !isTarget(weeklyTargetMs, 60, 4200)) return null
  return { interventionLevel: value.interventionLevel as InterventionLevel, notificationChannels: value.notificationChannels, cameraAnalysisEnabled: value.cameraAnalysisEnabled, breakSuggestionEnabled: value.breakSuggestionEnabled,
    ...(dailyTargetMs === undefined ? {} : { dailyTargetMs }),
    ...(weeklyTargetMs === undefined ? {} : { weeklyTargetMs }),
    ...(preDistractionReminderEnabled === undefined ? {} : { preDistractionReminderEnabled }),
    ...(retrospectiveEnabled === undefined ? {} : { retrospectiveEnabled }),
    ...(learningMessengers === undefined ? {} : { learningMessengers }),
  }
}

/** Renderer가 보낸 저장 입력은 허용된 필드만 받는다. */
export function isFocusSettingsInput(value: unknown): value is FocusSettings {
  const parsed = parseFocusSettings(value)
  return isRecord(value) && parsed !== null && Object.keys(value).every((key) => Object.hasOwn(parsed, key))
}

const STATUSES: readonly SessionStatus[] = ['RUNNING', 'PAUSED', 'AUTO_PAUSED', 'AWAITING_END_CONFIRMATION', 'ENDING', 'ENDED', 'ABANDONED']
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0
export const isSessionStatus = (value: unknown): value is SessionStatus => STATUSES.includes(value as SessionStatus)

export function parseSessionGoalState(value: unknown): GoalState | null {
  if (!isRecord(value) || !isCount(value.goalVersion) || value.goalVersion < 1
    || !Array.isArray(value.goals) || value.goals.length < 1 || value.goals.length > 3) return null
  const goals = []
  for (const item of value.goals) {
    if (!isRecord(item) || !isId(item.goalId) || typeof item.goalText !== 'string' || !item.goalText.trim()) return null
    goals.push({ goalId: item.goalId, goalText: item.goalText })
  }
  return new Set(goals.map(({ goalId }) => goalId)).size === goals.length ? { goals, goalVersion: value.goalVersion } : null
}

function optionalGoalState(value: Record<string, unknown>): Partial<GoalState> | null {
  return value.goals === undefined && value.goalVersion === undefined ? {} : parseSessionGoalState(value)
}

export function isAddSessionGoalInput(value: unknown): value is AddSessionGoalInput {
  return isRecord(value) && Object.keys(value).every((key) => ['sessionId', 'goalId', 'goalVersion', 'replaceGoalId'].includes(key))
    && isId(value.sessionId) && isId(value.goalId) && isCount(value.goalVersion) && value.goalVersion >= 1
    && (!Object.hasOwn(value, 'replaceGoalId') || (isId(value.replaceGoalId) && value.replaceGoalId !== value.goalId))
}

export function parseStartedSession(value: unknown): StartedSession | null {
  if (!isRecord(value) || !isId(value.sessionId) || typeof value.status !== 'string' || typeof value.interventionPolicyVersion !== 'string') return null
  if (!isCount(value.version) || !isCount(value.targetDurationMs) || !isCount(value.accumulatedActiveMs)) return null
  if (typeof value.startedAt !== 'string' || !Number.isFinite(Date.parse(value.startedAt))) return null
  const goalState = optionalGoalState(value)
  if (goalState === null) return null
  return { ...goalState, sessionId: value.sessionId, status: value.status, version: value.version, targetDurationMs: value.targetDurationMs, accumulatedActiveMs: value.accumulatedActiveMs, startedAt: value.startedAt, interventionPolicyVersion: value.interventionPolicyVersion }
}

// GET /sessions/active · /sessions/{id} 확정 형식(결정 023): { sessionId, status, version, goalTextSnapshot, targetDurationMs, accumulatedActiveMs }
export function parseRemoteSession(value: unknown): RemoteSession | null {
  if (!isRecord(value) || !isId(value.sessionId) || !isSessionStatus(value.status) || !isCount(value.version)) return null
  if (typeof value.goalTextSnapshot !== 'string' || !isCount(value.targetDurationMs) || !isCount(value.accumulatedActiveMs)) return null
  const goalState = optionalGoalState(value)
  if (goalState === null) return null
  return { ...goalState, sessionId: value.sessionId, status: value.status, version: value.version, goalText: value.goalTextSnapshot, targetDurationMs: value.targetDurationMs, accumulatedActiveMs: value.accumulatedActiveMs, pauseReason: pauseReasonOf(value.pauseReason) }
}

/** 상태 명령(pause·resume·extend·end) 응답의 공통 부분. 없는 값은 이전 값을 유지한다. */
export type CommandResult = { status?: SessionStatus; version: number; accumulatedActiveMs?: number; targetDurationMs?: number }
export function parseCommandResult(value: unknown): CommandResult | null {
  if (!isRecord(value) || !isCount(value.version)) return null
  if (value.status !== undefined && !isSessionStatus(value.status)) return null
  if (value.accumulatedActiveMs !== undefined && !isCount(value.accumulatedActiveMs)) return null
  if (value.targetDurationMs !== undefined && !isCount(value.targetDurationMs)) return null
  return { status: value.status as SessionStatus | undefined, version: value.version, accumulatedActiveMs: value.accumulatedActiveMs as number | undefined, targetDurationMs: value.targetDurationMs as number | undefined }
}

export type HeartbeatResult = { status: SessionStatus; accumulatedActiveMs: number; pauseReason: string | null; version?: number }
export function parseHeartbeat(value: unknown): HeartbeatResult | null {
  if (!isRecord(value) || !isSessionStatus(value.status) || !isCount(value.accumulatedActiveMs)) return null
  // 서버가 version을 주면 그대로 쓰고, 구버전 서버처럼 없거나 형식이 다르면 비운다.
  const version = isCount(value.version) ? value.version : undefined
  return { status: value.status, accumulatedActiveMs: value.accumulatedActiveMs, pauseReason: pauseReasonOf(value.pauseReason), ...(version === undefined ? {} : { version }) }
}

/** POST /sessions/{id}/local-events 응답. 본문이 비었거나 값이 없어도 성공으로 보고, 있는 값만 쓴다. */
export type LocalEventResult = { version?: number; accumulatedActiveMs?: number }
export function parseLocalEventResult(value: unknown): LocalEventResult {
  if (!isRecord(value)) return {}
  return {
    ...(isCount(value.version) ? { version: value.version } : {}),
    ...(isCount(value.accumulatedActiveMs) ? { accumulatedActiveMs: value.accumulatedActiveMs } : {}),
  }
}

/** Main이 보낸 Event가 화면용 세션 형식인지 확인한다. */
export function isSessionSnapshot(value: unknown): value is SessionSnapshot {
  return isRecord(value) && isId(value.sessionId) && typeof value.goalText === 'string' && isSessionStatus(value.status)
    && isCount(value.targetDurationMs) && isCount(value.accumulatedActiveMs) && (value.error === null || typeof value.error === 'string') && typeof value.busy === 'boolean'
    && (value.pauseReason === null || typeof value.pauseReason === 'string') && optionalGoalState(value) !== null
}

/** 연장도 5~720분(12시간)이다. */
export const isValidExtendMinutes = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= MIN_MINUTES && (value as number) <= MAX_MINUTES
