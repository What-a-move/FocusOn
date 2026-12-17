import type { IpcResult } from './auth-contract.cjs'

// PostHog로 보낼 수 있는 이벤트와 속성의 허용 목록(docs/features/posthog-PLAN.md).
// 여기에 없는 이벤트·속성은 Main이 버린다. 할 일 문장·제목·URL·토큰은 어떤 경우에도 속성이 될 수 없다.
export const TELEMETRY_CHANNELS = { track: 'telemetry:track', getState: 'telemetry:get', setEnabled: 'telemetry:set' } as const

type Kind = 'ms' | 'bool' | 'code' | 'reason'
export const TELEMETRY_EVENTS = {
  app_first_launch: {},
  login_done: {},
  permissions_done: {},
  extension_connected: {},
  focus_first_start: {},
  focus_start_latency: { ms: 'ms' },
  goal_confirm_latency: { ms: 'ms', abandoned: 'bool' },
  renderer_error: { code: 'code' },
  render_process_gone: { reason: 'reason' },
  main_error: { code: 'code' },
} as const satisfies Record<string, Record<string, Kind>>

export type TelemetryEventName = keyof typeof TELEMETRY_EVENTS
export type TelemetryProps = Record<string, number | boolean | string>
/** undecided: 동의 전(기기에만 쌓음) · on: 보냄 · off: 보내지 않고 쌓인 것도 지움(현재 off로 바꾸는 UI 없음) */
export type TelemetryState = { choice: 'undecided' | 'on' | 'off' }
export type TelemetryApi = {
  track(event: TelemetryEventName, props?: TelemetryProps): void
  getState(): Promise<IpcResult<TelemetryState>>
  setEnabled(enabled: boolean): Promise<IpcResult<TelemetryState>>
}

const VALID: Record<Kind, (value: unknown) => boolean> = {
  ms: (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 600_000,
  bool: (v) => typeof v === 'boolean',
  code: (v) => typeof v === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(v),
  reason: (v) => typeof v === 'string' && /^[a-z][a-z-]{0,31}$/.test(v),
}

export const isTelemetryEvent = (value: unknown): value is TelemetryEventName => typeof value === 'string' && Object.hasOwn(TELEMETRY_EVENTS, value)

/** 허용된 속성만 남긴다. 값 형식이 틀리면 null(이벤트 전체를 버린다). */
export function cleanTelemetryProps(event: TelemetryEventName, props: unknown): TelemetryProps | null {
  const spec: Record<string, Kind> = TELEMETRY_EVENTS[event]
  const source = props === undefined ? {} : props
  if (typeof source !== 'object' || source === null || Array.isArray(source)) return null
  const out: TelemetryProps = {}
  for (const [key, value] of Object.entries(source)) {
    if (!Object.hasOwn(spec, key)) continue // constructor·toString 같은 프로토타입 이름은 허용 키가 아니다
    const kind = spec[key]
    if (!VALID[kind](value)) return null
    out[key] = value as number | boolean | string
  }
  return Object.keys(spec).every((key) => Object.hasOwn(out, key)) ? out : null
}
