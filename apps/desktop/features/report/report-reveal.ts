export const REVEAL_MIN_MS = 700 // 포키 말이 읽히기 전에 바뀌지 않게 하는 시간
export const REVEAL_MAX_MS = 2500 // 흐름 띠가 이보다 늦으면 요약부터 보여 준다

export type RevealPhase = 'hold' | 'open' | 'late'

/** 집중이 끝난 뒤 포키 화면에서 리포트로 넘어가도 되는지. 요약과 흐름을 함께 보여 주되, 흐름이 늦으면 요약만으로 넘어간다. */
export function canReveal(summaryReady: boolean, pausesSettled: boolean, phase: RevealPhase): boolean {
  return summaryReady && (phase === 'late' || (phase === 'open' && pausesSettled))
}
