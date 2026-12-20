import type { IpcResult } from './auth-contract.cjs'

// IPC_CONTRACT.md 목표 Channel. 목표 설정 화면(D06·D07)이 쓴다.
export const GOAL_CHANNELS = {
  clarify: 'goal:clarify',
  create: 'goal:create',
  listOpen: 'goal:listOpen',
  listDone: 'goal:listDone',
  reopen: 'goal:reopen',
  remove: 'goal:remove',
  complete: 'goal:complete',
  updateProfile: 'goal:updateProfile',
  regenerateProfile: 'goal:regenerateProfile',
} as const

export type GoalDecision = 'CLEAR' | 'AMBIGUOUS' | 'MULTI_GOAL' | 'UNKNOWN_TERM' | 'INVALID'
export type ConfirmationSource = 'AI_CONFIRMED' | 'MANUAL_CONFIRMED'
export type GoalProfile = {
  mainTopic: string
  purpose: string
  coreTopics: string[]
  supportingTopics: string[]
  expectedActivities: string[]
}
export type PreviousAnswer = { question: string; answer: string }

export type ClarifyInput = { goalText: string; conversationTurn: number; clarificationSessionId?: string; previousAnswers: PreviousAnswer[] }
export type ClarifyResult = {
  decision: GoalDecision
  normalizedGoalText: string | null
  question: string | null
  suggestions: string[]
  goalCandidates: string[]
  conversationTurn: number
  clarificationSessionId: string | null
  goalProfileDraft?: GoalProfile
}
export type CreateGoalInput = { goalText: string; confirmationSource: ConfirmationSource; clarificationSessionId?: string; goalProfile?: GoalProfile; idempotencyKey?: string }
// goalProfile: 목록 조회에만 온다(목표 확인 화면). 형식이 어긋나면 범위 없이 읽어 할 일 이름만으로 보여 준다.
export type CreatedGoal = { goalId: string; goalText: string; confirmationSource: ConfirmationSource; goalProfile?: GoalProfile }

export type OpenGoalList = { items: CreatedGoal[]; nextCursor: string | null }

export type GoalsApi = {
  clarify(input: ClarifyInput): Promise<IpcResult<ClarifyResult>>
  create(input: CreateGoalInput): Promise<IpcResult<CreatedGoal>>
  listOpen(cursor?: string): Promise<IpcResult<OpenGoalList>>
  /** 끝낸 할 일 목록(todoStatus=DONE). 형식은 열린 목록과 같다. */
  listDone(cursor?: string): Promise<IpcResult<OpenGoalList>>
  /** 끝낸 할 일을 다시 열린 할 일로 바꾼다. */
  reopen(goalId: string): Promise<IpcResult<Record<string, never>>>
  remove(goalId: string): Promise<IpcResult<Record<string, never>>>
  complete(goalId: string): Promise<IpcResult<Record<string, never>>>
  /** 범위를 통째로 바꾼다. 응답은 저장된 할 일(범위 포함)이다. */
  updateProfile(input: { goalId: string; goalProfile: GoalProfile }): Promise<IpcResult<CreatedGoal>>
  /** 저장된 문구로 범위를 새로 만든다. 실패하면 서버는 기존 범위를 그대로 둔다. */
  regenerateProfile(goalId: string): Promise<IpcResult<CreatedGoal>>
}

export const MAX_QUESTIONS = 2
// 결정 055: 한국어·한영 혼합(영문자 없는 숫자·기호만도 포함)은 2~40자, 한글 없이 영문자가 있는 영어 전용 문구는 2~100자.
// [주의] 같은 규칙을 Renderer용 shared/api/goal-api.ts에도 둔다(Renderer는 .cjs 값을 못 가져온다). 바꾸면 둘 다 바꾼다.
const HAS_HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F\uA960-\uA97F\uD7B0-\uD7FF\uFFA0-\uFFDC]/u
// 이전 질문·AI 질문 상한(BE·AI 확정 계약 question <= 500).
const MAX_QUESTION_LENGTH = 500
const HAS_LATIN = /[A-Za-z]/
export const MAX_GOAL_LENGTH_KOREAN = 40
export const MAX_GOAL_LENGTH_ENGLISH = 100
/** 어떤 문구든 넘을 수 없는 상한(영어 전용 기준). 자유 답변·기존 저장 문구 읽기에 쓴다. */
export const MAX_GOAL_LENGTH = MAX_GOAL_LENGTH_ENGLISH
export const isEnglishGoalText = (text: string): boolean => !HAS_HANGUL.test(text) && HAS_LATIN.test(text)
export const goalMaxLength = (text: string): number => (isEnglishGoalText(text) ? MAX_GOAL_LENGTH_ENGLISH : MAX_GOAL_LENGTH_KOREAN)
const DECISIONS: readonly GoalDecision[] = ['CLEAR', 'AMBIGUOUS', 'MULTI_GOAL', 'UNKNOWN_TERM', 'INVALID']
const CLARITY_TO_DECISION = new Map<string, GoalDecision>([
  ['CLEAR', 'CLEAR'], ['NEEDS_SUGGESTION', 'AMBIGUOUS'], ['NEEDS_QUESTION', 'AMBIGUOUS'],
  ['NEEDS_SELECTION', 'MULTI_GOAL'], ['UNRECOGNIZED_TERM', 'UNKNOWN_TERM'], ['INVALID', 'INVALID'],
])
const PURPOSES = ['CONCEPT_LEARNING', 'IMPLEMENTATION', 'PROBLEM_SOLVING', 'DEBUGGING', 'PRACTICE', 'PRESENTATION_OR_ASSIGNMENT', 'OTHER']
const SOURCES: readonly ConfirmationSource[] = ['AI_CONFIRMED', 'MANUAL_CONFIRMED']

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown, min: number, max: number): value is string => {
  if (typeof value !== 'string') return false
  const length = [...value.trim()].length
  return length >= min && length <= max
}
const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string' && item.trim().length > 0)
const isId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/u.test(value)

/** 목록에서 읽고 기존 목표 ID와 함께 쓰는 문구는 이전 100자 저장 규칙을 유지한다. */
export const isValidStoredGoalText = (value: unknown): value is string => isText(value, 2, MAX_GOAL_LENGTH)

/** 목표는 앞뒤 공백을 뺀 2~40자(한국어·한영 혼합) 또는 2~100자(영어 전용)다 (결정 055). */
export const isValidGoalText = (value: unknown): value is string => typeof value === 'string' && isText(value, 2, goalMaxLength(value.trim()))

export function isValidClarifyInput(value: unknown): value is ClarifyInput {
  if (!isRecord(value) || !isValidGoalText(value.goalText)) return false
  const keys = Object.keys(value)
  if (!keys.every((key) => ['goalText', 'conversationTurn', 'clarificationSessionId', 'previousAnswers'].includes(key))) return false
  if (!Number.isInteger(value.conversationTurn) || (value.conversationTurn as number) < 0 || (value.conversationTurn as number) > MAX_QUESTIONS) return false
  if (value.clarificationSessionId !== undefined && !isId(value.clarificationSessionId)) return false
  return Array.isArray(value.previousAnswers) && value.previousAnswers.length <= MAX_QUESTIONS
    && value.previousAnswers.every((item) => isRecord(item) && Object.keys(item).length === 2 && isText(item.question, 1, MAX_QUESTION_LENGTH) && isText(item.answer, 1, MAX_GOAL_LENGTH))
}

function isProfileList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 5 && value.every((item) => isText(item, 1, 100))
    && new Set(value.map((item) => item.trim().toLowerCase())).size === value.length
}

export function isGoalProfile(value: unknown): value is GoalProfile {
  return isRecord(value) && Object.keys(value).length === 5 && isText(value.mainTopic, 1, 100)
    && typeof value.purpose === 'string' && PURPOSES.includes(value.purpose) && isProfileList(value.coreTopics)
    && isProfileList(value.supportingTopics) && isProfileList(value.expectedActivities)
}

export const isGoalId = (value: unknown): value is string => isId(value)

export function isProfileUpdate(value: unknown): value is { goalId: string; goalProfile: GoalProfile } {
  return isRecord(value) && Object.keys(value).length === 2 && isId(value.goalId) && isGoalProfile(value.goalProfile)
}

export function isGoalListCursor(value: unknown): value is string | null {
  return value === null || isText(value, 1, 512)
}

export function isValidCreateGoalInput(value: unknown): value is CreateGoalInput {
  if (!isRecord(value) || !isValidGoalText(value.goalText) || !SOURCES.includes(value.confirmationSource as ConfirmationSource)) return false
  if (!Object.keys(value).every((key) => ['goalText', 'confirmationSource', 'clarificationSessionId', 'goalProfile', 'idempotencyKey'].includes(key))) return false
  return (value.clarificationSessionId === undefined || isId(value.clarificationSessionId))
    && (value.goalProfile === undefined || isGoalProfile(value.goalProfile))
    && (value.idempotencyKey === undefined || (typeof value.idempotencyKey === 'string'
      && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value.idempotencyKey)))
}

export function parseClarifyResult(value: unknown): ClarifyResult | null {
  if (!isRecord(value)) return null
  const decision = DECISIONS.includes(value.decision as GoalDecision) ? value.decision as GoalDecision
    : typeof value.clarityStatus === 'string' ? CLARITY_TO_DECISION.get(value.clarityStatus) : undefined
  if (!decision) return null
  const { normalizedGoalText, question, suggestions, goalCandidates, conversationTurn, clarificationSessionId, goalProfileDraft } = value
  if (!(normalizedGoalText === null || isText(normalizedGoalText, 1, 200)) || !(question === null || (typeof question === 'string' && [...question.trim()].length <= MAX_QUESTION_LENGTH))) return null
  if (!isStringList(suggestions) || !isStringList(goalCandidates) || !Number.isInteger(conversationTurn)) return null
  // clarificationSessionId는 2026-10-24 확정 필드다(결정 020). 첫 응답 전에는 없으므로 없으면 null로 읽는다.
  if (!(clarificationSessionId === undefined || clarificationSessionId === null || isId(clarificationSessionId))) return null
  // 화면에서 저장할 수 있는(한국어 2~40자·영어 2~100자) 선택지만 남긴 뒤 개수를 센다.
  const choices = suggestions.filter(isValidGoalText).slice(0, 3)
  const candidates = [...new Set(goalCandidates.filter(isValidGoalText).map((goal) => goal.trim()))].slice(0, 3)
  // [주의] 결정에 필요한 값이 없으면 화면에서 할 수 있는 일이 없으므로 계약 위반으로 본다.
  if (decision === 'MULTI_GOAL' && candidates.length < 2) return null
  if ((decision === 'UNKNOWN_TERM' || decision === 'MULTI_GOAL') && !question) return null
  // 범위가 넓은데 질문·추천이 비어 오면(배포 AI가 마지막 차례에 보낸 응답) 거부하지 않는다. 화면은 '질문을 모두 썼어요'로 직접 정하게 한다.
  return {
    decision,
    normalizedGoalText: normalizedGoalText as string | null,
    question: question as string | null,
    suggestions: choices,
    goalCandidates: candidates,
    conversationTurn: conversationTurn as number,
    clarificationSessionId: (clarificationSessionId as string | null | undefined) ?? null,
    ...(isGoalProfile(goalProfileDraft) ? { goalProfileDraft } : {}),
  }
}

export function parseCreatedGoal(value: unknown): CreatedGoal | null {
  // [호환] 저장된 할 일은 40자 규칙(결정 055) 전에 100자까지 받던 때(PR #577)의 한국어 문구가 서버 DB에 남아 있다.
  // listOpen·listDone이 그 할 일 때문에 목록 전체를 거부하지 않도록 읽을 때는 100자 상한만 본다.
  if (!isRecord(value) || !isId(value.goalId) || !isValidStoredGoalText(value.goalText) || !SOURCES.includes(value.confirmationSource as ConfirmationSource)) return null
  return { goalId: value.goalId, goalText: value.goalText, confirmationSource: value.confirmationSource as ConfirmationSource,
    ...(isGoalProfile(value.goalProfile) ? { goalProfile: value.goalProfile } : {}) }
}

export function parseOpenGoalList(value: unknown): OpenGoalList | null {
  if (!isRecord(value) || !Array.isArray(value.items) || !isGoalListCursor(value.nextCursor)) return null
  const items = value.items.map(parseCreatedGoal)
  if (items.some((item) => item === null)) return null
  return { items: items.filter((item) => item !== null), nextCursor: value.nextCursor }
}
