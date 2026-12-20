// GET /api/v1/sessions/active 응답 (Desktop과 같은 계약, Desktop 결정 023). 활성 세션이 없으면 204 → null.
// [주의] node --test로 직접 실행하므로 상대 import를 두지 않는다.

import type { SessionStatus } from '@focuson/shared-types'

// 서버 계약 타입은 Desktop과 함께 shared-types에서 가져온다(타입만, 결정 015).
export type { SessionStatus }
export type ActiveSession = { sessionId: string; status: SessionStatus; goalText: string; goals: string[]; targetDurationMs: number; accumulatedActiveMs: number }

const STATUSES: readonly SessionStatus[] = ['RUNNING', 'PAUSED', 'AUTO_PAUSED', 'AWAITING_END_CONFIRMATION', 'ENDING', 'ENDED', 'ABANDONED']
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0

/** 활성 세션이 없으면 { none: true }. 형식이 맞지 않으면 null(계약 위반). */
export function parseActiveSession(value: unknown): ActiveSession | { none: true } | null {
  if (value === null) return { none: true }
  if (!isRecord(value) || typeof value.sessionId !== 'string' || !STATUSES.includes(value.status as SessionStatus)) return null
  if (typeof value.goalTextSnapshot !== 'string' || !isCount(value.targetDurationMs) || !isCount(value.accumulatedActiveMs)) return null
  const goals = parseGoals(value.goals, value.goalTextSnapshot)
  return { sessionId: value.sessionId, status: value.status as SessionStatus, goalText: goals[0], goals, targetDurationMs: value.targetDurationMs, accumulatedActiveMs: value.accumulatedActiveMs + sinceAccumulated(value) }
}

/**
 * 집중 도중 교체·추가한 목표는 goals[]에만 반영된다(goalTextSnapshot은 시작 시점 값). goals[]가 비었거나 없을 때만 snapshot으로 되돌린다.
 */
function parseGoals(value: unknown, snapshot: string): string[] {
  const goals = Array.isArray(value)
    ? value.flatMap((goal) => isRecord(goal) && typeof goal.goalText === 'string' && goal.goalText.trim() ? [goal.goalText] : [])
    : []
  return goals.length ? goals : [snapshot]
}

/**
 * 서버 누적 시간은 마지막 heartbeat(10초 주기) 때 값이라 그만큼 늦다. RUNNING이면 서버가 함께 주는
 * `serverNow - accumulatedAt`(두 값 모두 서버 시계라 기기 시계와 무관)만큼 더해 Desktop과 맞춘다(#255, 서버 #251).
 * 값이 없거나(예전 서버·RUNNING 아님) 읽을 수 없으면 0이다.
 */
function sinceAccumulated(value: Record<string, unknown>): number {
  if (value.status !== 'RUNNING' || typeof value.accumulatedAt !== 'string' || typeof value.serverNow !== 'string') return 0
  const gap = Date.parse(value.serverNow) - Date.parse(value.accumulatedAt)
  return Number.isFinite(gap) ? Math.max(0, Math.round(gap)) : 0
}

/**
 * 팝업에 그릴 누적 시간. 시간은 서버(Desktop이 보고한 값)가 확정하고, 팝업은 받은 뒤 흐른 시간만 화면용으로 더한다(결정 003).
 * 목표 시간을 넘겨 그리지 않는다.
 */
export function displayActiveMs(session: ActiveSession, fetchedAt: number, now: number): number {
  const running = session.status === 'RUNNING' ? Math.max(0, now - fetchedAt) : 0
  return Math.min(session.targetDurationMs, session.accumulatedActiveMs + running)
}

/**
 * 새로 받은 세션을 화면에 쓸 값으로 맞춘다. 서버 누적 시간은 Desktop이 heartbeat·멈춤을 보낼 때만 바뀌어,
 * 조회할 때마다 화면 시간이 뒤로 튈 수 있다. 같은 세션이 계속 실행 중이면 이미 그린 시간보다 줄이지 않는다.
 */
export function keepForward(prev: { session: ActiveSession; fetchedAt: number } | null, next: ActiveSession, at: number): ActiveSession {
  if (!prev || prev.session.sessionId !== next.sessionId || prev.session.status !== 'RUNNING' || next.status !== 'RUNNING') return next
  return { ...next, accumulatedActiveMs: Math.max(next.accumulatedActiveMs, displayActiveMs(prev.session, prev.fetchedAt, at)) }
}

export function formatClock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  const hours = Math.floor(seconds / 3600)
  const mm = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0')
  const ss = String(seconds % 60).padStart(2, '0')
  return hours ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

export function formatDurationLabel(ms: number): string {
  const totalMinutes = Math.max(0, Math.round(ms / 60_000))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (!hours) return `${minutes}분`
  return minutes ? `${hours}시간 ${minutes}분` : `${hours}시간`
}

export function progressPercent(activeMs: number, targetDurationMs: number): number {
  if (!Number.isFinite(targetDurationMs) || targetDurationMs <= 0) return 0
  return Math.max(0, Math.min(100, (activeMs / targetDurationMs) * 100))
}
