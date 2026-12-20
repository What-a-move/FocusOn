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

type Track = (event: TelemetryEventName, props?: TelemetryProps) => void
type OnceStorage = Pick<Storage, 'getItem' | 'setItem'>

/**
 * 앱 흐름에서 쓰는 사용 통계 이벤트. 속성은 ms·abandoned·ERROR 코드뿐이고 어떤 호출도 던지지 않는다.
 * 한 번만 보내는 이벤트는 이 기기 localStorage에 표시를 남겨 중복을 막는다(저장소를 못 쓰면 보내지 않는다).
 */
export function createTelemetryEvents(track: Track, storage: () => OnceStorage | undefined, now: () => number) {
  let focusStartAt: number | null = null
  const sentErrors = new Set<string>()
  const send: Track = (event, props) => { try { track(event, props) } catch { /* 통계 때문에 화면이 멈추면 안 된다 */ } }
  const once = (event: TelemetryEventName) => {
    try {
      const store = storage()
      const key = `focuson.telemetry.once.${event}`
      if (!store || store.getItem(key)) return
      store.setItem(key, '1')
    } catch { return }
    send(event)
  }
  return {
    loginDone: () => once('login_done'),
    permissionsDone: () => once('permissions_done'),
    extensionConnected: () => once('extension_connected'),
    /** 집중 `시작` 클릭 순간. 시작이 실패하면 focusStartCancel로 지운다. */
    focusStartBegin: () => { focusStartAt = now() },
    focusStartCancel: () => { focusStartAt = null },
    /** 집중 화면이 시작한 세션 상태를 받아 보여 주는 순간. 클릭 뒤 처음 한 번만 ms를 보내고 focus_first_start를 시도한다. */
    focusShown: () => {
      if (focusStartAt === null) return
      const ms = Math.round(now() - focusStartAt)
      focusStartAt = null
      send('focus_start_latency', { ms })
      once('focus_first_start')
    },
    /** 목표 확인 요청을 보내기 직전에 부르고, 응답을 받으면 돌려준 함수를 부른다. abandoned는 응답이 오기 전에 입력이 바뀌어 결과를 버렸는지. */
    goalConfirmStart: () => {
      const startedAt = now()
      return (abandoned: boolean) => send('goal_confirm_latency', { ms: Math.round(now() - startedAt), abandoned })
    },
    /** 새 오류 코드를 만들지 않고 기존 코드만 받는다. 같은 코드는 화면을 연 동안 한 번만 보낸다. */
    rendererError: (code: string) => {
      if (sentErrors.has(code)) return
      sentErrors.add(code)
      send('renderer_error', { code })
    },
  }
}

export const telemetryEvents = createTelemetryEvents(
  (event, props) => telemetryApi.track(event, props),
  () => (typeof window === 'undefined' ? undefined : window.localStorage),
  () => performance.now(),
)

const ONCE_PREFIX = 'focuson.telemetry.once.'

/** 로그아웃하면 이 기기의 '한 번만 보냄' 표시를 지워, 다음 계정이 같은 이벤트를 다시 보낼 수 있게 한다. */
export function clearTelemetryOnceMarkers(storage: Pick<Storage, 'length' | 'key' | 'removeItem'> | undefined): void {
  try {
    if (!storage) return
    const keys: string[] = []
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index)
      if (key?.startsWith(ONCE_PREFIX)) keys.push(key)
    }
    keys.forEach((key) => storage.removeItem(key))
  } catch { /* 저장소를 못 써도 화면은 그대로 둔다 */ }
}

if (typeof window !== 'undefined') {
  try {
    window.focusOn?.auth?.onSessionChanged?.((snapshot) => {
      if (snapshot.status === 'SIGNED_OUT') clearTelemetryOnceMarkers(window.localStorage)
    })
  } catch { /* 통계 정리 때문에 화면이 멈추면 안 된다 */ }
}
