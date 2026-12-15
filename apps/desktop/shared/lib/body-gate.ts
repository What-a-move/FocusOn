/**
 * 화면 이동 뒤 본문을 한 번에 보이게 하는 문. 준비(hold가 모두 풀림)와 최소 표시 시간 둘 다 채워졌을 때만 열고, 열면 그대로 둔다.
 * 응답이 늦으면 준비되는 바로 그 프레임에 열린다(타이머를 한 번 더 걸지 않는다). 오류는 준비를 기다리지 않고 바로 연다.
 */
// 사용자 결정(docs/DECISION_RECORD.md 결정 057): 클릭부터 200ms. 데이터가 더 늦으면 준비될 때까지 기다리고 200ms를 더하지 않는다.
export const BODY_MIN_MS = 200

export type BodyGateStats = { readyMs: number | null; openMs: number; failed: boolean }
export type BodyGate = {
  /** 아직 준비되지 않은 일 하나를 알린다. 돌려받은 함수를 부르면 풀린다. */
  hold(): () => void
  /** 첫 화면이 그려진 뒤 부른다. 시작 시각은 이때다. */
  start(): void
  /** 오류 화면처럼 기다릴 이유가 없을 때 바로 연다. */
  fail(): void
  dispose(): void
}
type Timers = { now(): number; delay(run: () => void, ms: number): unknown; cancel(id: unknown): void; frame(run: () => void): () => void }

const browserTimers: Timers = {
  now: () => performance.now(),
  delay: (run, ms) => setTimeout(run, ms),
  cancel: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  // 같은 커밋의 다른 일이 hold를 거는 것을 기다리는 한 프레임이다. 추가 대기 시간이 아니다.
  frame: (run) => {
    if (typeof requestAnimationFrame !== 'function') { const id = setTimeout(run, 0); return () => clearTimeout(id) }
    const id = requestAnimationFrame(run)
    return () => cancelAnimationFrame(id)
  },
}

export function createBodyGate(onOpen: (stats: BodyGateStats) => void, minMs = BODY_MIN_MS, timers: Timers = browserTimers): BodyGate {
  let held = 0
  let opened = false
  // 개발 모드(Strict Mode)는 정리 뒤 같은 문을 다시 시작하므로 dispose는 영구 종료가 아니라 start가 풀 수 있는 정지다.
  let disposed = false
  let startedAt: number | null = null
  let readyAt: number | null = null
  let timer: unknown
  let cancelFrame: (() => void) | undefined

  const clearAll = () => { if (timer !== undefined) timers.cancel(timer); timer = undefined; cancelFrame?.(); cancelFrame = undefined }
  const open = (failed: boolean) => {
    if (opened || disposed) return
    opened = true
    clearAll()
    const at = timers.now()
    onOpen({ readyMs: readyAt === null || startedAt === null ? null : Math.round(readyAt - startedAt), openMs: startedAt === null ? 0 : Math.round(at - startedAt), failed })
  }
  const settle = () => {
    cancelFrame?.()
    cancelFrame = timers.frame(() => {
      cancelFrame = undefined
      if (opened || disposed || held > 0 || startedAt === null) return
      readyAt ??= timers.now()
      const wait = startedAt + minMs - timers.now()
      if (wait <= 0) open(false)
      else timer = timers.delay(() => { timer = undefined; if (held === 0 && !disposed) open(false) }, wait)
    })
  }

  return {
    hold() {
      held += 1
      readyAt = null
      clearAll()
      let released = false
      return () => {
        if (released) return
        released = true
        held -= 1
        if (held === 0 && !opened) settle()
      }
    },
    start() { disposed = false; startedAt = timers.now(); readyAt = null; if (held === 0) settle() },
    fail() { open(true) },
    dispose() { disposed = true; clearAll() },
  }
}
