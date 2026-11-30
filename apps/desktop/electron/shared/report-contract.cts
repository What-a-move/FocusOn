import { parseActivityTimeline, parseWaitingIntervals, type ActivityInterval, type WaitingInterval } from './report-timeline.js'
import type { PatternRange, PatternReport } from './report-patterns.cjs'
import type { IpcResult } from './auth-contract.cjs'

// IPC_CONTRACT.md 리포트 Channel. 홈 대시보드(집중 달력·지난 목표)가 쓴다.
export const REPORT_CHANNELS = {
  calendar: 'report:calendar:get',
  progress: 'report:progress:get',
  reminderEstimate: 'report:reminder:estimate',
  daily: 'report:daily:get',
  patterns: 'report:patterns:get',
  sessionSummary: 'report:session-summary:get',
  retrospective: 'report:retrospective:save',
  previousFocusRate: 'report:previous-focus-rate:get',
  sessionPauses: 'report:session-pauses:get',
  offTaskBreakdown: 'report:off-task-breakdown:get',
  learningSummary: 'report:learning-summary:get',
  learningNotes: 'report:learning-notes:list',
} as const

/** GET /api/v1/reports/calendar 의 날짜 하나. hasStudyActivity는 서버가 totalActiveMs >= 60000으로 계산한다. */
export type CalendarDay = { date: string; totalActiveMs: number; sessionCount: number; hasStudyActivity: boolean; dailyTargetAchieved?: boolean }
export type CalendarMonth = { month: string; studyDayCount: number; days: CalendarDay[] }

/** GET /api/v1/reports/daily 의 세션 카드. 항목 형식은 2026-10-24 확정(결정 020). */
export type DailySession = { sessionId: string; goal: string; startedAt: string; endedAt: string | null; activeMs: number }
export type DailyFlow = { relatedMs: number; unrelatedMs: number; uncertainMs: number; unavailableMs: number }
export type DailyReport = { date: string; totalActiveMs: number; sessions: DailySession[]; flow?: DailyFlow }
export type FocusProgress = {
  date: string
  today: { totalActiveMs: number; dailyTargetMs: number; achieved?: boolean }
  week: { totalActiveMs: number; weeklyTargetMs: number | null }
  streak?: { currentDays: number; longestDays: number }
}

/**
 * GET /api/v1/sessions/{id}/summary. 시간 필드 이름은 리포트 설계서 3.1을 따른다.
 * 나머지(status·startedAt·endedAt·연장·멈춤·자동 멈춤·알림 횟수)는 Notion에 이름이 없어 제안 형식이며, 없으면 null(화면에 `기록 없음`)이다.
 */
type GoalFocusTime = { goalId: string; goalTextSnapshot: string; matchedActiveMs: number }

const INTERVENTION_STATUSES = ['PENDING', 'ACKNOWLEDGED', 'DISMISSED', 'EXPIRED', 'NOT_OFF_TASK'] as const
type InterventionHistoryItem = {
  interventionId: string
  type: 'OFF_TASK' | 'BREAK_SUGGESTION'
  status: typeof INTERVENTION_STATUSES[number]
  deliveredAt: string
}
type InterventionStats = {
  offTaskCount: number
  breakCount: number
  acknowledgedCount: number
  notOffTaskCount: number
  promptlyReturnedCount: number | null
  returnCount: number
  averageReturnMs: number | null
  history: InterventionHistoryItem[]
}

export type SessionSummary = {
  sessionId: string
  goalText: string
  status: 'ENDED' | 'ABANDONED' | null
  startedAt: string | null
  endedAt: string | null
  targetDurationMs: number
  accumulatedActiveMs: number
  totalPausedMs: number | null
  activityTimeline?: ActivityInterval[]
  /** 목표 도달 뒤 연장·종료까지 기다린 구간(#477). 구버전 서버는 주지 않는다. */
  waitingIntervals?: WaitingInterval[]
  goalFocusTimes?: GoalFocusTime[]
  relatedDurationMs: number | null
  unrelatedDurationMs: number | null
  uncertainDurationMs: number | null
  /** 제외 사이트에 머문 활성 시간. 구버전 서버는 주지 않아 null이다. */
  excludedDurationMs: number | null
  extensionCount: number | null
  extendedDurationMs: number | null
  pauseCount: number | null
  autoPauseCount: number | null
  autoPauseReasons: string[]
  interventionCount: number | null
  interventionStats?: InterventionStats
}
/** GET /api/v1/sessions/{id}/learning-summary. 생성 중·근거 부족·실패도 200으로 오고 상태로 구분한다. */
export type LearningSummaryStatus = 'QUEUED' | 'GENERATING' | 'READY' | 'INSUFFICIENT_DATA' | 'FAILED'
/** 핵심 개념 하나(Notion 리포트 설계서 5.3). sessionEvidence는 세션에서 확인한 내용이며 원문·URL을 담지 않는다. */
export type KeyConcept = { name: string; briefExplanation: string; sessionEvidence: string | null }
export type LearningSummary = { status: LearningSummaryStatus; overview: string | null; keyConcepts: KeyConcept[]; nextStartPrompt: string | null }
/** GET /api/v1/learning-summaries 의 노트 한 장. 서버는 정리가 끝난(READY) 회차만 endedAt 최신순으로 준다. */
export type LearningNote = { sessionId: string; goalText: string; studyDate: string; accumulatedActiveMs: number; keyConcepts: KeyConcept[]; goalCount?: number }
export type LearningNoteList = { items: LearningNote[]; nextCursor: string | null }

export type SessionPause = { pausedAt: string; resumedAt: string | null; pauseReason: string }

export const RETROSPECTIVE_RATINGS = ['GOOD', 'OKAY', 'BAD'] as const
export const RETROSPECTIVE_REASONS = ['SELF_TIRED', 'SELF_NOISE', 'SELF_TOO_MANY_GOALS', 'APP_FALSE_ALERT', 'APP_TOO_FREQUENT', 'APP_LATE_ALERT', 'APP_BLUR_ANNOYING'] as const
export type RetrospectiveInput = {
  sessionId: string
  rating: typeof RETROSPECTIVE_RATINGS[number]
  reasonCodes?: Array<typeof RETROSPECTIVE_REASONS[number]>
  note?: string
}

const OFF_TASK_CATEGORIES = ['VIDEO', 'SNS', 'COMMUNITY', 'SHOPPING', 'GAME', 'MESSENGER', 'NEWS', 'OTHER'] as const
type OffTaskCategory = typeof OFF_TASK_CATEGORIES[number]
export type OffTaskShare = { category: OffTaskCategory; share: number }
export type OffTaskReport = {
  categories: OffTaskShare[]
  routes?: { browser: number; otherApp: number }
  consecutive: Array<{ firstAt: string; secondAt: string }>
}

export type FocusComparisonInput = { sessionId: string; startedAt: string }
export type ReminderEstimate = { status: 'ready'; activeMs: number } | { status: 'insufficient' | 'tooEarly' }

export type ReportsApi = {
  getReminderEstimate(): Promise<IpcResult<ReminderEstimate>>
  saveRetrospective(input: RetrospectiveInput): Promise<IpcResult<{ saved: true }>>
  getProgress(input: { date: string }): Promise<IpcResult<FocusProgress>>
  getCalendar(input: { month: string }): Promise<IpcResult<CalendarMonth>>
  getPatterns(input: { days: PatternRange }): Promise<IpcResult<PatternReport>>
  getDaily(input: { date: string }): Promise<IpcResult<DailyReport>>
  getSessionSummary(input: { sessionId: string }): Promise<IpcResult<SessionSummary>>
  getPreviousFocusRate(input: FocusComparisonInput): Promise<IpcResult<number | null>>
  getSessionPauses(input: { sessionId: string }): Promise<IpcResult<SessionPause[]>>
  getOffTaskBreakdown(input: { sessionId: string }): Promise<IpcResult<OffTaskReport>>
  getLearningSummary(input: { sessionId: string }): Promise<IpcResult<LearningSummary>>
  listLearningNotes(input: { cursor: string | null }): Promise<IpcResult<LearningNoteList>>
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0
const isTime = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value))

export function isValidMonth(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/u.test(value)
}

export function isValidDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

export function parseFocusProgress(value: unknown): FocusProgress | null {
  if (!isRecord(value) || !isValidDate(value.date) || !isRecord(value.today) || !isRecord(value.week)) return null
  const { today, week, streak } = value
  if (!isCount(today.totalActiveMs) || !isCount(today.dailyTargetMs) || today.dailyTargetMs === 0
    || !isCount(week.totalActiveMs) || (week.weeklyTargetMs !== null && (!isCount(week.weeklyTargetMs) || week.weeklyTargetMs === 0))) return null
  return {
    date: value.date,
    today: { totalActiveMs: today.totalActiveMs, dailyTargetMs: today.dailyTargetMs,
      ...(typeof today.achieved === 'boolean' ? { achieved: today.achieved } : {}) },
    week: { totalActiveMs: week.totalActiveMs, weeklyTargetMs: week.weeklyTargetMs },
    ...(isRecord(streak) && isCount(streak.currentDays) && isCount(streak.longestDays) && streak.longestDays >= streak.currentDays
      ? { streak: { currentDays: streak.currentDays, longestDays: streak.longestDays } } : {}),
  }
}

export function parseCalendar(value: unknown): CalendarMonth | null {
  if (!isRecord(value) || !isValidMonth(value.month) || !isCount(value.studyDayCount) || !Array.isArray(value.days)) return null
  const days: CalendarDay[] = []
  for (const item of value.days) {
    if (!isRecord(item) || !isValidDate(item.date) || !item.date.startsWith(value.month)) return null
    if (!isCount(item.totalActiveMs) || !isCount(item.sessionCount) || typeof item.hasStudyActivity !== 'boolean') return null
    days.push({ date: item.date, totalActiveMs: item.totalActiveMs, sessionCount: item.sessionCount, hasStudyActivity: item.hasStudyActivity, ...(typeof item.dailyTargetAchieved === 'boolean' ? { dailyTargetAchieved: item.dailyTargetAchieved } : {}) })
  }
  return { month: value.month, studyDayCount: value.studyDayCount, days }
}

// 세션 항목 제안 형식: { sessionId, goalTextSnapshot, startedAt, endedAt, accumulatedActiveMs }
export function parseDaily(value: unknown): DailyReport | null {
  if (!isRecord(value) || !isValidDate(value.date) || !isCount(value.totalActiveMs) || !Array.isArray(value.sessions)) return null
  const sessions: DailySession[] = []
  for (const item of value.sessions) {
    if (!isRecord(item) || typeof item.sessionId !== 'string' || typeof item.goalTextSnapshot !== 'string' || !isTime(item.startedAt)) return null
    if (!(item.endedAt === null || isTime(item.endedAt)) || !isCount(item.accumulatedActiveMs)) return null
    sessions.push({ sessionId: item.sessionId, goal: item.goalTextSnapshot, startedAt: item.startedAt, endedAt: item.endedAt, activeMs: item.accumulatedActiveMs })
  }
  const { relatedDurationMs: relatedMs, unrelatedDurationMs: unrelatedMs, uncertainDurationMs: uncertainMs, totalActiveMs } = value
  const flow = isCount(relatedMs) && isCount(unrelatedMs) && isCount(uncertainMs)
    && totalActiveMs > 0 && relatedMs + unrelatedMs + uncertainMs <= totalActiveMs
    ? { relatedMs, unrelatedMs, uncertainMs, unavailableMs: totalActiveMs - relatedMs - unrelatedMs - uncertainMs }
    : undefined
  return { date: value.date, totalActiveMs, sessions, ...(flow ? { flow } : {}) }
}

// 세션 ID는 문자열이다(API에서 BIGINT를 string으로 보냄). 경로에 넣으므로 영문·숫자·하이픈만 받는다.
export function isValidSessionId(value: unknown): value is string {
  return typeof value === 'string' && /^[\w-]{1,64}$/u.test(value)
}

const isNumericSessionId = (value: unknown): value is string =>
  typeof value === 'string' && /^[1-9]\d{0,18}$/u.test(value) && BigInt(value) <= BigInt('9223372036854775807')

export function isFocusComparisonInput(value: unknown): value is FocusComparisonInput {
  return isRecord(value) && Object.keys(value).length === 2 && isNumericSessionId(value.sessionId)
    && isTime(value.startedAt) && /^\d{4}-\d{2}-\d{2}T/u.test(value.startedAt)
}

export function parseEarlierEndedSessions(value: unknown, cursor: string): string[] | null {
  if (!isRecord(value) || !Array.isArray(value.items)) return null
  const sessions: string[] = []
  let before = BigInt(cursor)
  for (const item of value.items) {
    if (!isRecord(item) || !isNumericSessionId(item.sessionId) || typeof item.status !== 'string') return null
    const id = BigInt(item.sessionId)
    if (id >= before) return null
    before = id
    if (item.status === 'ENDED') sessions.push(item.sessionId)
  }
  return sessions
}

const optionalCount = (value: unknown): number | null => isCount(value) ? value : null
const LEARNING_STATUSES: readonly LearningSummaryStatus[] = ['QUEUED', 'GENERATING', 'READY', 'INSUFFICIENT_DATA', 'FAILED']

export function isRetrospectiveInput(value: unknown): value is RetrospectiveInput {
  if (!isRecord(value) || !isValidSessionId(value.sessionId)
    || !RETROSPECTIVE_RATINGS.includes(value.rating as RetrospectiveInput['rating'])
    || !Object.keys(value).every((key) => ['sessionId', 'rating', 'reasonCodes', 'note'].includes(key))) return false
  const { rating, reasonCodes, note } = value
  if (rating !== 'BAD') return reasonCodes === undefined && note === undefined
  return (reasonCodes === undefined || (Array.isArray(reasonCodes) && reasonCodes.length <= RETROSPECTIVE_REASONS.length
    && new Set(reasonCodes).size === reasonCodes.length && reasonCodes.every((reason) => RETROSPECTIVE_REASONS.includes(reason))))
    && (note === undefined || (typeof note === 'string' && note.trim().length <= 100))
}

/** 제안 응답의 집계가 맞을 때만 할 일 통계를 추가한다. 기존 리포트는 계속 읽을 수 있다. */
function parseGoalFocusTimes(value: unknown, relatedMs: number | null): GoalFocusTime[] | undefined {
  if (!Array.isArray(value) || relatedMs === null) return undefined
  const ids = new Set<string>()
  const goals: GoalFocusTime[] = []
  let remaining = relatedMs
  for (const item of value) {
    if (!isRecord(item) || !isValidSessionId(item.goalId) || ids.has(item.goalId)
      || typeof item.goalTextSnapshot !== 'string' || !item.goalTextSnapshot.trim()
      || !isCount(item.matchedActiveMs) || item.matchedActiveMs > remaining) return undefined
    ids.add(item.goalId)
    remaining -= item.matchedActiveMs
    goals.push({ goalId: item.goalId, goalTextSnapshot: item.goalTextSnapshot.trim(), matchedActiveMs: item.matchedActiveMs })
  }
  return goals
}

/** 종료 이력에는 최초 전송이 확인된 이벤트만 포함된다. 사용자 확인과 화면 복귀는 별개다. */
function parseInterventionStats(value: unknown, startedAt: unknown, endedAt: unknown): InterventionStats | undefined {
  if (!Array.isArray(value)) return undefined
  const start = isTime(startedAt) ? Date.parse(startedAt) : -Infinity
  const end = isTime(endedAt) ? Date.parse(endedAt) : Infinity
  const ids = new Set<string>()
  const history: InterventionHistoryItem[] = []
  let offTaskCount = 0
  let breakCount = 0
  let acknowledgedCount = 0
  let notOffTaskCount = 0
  let promptlyReturned = 0
  let timelyComplete = true
  let returnCount = 0
  let totalReturnMs = 0

  for (const item of value) {
    if (!isRecord(item)) return undefined
    const { interventionId, type, deliveredAt, returnedAt, returnedPromptly } = item
    const status = INTERVENTION_STATUSES.find((known) => known === item.status)
    if (type === 'GOAL_ADD_PROMPT') continue
    if ((type !== 'OFF_TASK' && type !== 'BREAK_SUGGESTION') || !isValidSessionId(interventionId) || ids.has(interventionId)
      || !status || !isTime(deliveredAt)) return undefined
    const delivered = Date.parse(deliveredAt)
    if (delivered < start || delivered > end || (type === 'BREAK_SUGGESTION' && status === 'NOT_OFF_TASK')) return undefined

    ids.add(interventionId)
    history.push({ interventionId, type, status, deliveredAt })
    if (status === 'ACKNOWLEDGED') acknowledgedCount += 1
    if (type === 'BREAK_SUGGESTION') { breakCount += 1; continue }
    offTaskCount += 1
    if (status === 'NOT_OFF_TASK') { notOffTaskCount += 1; continue }

    if (returnedAt === null && returnedPromptly !== true) continue
    if (!isTime(returnedAt)) { timelyComplete = false; continue }
    const returned = Date.parse(returnedAt)
    if (returned <= delivered || returned > end) { timelyComplete = false; continue }
    returnCount += 1
    totalReturnMs += returned - delivered
    if (returnedPromptly === true) promptlyReturned += 1
    else if (returnedPromptly !== false) timelyComplete = false
  }

  history.sort((a, b) => Date.parse(a.deliveredAt) - Date.parse(b.deliveredAt))
  return {
    offTaskCount, breakCount, acknowledgedCount, notOffTaskCount, history, returnCount,
    promptlyReturnedCount: timelyComplete ? promptlyReturned : null,
    averageReturnMs: returnCount ? Math.round(totalReturnMs / returnCount) : null,
  }
}

export function parseSessionSummary(value: unknown): SessionSummary | null {
  if (!isRecord(value) || typeof value.sessionId !== 'string' || typeof value.goalSnapshot !== 'string') return null
  if (!isCount(value.targetDurationMs) || !isCount(value.accumulatedActiveMs)) return null
  const interventionStats = parseInterventionStats(value.interventionHistory, value.startedAt, value.endedAt)
  const activityTimeline = parseActivityTimeline(value.activityTimeline)
  const waitingIntervals = parseWaitingIntervals(value.waitingIntervals)
  const relatedDurationMs = optionalCount(value.relatedDurationMs)
  const goalFocusTimes = parseGoalFocusTimes(value.goalFocusTimes, relatedDurationMs !== null && relatedDurationMs <= value.accumulatedActiveMs ? relatedDurationMs : null)
  return {
    sessionId: value.sessionId,
    goalText: value.goalSnapshot,
    status: value.status === 'ENDED' || value.status === 'ABANDONED' ? value.status : null,
    startedAt: isTime(value.startedAt) ? value.startedAt : null,
    endedAt: isTime(value.endedAt) ? value.endedAt : null,
    targetDurationMs: value.targetDurationMs,
    accumulatedActiveMs: value.accumulatedActiveMs,
    totalPausedMs: optionalCount(value.totalPausedMs),
    relatedDurationMs,
    ...(activityTimeline === undefined ? {} : { activityTimeline }),
    ...(waitingIntervals === undefined ? {} : { waitingIntervals }),
    ...(goalFocusTimes === undefined ? {} : { goalFocusTimes }),
    unrelatedDurationMs: optionalCount(value.unrelatedDurationMs),
    uncertainDurationMs: optionalCount(value.uncertainDurationMs),
    excludedDurationMs: optionalCount(value.excludedDurationMs),
    extensionCount: optionalCount(value.extensionCount),
    extendedDurationMs: optionalCount(value.extendedDurationMs),
    pauseCount: optionalCount(value.pauseCount),
    autoPauseCount: optionalCount(value.autoPauseCount),
    autoPauseReasons: Array.isArray(value.autoPauseReasons) ? value.autoPauseReasons.filter((reason): reason is string => typeof reason === 'string') : [],
    interventionCount: optionalCount(value.interventionCount),
    ...(interventionStats === undefined ? {} : { interventionStats }),
  }
}

export function parseSessionPauses(value: unknown): SessionPause[] | null {
  if (!Array.isArray(value)) return null
  const pauses: SessionPause[] = []
  let previousEnd = -Infinity
  for (const item of value) {
    if (!isRecord(item) || !isTime(item.pausedAt) || typeof item.pauseReason !== 'string' || !item.pauseReason.trim()) return null
    const { pausedAt, resumedAt, pauseReason } = item
    if (resumedAt !== null && !isTime(resumedAt)) return null
    const start = Date.parse(pausedAt)
    const end = resumedAt === null ? Infinity : Date.parse(resumedAt)
    if (start < previousEnd || end < start) return null
    pauses.push({ pausedAt, resumedAt, pauseReason })
    previousEnd = end
  }
  return pauses
}

/** 분석 기록 중 저장된 딴짓 분류만 집계한다. 이전 회차의 누락 값은 분류된 기록 수에서 뺀다. */
export function parseOffTaskBreakdown(value: unknown): OffTaskReport | null {
  if (!Array.isArray(value)) return null
  const counts = new Map<OffTaskCategory, number>()
  let total = 0
  let previous: string | null = null
  const routeCounts = { browser: 0, otherApp: 0 }
  let unknownRoute = false
  const consecutive: OffTaskReport['consecutive'] = []
  for (const item of value) {
    if (!isRecord(item) || item.relation !== 'UNRELATED') { previous = null; continue }
    const category = OFF_TASK_CATEGORIES.find((entry) => entry === item.offTaskCategory)
    if (category) {
      counts.set(category, (counts.get(category) ?? 0) + 1)
      total += 1
    }
    if (item.analysisStatus !== 'COMPLETED') { previous = null; continue }
    switch (item.contentSource) {
      case 'TAB_META':
      case 'CHROME_DOM': routeCounts.browser += 1; break
      case 'APP_META':
      case 'DESKTOP_APP_OCR': routeCounts.otherApp += 1; break
      default: unknownRoute = true
    }
    if (!isTime(item.observedAt)) { previous = null; continue }
    if (previous && Date.parse(previous) < Date.parse(item.observedAt)) {
      consecutive.push({ firstAt: previous, secondAt: item.observedAt })
    }
    previous = item.observedAt
  }
  const categories = Array.from(counts, ([category, count]) => ({ category, share: count / total }))
    .sort((left, right) => right.share - left.share)
  const routeTotal = routeCounts.browser + routeCounts.otherApp
  return { categories, consecutive, ...(!unknownRoute && routeTotal > 0
    ? { routes: { browser: routeCounts.browser / routeTotal, otherApp: routeCounts.otherApp / routeTotal } } : {}) }
}

const text = (field: unknown) => (typeof field === 'string' && field.trim() ? field.trim() : null)
// 핵심 개념은 최대 5개. 형식이 맞지 않는 항목은 버린다(이름·설명이 없는 개념은 노트에 쓸 수 없다).
const parseConcepts = (value: unknown): KeyConcept[] => (Array.isArray(value) ? value : []).flatMap((item): KeyConcept[] => isRecord(item) && text(item.name) && text(item.briefExplanation)
  ? [{ name: text(item.name) as string, briefExplanation: text(item.briefExplanation) as string, sessionEvidence: text(item.sessionEvidence) }] : []).slice(0, 5)

export const isNoteCursor = (value: unknown): value is string | null => value === null || (typeof value === 'string' && value.length >= 1 && value.length <= 512)

/** 노트 목록. 항목 하나라도 형식이 다르면 그 항목만 버린다(목록 전체를 잃지 않게). */
export function parseLearningNoteList(value: unknown): LearningNoteList | null {
  if (!isRecord(value) || !Array.isArray(value.items) || !isNoteCursor(value.nextCursor ?? null)) return null
  const items = value.items.flatMap((item): LearningNote[] => isRecord(item) && isValidSessionId(item.sessionId) && typeof item.goalSnapshot === 'string' && isValidDate(item.studyDate) && isCount(item.accumulatedActiveMs)
    ? [{
      sessionId: item.sessionId, goalText: item.goalSnapshot, studyDate: item.studyDate, accumulatedActiveMs: item.accumulatedActiveMs,
      keyConcepts: parseConcepts(item.keyConcepts),
      ...(isCount(item.goalCount) && item.goalCount >= 1 && item.goalCount <= 3 ? { goalCount: item.goalCount } : {}),
    }] : [])
  return { items, nextCursor: (value.nextCursor as string | null | undefined) ?? null }
}

export function parseLearningSummary(value: unknown): LearningSummary | null {
  if (!isRecord(value) || !LEARNING_STATUSES.includes(value.learningSummaryStatus as LearningSummaryStatus)) return null
  return { status: value.learningSummaryStatus as LearningSummaryStatus, overview: text(value.overview), keyConcepts: parseConcepts(value.keyConcepts), nextStartPrompt: text(value.nextStartPrompt) }
}
