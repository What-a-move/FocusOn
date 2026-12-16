import type { TelemetryEventName, TelemetryProps, TelemetryState } from '../../electron/shared/telemetry-contract.cjs'

export type { TelemetryEventName, TelemetryState }

type ApiResult<T> = { success: true; data: T } | { success: false; error: { code: string; retryable: boolean } }
const UNAVAILABLE = { success: false, error: { code: 'LOCAL_APP_ERROR', retryable: true } } as const

const api = () => (typeof window === 'undefined' ? undefined : window.focusOn?.telemetry)

/** 사용 통계 이벤트. 보낼 수 있는 이벤트·속성은 Main의 허용 목록이 정한다. 실패해도 화면은 그대로 둔다. */
export const telemetryApi = {
  track(event: TelemetryEventName, props?: TelemetryProps): void {
    try { api()?.track(event, props) } catch { /* 통계 때문에 화면이 멈추면 안 된다 */ }
  },
  async getState(): Promise<ApiResult<TelemetryState>> {
    try { return (await api()?.getState()) ?? UNAVAILABLE } catch { return UNAVAILABLE }
  },
  async setEnabled(enabled: boolean): Promise<ApiResult<TelemetryState>> {
    try { return (await api()?.setEnabled(enabled)) ?? UNAVAILABLE } catch { return UNAVAILABLE }
  },
}
