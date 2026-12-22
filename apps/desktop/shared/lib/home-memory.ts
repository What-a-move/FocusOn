import type { AuthSessionSnapshot } from '../../electron/shared/auth-contract.cjs'
import type { OpenGoalList } from '../../electron/shared/goal-contract.cjs'
import type { CalendarMonth, DailySession, FocusProgress } from '../../electron/shared/report-contract.cjs'

export type HomeData = {
  months: Map<string, { data: CalendarMonth; loadedAt: Date }>
  current: CalendarMonth
  recent: DailySession[]
  progress: FocusProgress
  openGoals: OpenGoalList
}

const isHome = (snapshot: AuthSessionSnapshot) =>
  snapshot.status === 'SIGNED_IN' && !!snapshot.user && snapshot.onboardingStatus === 'COMPLETED'

/**
 * 홈으로 돌아올 때 먼저 그릴 마지막 확인 값(같은 Renderer 메모리에서만 산다. 디스크·localStorage에는 쓰지 않는다).
 * [주의] 홈 상태(SIGNED_IN·온보딩 완료)가 아닌 세션 상태, 다른 계정, 오래된 revision은 값을 지우거나 무시한다.
 * 다른 계정의 값은 읽을 수도 없다(read는 userId가 같을 때만 돌려준다).
 */
export function createHomeMemory<D extends object>() {
  let auth: AuthSessionSnapshot | null = null
  let data: Partial<D> | null = null
  let revision = -1
  const clear = () => { auth = null; data = null }
  return {
    /** 세션 이벤트·조회 결과를 볼 때마다 부른다. */
    observe(next: AuthSessionSnapshot) {
      if (next.revision < revision) return
      revision = next.revision
      if (!isHome(next)) return clear()
      if (auth?.user?.userId !== next.user?.userId) data = null
      auth = next
    },
    clear,
    /** 마지막으로 확인한 로그인 상태. 홈 상태가 아니면 항상 null이다. */
    auth: () => auth,
    read: (userId: string): Partial<D> | null => auth?.user?.userId === userId ? data : null,
    patch(userId: string, part: Partial<D>) {
      if (auth?.user?.userId === userId) data = { ...data, ...part }
    },
  }
}

export const homeMemory = createHomeMemory<HomeData>()

/** 할 일 고르기에 들어갈 때 빈 화면 대신 먼저 그릴 목록(첫 쪽만). */
export function rememberedOpenGoals(memory = homeMemory): OpenGoalList | null {
  const userId = memory.auth()?.user?.userId
  return userId ? memory.read(userId)?.openGoals ?? null : null
}

/** 지우거나 끝낸 할 일이 다음에 들어갈 때 잠깐 다시 보이지 않게 한다. */
export function forgetOpenGoal(goalId: string, memory = homeMemory): void {
  const userId = memory.auth()?.user?.userId
  const list = rememberedOpenGoals(memory)
  if (userId && list) memory.patch(userId, { openGoals: { ...list, items: list.items.filter((goal) => goal.goalId !== goalId) } })
}
