import { useCallback, useEffect, useRef, useState } from 'react'
import type { CreatedGoal } from '../../electron/shared/goal-contract.cjs'
import { homeMemory, rememberedOpenGoals } from '../lib/home-memory'
import { goalApi } from './goal-api'

/** 열린 할 일을 받고, 첫 쪽은 다음 진입 때 바로 그리도록 기억한다. */
export async function fetchOpenGoals(cursor?: string) {
  const userId = homeMemory.auth()?.user?.userId
  const result = await goalApi.listOpen(cursor)
  if (result.success && !cursor && userId) homeMemory.patch(userId, { openGoals: result.data })
  return result
}

/** remembered면 기억한 목록을 먼저 돌려주고 뒤에서 다시 받는다(그동안 loading은 true다). */
export function useOpenGoals(enabled = true, remembered = false) {
  const [seed] = useState(() => remembered ? rememberedOpenGoals() : null)
  const [goals, setGoals] = useState<CreatedGoal[]>(seed?.items ?? [])
  const [nextCursor, setNextCursor] = useState<string | null>(seed?.nextCursor ?? null)
  const [loading, setLoading] = useState(enabled)
  const [failed, setFailed] = useState(false)
  const epoch = useRef(0)

  const load = useCallback(async (cursor?: string) => {
    const request = ++epoch.current
    setLoading(true)
    setFailed(false)
    const result = await fetchOpenGoals(cursor)
    if (epoch.current !== request) return
    setLoading(false)
    if (!result.success) { setFailed(true); return }
    const { items, nextCursor: next } = result.data
    setGoals((previous) => cursor ? [...new Map([...previous, ...items].map((goal) => [goal.goalId, goal])).values()] : items)
    setNextCursor(next)
  }, [])

  useEffect(() => {
    if (!enabled) return
    let active = true
    queueMicrotask(() => { if (active) void load() })
    return () => { active = false; epoch.current += 1 }
  }, [enabled, load])

  return { goals, nextCursor, loading, failed, load }
}
