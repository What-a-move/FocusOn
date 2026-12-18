/** 스켈레톤을 보여 줄지 정하는 타이머. 로딩이 delayMs를 넘겨야 켜고, 켠 뒤에는 holdMs 동안 유지해 경계에서 한두 프레임 깜빡이지 않게 한다. */
export const SKELETON_DELAY_MS = 250 // 잠정값: 웜 응답 140~170ms 위, 콜드 430ms 아래
export const SKELETON_HOLD_MS = 150 // 켜진 경우에만 적용. 켜지기 전에 끝난 응답은 기다리지 않는다
export const REFRESH_NOTE_MS = 600 // 이미 보이는 내용을 새로 고칠 때 한 줄 상태를 띄우는 시간

export type SkeletonGate = { set(pending: boolean): void; dispose(): void }

export function createSkeletonGate(onChange: (show: boolean) => void, delayMs = SKELETON_DELAY_MS, holdMs = SKELETON_HOLD_MS, now = () => Date.now()): SkeletonGate {
  let timer: ReturnType<typeof setTimeout> | undefined
  let shownAt = 0
  let shown = false
  let pending = false
  const emit = (value: boolean) => { if (shown !== value) { shown = value; onChange(value) } }
  return {
    set(next) {
      if (next === pending) return
      pending = next
      clearTimeout(timer)
      if (next) {
        // 유지 시간 안에 다시 로딩이 시작되면 그대로 켜 둔다.
        if (!shown) timer = setTimeout(() => { shownAt = now(); emit(true) }, delayMs)
      } else if (shown) {
        const wait = shownAt + holdMs - now()
        if (wait <= 0) emit(false)
        else timer = setTimeout(() => emit(false), wait)
      }
    },
    dispose() { clearTimeout(timer) },
  }
}
