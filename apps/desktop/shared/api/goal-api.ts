import type { SessionGoal } from '../../electron/shared/session-contract.cjs'
import type { ClarifyInput, ClarifyResult, CreateGoalInput, CreatedGoal, GoalProfile, OpenGoalList } from '../../electron/shared/goal-contract.cjs'
import { forgetOpenGoal } from '../lib/home-memory'

export type ApiError = { code: string; retryable: boolean }
export type ApiResult<T> = { success: true; data: T } | { success: false; error: ApiError }
export type { ClarifyResult, CreatedGoal }
// [주의] Renderer는 electron/shared/*.cts에서 타입만 가져온다. 값은 Next 빌드가 .cjs를 찾지 못한다.
// 아래 값·길이 규칙은 electron/shared/goal-contract.cts와 같다. 바꾸면 둘 다 바꾼다.
export const MAX_QUESTIONS = 2
// 결정 055: 한국어·한영 혼합(영문자 없는 숫자·기호만도 포함)은 2~40자, 한글 없이 영문자가 있는 영어 전용 문구는 2~100자.
const HAS_HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F\uA960-\uA97F\uD7B0-\uD7FF\uFFA0-\uFFDC]/u
const HAS_LATIN = /[A-Za-z]/
export const MAX_GOAL_LENGTH_KOREAN = 40
export const MAX_GOAL_LENGTH_ENGLISH = 100
/** 어떤 문구든 넘을 수 없는 상한(영어 전용 기준). 입력창 maxLength·자유 답변에 쓴다. */
export const MAX_GOAL_LENGTH = MAX_GOAL_LENGTH_ENGLISH
export const isEnglishGoalText = (text: string): boolean => !HAS_HANGUL.test(text) && HAS_LATIN.test(text)
export const goalMaxLength = (text: string): number => (isEnglishGoalText(text) ? MAX_GOAL_LENGTH_ENGLISH : MAX_GOAL_LENGTH_KOREAN)

const UNAVAILABLE = { success: false, error: { code: 'LOCAL_APP_ERROR', retryable: true } } as const

// [유지보수] 목표 요청도 Main IPC(window.focusOn.goals)로만 보낸다. 브라우저에서 화면만 열면 연결이 없어 실패로 보인다.
async function viaGoals<T>(call: (api: NonNullable<Window['focusOn']>['goals']) => Promise<ApiResult<T>>): Promise<ApiResult<T>> {
  const api = typeof window === 'undefined' ? undefined : window.focusOn?.goals
  if (!api) return UNAVAILABLE
  try {
    return await call(api)
  } catch {
    return UNAVAILABLE
  }
}

export const goalApi = {
  clarify: (input: ClarifyInput) => viaGoals<ClarifyResult>((api) => api.clarify(input)),
  create: (input: CreateGoalInput) => viaGoals<CreatedGoal>((api) => api.create(input)),
  listOpen: (cursor?: string) => viaGoals<OpenGoalList>((api) => api.listOpen(cursor)),
  listDone: (cursor?: string) => viaGoals<OpenGoalList>((api) => api.listDone(cursor)),
  reopen: (goalId: string) => viaGoals<Record<string, never>>((api) => api.reopen(goalId)),
  remove: (goalId: string) => { forgetOpenGoal(goalId); return viaGoals<Record<string, never>>((api) => api.remove(goalId)) },
  complete: (goalId: string) => { forgetOpenGoal(goalId); return viaGoals<Record<string, never>>((api) => api.complete(goalId)) },
  updateProfile: (goalId: string, goalProfile: GoalProfile) => viaGoals<CreatedGoal>((api) => api.updateProfile({ goalId, goalProfile })),
  regenerateProfile: (goalId: string) => viaGoals<CreatedGoal>((api) => api.regenerateProfile(goalId)),
}

// 끝난 세션의 할 일을 「다 했어요」 화면으로 넘긴다. { sessionId, goals: {goalId, goalText}[] }
export const ENDED_GOALS_KEY = 'focuson.endedGoals'

/** 저장한 목표를 세션 설정 화면으로 넘긴다. 목표 문구와 id만 두며 민감 정보가 아니다. */
export const CONFIRMED_GOAL_KEY = 'focuson.confirmedGoal'

export const goalLength = (text: string) => [...text.trim()].length

export const isValidStoredGoalText = (value: unknown): value is string => {
  if (typeof value !== 'string') return false
  const length = goalLength(value)
  return length >= 2 && length <= MAX_GOAL_LENGTH
}

/** 할 일 문구가 저장할 수 있는 길이인지 본다 (결정 055). Main의 isValidGoalText와 같다. */
export const isValidGoalText = (value: unknown): value is string => {
  if (typeof value !== 'string') return false
  const length = goalLength(value)
  return length >= 2 && length <= goalMaxLength(value.trim())
}

// 길이 안내 문구(시스템 안내라 해요체).
export const GOAL_LENGTH_HINT = '한국어 2~40자 · 영어 2~100자'
export const goalLengthOverText = (text: string) => isEnglishGoalText(text.trim())
  ? `영어 할 일은 ${MAX_GOAL_LENGTH_ENGLISH}자까지 적을 수 있어요.`
  : `한국어·한영 혼합 할 일은 ${MAX_GOAL_LENGTH_KOREAN}자까지 적을 수 있어요.`
export const goalLengthFullText = (text: string) => isEnglishGoalText(text.trim())
  ? `영어 할 일은 ${MAX_GOAL_LENGTH_ENGLISH}자까지 입력할 수 있어요.`
  : `한국어·한영 혼합은 ${MAX_GOAL_LENGTH_KOREAN}자까지 입력할 수 있어요.`
export const goalLengthRangeText = (text: string) => isEnglishGoalText(text.trim())
  ? `영어 할 일은 2~${MAX_GOAL_LENGTH_ENGLISH}자로 적어 주세요.`
  : `한국어·한영 혼합 할 일은 2~${MAX_GOAL_LENGTH_KOREAN}자로 적어 주세요.`

/** 세션에 담을 수 있는 할 일 수 (POST /sessions goalIds 최대 3). */
export const MAX_TODO_PICK = 3
// 새 할 일을 저장하고 할 일 고르기로 돌아갈 때 한 번 보여 줄 안내.
export const TODO_SAVED_KEY = 'focuson.todoSaved'
/** 방금 만든 할 일 ID 목록(JSON). 할 일 고르기가 새 칩만 부드럽게 들여온다. */
export const TODO_NEW_KEY = 'focuson.todoNew'

/** 목록을 끝까지 받았을 때만 닫히거나 사라진 할 일을 제외한다. */
export function reconcilePicked(picked: SessionGoal[], openGoals: SessionGoal[], listComplete: boolean): SessionGoal[] {
  return listComplete ? picked.filter(({ goalId }) => openGoals.some((goal) => goal.goalId === goalId)) : picked
}

export function writePicked(goals: SessionGoal[]): void {
  try { sessionStorage.setItem(CONFIRMED_GOAL_KEY, JSON.stringify(goals)) } catch { /* 이 화면의 선택은 계속 사용할 수 있다. */ }
}

/** 지난번 고른 할 일·방금 만든 할 일을 처음 선택으로 쓴다. */
export function readPicked(): SessionGoal[] {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(CONFIRMED_GOAL_KEY) ?? 'null')
    const list = Array.isArray(saved) ? saved : [saved]
    const valid = list.filter((goal): goal is SessionGoal => !!goal && typeof goal.goalId === 'string'
      && typeof goal.goalText === 'string' && !!goal.goalText.trim())
    return [...new Map(valid.map((goal) => [goal.goalId, goal])).values()].slice(0, MAX_TODO_PICK)
  } catch {
    return []
  }
}

// 할 일 고르기에서 받은 범위를 집중 준비로 넘긴다(집중 준비에서 범위를 보고 고친다). { [goalId]: GoalProfile }
const PICKED_PROFILES_KEY = 'focuson.pickedProfiles'
export function writePickedProfiles(profiles: Record<string, GoalProfile>): void {
  try { sessionStorage.setItem(PICKED_PROFILES_KEY, JSON.stringify(profiles)) } catch { /* 범위 없이 할 일 이름만 보인다. */ }
}
export function readPickedProfiles(): Record<string, GoalProfile> {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(PICKED_PROFILES_KEY) ?? 'null')
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {}
    const lists = (value: unknown): value is GoalProfile => !!value && typeof value === 'object'
      && (['coreTopics', 'supportingTopics', 'expectedActivities'] as const).every((key) => Array.isArray((value as GoalProfile)[key]))
    return Object.fromEntries(Object.entries(saved).filter(([, value]) => lists(value)))
  } catch {
    return {}
  }
}
