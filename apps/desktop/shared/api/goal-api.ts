import type { SessionGoal } from '../../electron/shared/session-contract.cjs'
import type { ClarifyInput, ClarifyResult, CreateGoalInput, CreatedGoal, GoalProfile, OpenGoalList } from '../../electron/shared/goal-contract.cjs'

export type ApiError = { code: string; retryable: boolean }
export type ApiResult<T> = { success: true; data: T } | { success: false; error: ApiError }
export type { ClarifyResult, CreatedGoal }
// [주의] Renderer는 electron/shared/*.cts에서 타입만 가져온다. 값은 Next 빌드가 .cjs를 찾지 못한다. Main의 MAX_QUESTIONS·MAX_GOAL_LENGTH와 같은 값이다.
export const MAX_QUESTIONS = 2
export const MAX_GOAL_LENGTH = 100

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
  remove: (goalId: string) => viaGoals<Record<string, never>>((api) => api.remove(goalId)),
  complete: (goalId: string) => viaGoals<Record<string, never>>((api) => api.complete(goalId)),
  updateProfile: (goalId: string, goalProfile: GoalProfile) => viaGoals<CreatedGoal>((api) => api.updateProfile({ goalId, goalProfile })),
  regenerateProfile: (goalId: string) => viaGoals<CreatedGoal>((api) => api.regenerateProfile(goalId)),
}

// 끝난 세션의 할 일을 「다 했어요」 화면으로 넘긴다. { sessionId, goals: {goalId, goalText}[] }
export const ENDED_GOALS_KEY = 'focuson.endedGoals'

/** 저장한 목표를 세션 설정 화면으로 넘긴다. 목표 문구와 id만 두며 민감 정보가 아니다. */
export const CONFIRMED_GOAL_KEY = 'focuson.confirmedGoal'

export const goalLength = (text: string) => [...text.trim()].length

/** 세션에 담을 수 있는 할 일 수 (POST /sessions goalIds 최대 3). */
export const MAX_TODO_PICK = 3
// 새 할 일을 저장하고 할 일 고르기로 돌아갈 때 한 번 보여 줄 안내.
export const TODO_SAVED_KEY = 'focuson.todoSaved'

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
