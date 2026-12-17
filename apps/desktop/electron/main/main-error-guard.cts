import { log as defaultLog, type Logger } from './logger.cjs'

export const MAIN_ERROR_CODES = { exception: 'MAIN_UNCAUGHT_EXCEPTION', rejection: 'MAIN_UNHANDLED_REJECTION' } as const
// 같은 오류가 반복돼도 로그·통계가 불어나지 않게 코드별로 이 창 안에서 몇 번만 남긴다.
export const MAIN_ERROR_WINDOW_MS = 60_000
export const MAIN_ERROR_MAX_PER_WINDOW = 5

type ProcessLike = { on(event: 'uncaughtException' | 'unhandledRejection', listener: () => void): unknown }

/**
 * Main의 잡히지 않은 예외·거부를 코드만 남기고 앱은 그대로 둔다.
 * [주의] 오류 객체는 읽지 않는다. 메시지·스택에 경로나 제목, 토큰이 섞일 수 있다.
 * 리스너가 있으면 Electron이 기본 오류 창을 띄우지 않는다. 종료·재시작은 하지 않아 창 복구 정책(main-window-recovery)과 겹치지 않는다.
 */
export function installMainErrorGuard(proc: ProcessLike = process, options: { log?: Logger; now?: () => number } = {}): void {
  const log = options.log ?? defaultLog
  const now = options.now ?? (() => Date.now())
  const seen = new Map<string, number[]>()
  const report = (code: string) => () => {
    try {
      const at = now()
      const recent = (seen.get(code) ?? []).filter((time) => at - time < MAIN_ERROR_WINDOW_MS)
      if (recent.length >= MAIN_ERROR_MAX_PER_WINDOW) { seen.set(code, recent); return }
      seen.set(code, [...recent, at])
      // 상태 전이의 도착 상태가 코드다. index.cts의 로거 연결이 ERROR의 이 값을 main_error{code}로 센다.
      log('ERROR', 'state.transition', { component: 'main', from: 'ALIVE', to: code, code })
    } catch {
      // 오류 처리기 안의 실패가 다시 오류를 만들지 않게 한다.
    }
  }
  proc.on('uncaughtException', report(MAIN_ERROR_CODES.exception))
  proc.on('unhandledRejection', report(MAIN_ERROR_CODES.rejection))
}
