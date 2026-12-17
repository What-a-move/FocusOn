export const UPDATE_CHECK_INITIAL_DELAY_MS = 5_000
export const UPDATE_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000

/** 패키지 앱에서만 시작 5초 뒤와 이후 4시간마다 업데이트를 확인한다. 돌려주는 함수가 두 타이머를 모두 해제한다. */
export function scheduleUpdateChecks(enabled: boolean, check: () => void): () => void {
  if (!enabled) return () => {}
  const initial = setTimeout(check, UPDATE_CHECK_INITIAL_DELAY_MS)
  const periodic = setInterval(check, UPDATE_CHECK_INTERVAL_MS)
  return () => { clearTimeout(initial); clearInterval(periodic) }
}
