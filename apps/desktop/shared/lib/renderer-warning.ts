import type { RendererWarningCode } from '../../electron/shared/renderer-warning.cjs'

export function reportRendererWarning(code: RendererWarningCode): void {
  if (typeof window === 'undefined') return
  try {
    window.focusOn?.reportWarning?.(code)
  } catch {
    // 로그 전송 실패가 원래의 오류 복구를 막지 않는다.
  }
}
