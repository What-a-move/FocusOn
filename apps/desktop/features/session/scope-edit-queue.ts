import type { GoalProfile } from '../../electron/shared/goal-contract.cjs'

export type ScopeListKey = 'coreTopics' | 'supportingTopics' | 'expectedActivities'
export const MAX_SCOPE_ITEMS = 5
type SendResult = { success: true; data: { goalProfile?: GoalProfile } } | { success: false; error: { code: string } }
/** 서버 값이 아니라 "이 변경을 적용하라"를 담는다. 앞선 변경이 실패해도 나머지는 확정본 위에서 다시 계산된다. null이면 적용할 게 없다. */
type Op = (profile: GoalProfile) => GoalProfile | null
// view: 화면에 보일 값(낙관적). saved: 서버가 받은 확정 값. 저장소에는 saved만 쓴다.
type Listener = { view: (profile: GoalProfile) => void; saved?: (profile: GoalProfile) => void; fail: (error: { code: string }) => void }

export const sameItem = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase()

export const addOp = (key: ScopeListKey, text: string): Op => (profile) =>
  profile[key].length >= MAX_SCOPE_ITEMS || profile[key].some((item) => sameItem(item, text)) ? null : { ...profile, [key]: [...profile[key], text] }
export const removeOp = (key: ScopeListKey, text: string): Op => (profile) =>
  profile[key].includes(text) ? { ...profile, [key]: profile[key].filter((item) => item !== text) } : null

/** 한 할 일의 범위 저장 줄. 화면에는 바로 반영하고, 서버에는 하나씩 순서대로 보낸다. 실패한 변경만 화면에서 되돌린다. */
export class ScopeEditQueue {
  private pending: Op[] = []
  private running = false
  private waiters: (() => void)[] = []
  /** 화면을 떠나면 true. 아직 안 보낸 변경은 버리고, 이미 나간 한 건만 끝까지 기다린다. */
  dead = false
  listener: Listener | null = null
  private confirmed: GoalProfile
  private send: (profile: GoalProfile) => Promise<SendResult>
  constructor(confirmed: GoalProfile, send: (profile: GoalProfile) => Promise<SendResult>) { this.confirmed = confirmed; this.send = send }

  /** 보내는 중이거나 기다리는 변경이 모두 끝나면 풀린다. */
  flush(): Promise<void> { return this.idle ? Promise.resolve() : new Promise((resolve) => { this.waiters.push(resolve) }) }
  get idle() { return !this.running && this.pending.length === 0 }
  view(): GoalProfile { return this.pending.reduce((profile, op) => op(profile) ?? profile, this.confirmed) }

  enqueue(op: Op): boolean {
    if (!op(this.view())) return false
    this.pending.push(op)
    this.listener?.view(this.view())
    void this.drain()
    return true
  }

  private async drain() {
    if (this.running) return
    this.running = true
    while (this.pending.length) {
      if (this.dead) { this.pending = []; break }
      const payload = this.pending[0](this.confirmed)
      if (!payload) { this.pending.shift(); continue }
      let result: SendResult
      try { result = await this.send(payload) } catch { result = { success: false, error: { code: 'LOCAL_APP_ERROR' } } }
      this.pending.shift()
      if (result.success) { this.confirmed = result.data.goalProfile ?? payload; this.listener?.saved?.(this.confirmed) }
      else this.listener?.fail(result.error)
      this.listener?.view(this.view())
    }
    this.running = false
    this.waiters.splice(0).forEach((resolve) => resolve())
  }
}

type Failure = { code: string }
/** SessionSetup 하나가 가진 범위 저장 소유자. 창을 닫아도 저장은 이어지고, 시작·재생성은 여기서 끝나길 기다린다. 화면을 떠나면 dispose한다. */
export class ScopeEdits {
  private queues = new Map<string, ScopeEditQueue>()
  private tasks = new Set<Promise<unknown>>()
  private dead = false
  /** 마지막으로 저장 못 한 변경. 창을 닫은 사이에 실패해도 다시 열 때 알리고 시작을 막는다. */
  failure: Failure | null = null
  clearFailure() { this.failure = null }
  /** 열려 있는 창이 오류를 바로 띄우려고 붙인다. */
  watchWith(handler: ((error: Failure) => void) | null) { this.watch = handler }
  private watch: ((error: Failure) => void) | null = null
  on: { view: (goalId: string, profile: GoalProfile) => void; saved: (goalId: string, profile: GoalProfile) => void }
  constructor(on: ScopeEdits['on']) { this.on = on }

  revive() { this.dead = false; this.queues.forEach((queue) => { queue.dead = false }) }
  dispose() { this.dead = true; this.watch = null; this.queues.forEach((queue) => { queue.dead = true }) }
  /** 화면을 떠났는지. 기다린 뒤 이어 가는 쪽이 확인한다. */
  get disposed() { return this.dead }
  get regenerating() { return this.tasks.size > 0 }
  get busy() { return this.tasks.size > 0 || [...this.queues.values()].some((queue) => !queue.idle) }

  queueFor(goalId: string, profile: GoalProfile, send: (profile: GoalProfile) => Promise<SendResult>) {
    const found = this.queues.get(goalId)
    if (found && !found.idle) return found
    const queue = new ScopeEditQueue(profile, send)
    queue.listener = {
      view: (next) => { if (!this.dead) this.on.view(goalId, next) },
      saved: (next) => { if (!this.dead) this.on.saved(goalId, next) },
      fail: (error) => { this.failure = error; if (!this.dead) this.watch?.(error) },
    }
    this.queues.set(goalId, queue)
    return queue
  }
  /** 재생성처럼 큐 밖에서 서버를 바꾸는 일. 끝나기 전에는 시작하지 않는다. */
  track<T>(task: Promise<T>): Promise<T> {
    this.tasks.add(task)
    void task.finally(() => this.tasks.delete(task)).catch(() => {})
    return task
  }
  commit(goalId: string, profile: GoalProfile) { if (this.dead) return; this.on.view(goalId, profile); this.on.saved(goalId, profile) }
  async settled() {
    while (this.busy) await Promise.all([...this.tasks, ...[...this.queues.values()].map((queue) => queue.flush())].map((task) => task.catch(() => {})))
  }
}
