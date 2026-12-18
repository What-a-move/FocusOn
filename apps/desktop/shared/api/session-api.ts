import type { AddSessionGoalInput, FocusSettings, InterventionLevel, NotificationChannel, SessionGoal, SessionSnapshot, StartSessionInput, StartedSession } from '../../electron/shared/session-contract.cjs'
import { reportRendererWarning } from '../lib/renderer-warning'
import { isValidStoredGoalText } from './goal-api'

export type ApiError = { code: string; retryable: boolean }
export type ApiResult<T> = { success: true; data: T } | { success: false; error: ApiError }
export type { FocusSettings, InterventionLevel, NotificationChannel, SessionSnapshot, StartedSession }

// [주의] Renderer는 electron/shared에서 타입만 가져온다(goal-setting-shared-runtime-import-ERROR.md). Main의 값과 같다.
export const MIN_MINUTES = 5
export const MAX_MINUTES = 720

const UNAVAILABLE = { success: false, error: { code: 'LOCAL_APP_ERROR', retryable: true } } as const

// [유지보수] 세션 요청도 Main IPC(window.focusOn.sessions)로만 보낸다. 브라우저에서 화면만 열면 연결이 없어 실패로 보인다.
async function viaSessions<T>(call: (api: NonNullable<Window['focusOn']>['sessions']) => Promise<ApiResult<T>>): Promise<ApiResult<T>> {
  const api = typeof window === 'undefined' ? undefined : window.focusOn?.sessions
  if (!api) return UNAVAILABLE
  try {
    return await call(api)
  } catch {
    return UNAVAILABLE
  }
}

async function viaPermissions<T>(call: (api: NonNullable<Window['focusOn']>['permissions']) => Promise<ApiResult<T>>): Promise<ApiResult<T>> {
  const api = typeof window === 'undefined' ? undefined : window.focusOn?.permissions
  if (!api) return UNAVAILABLE
  try {
    return await call(api)
  } catch {
    return UNAVAILABLE
  }
}

export const sessionApi = {
  getFocusSettings: () => viaSessions<FocusSettings>((api) => api.getFocusSettings()),
  start: (input: StartSessionInput) => viaSessions<StartedSession>((api) => api.start(input)),
  addGoal: (input: AddSessionGoalInput) => viaSessions<SessionSnapshot>((api) => api.addGoal(input)),
  // 알림은 서버가 검증하지 않아 Desktop에서 시험 알림 + 사용자 확인으로 준비를 막는다(결정 022).
  sendTestNotification: () => viaPermissions<{ shown: boolean }>((api) => api.showNotification({ titleCode: 'ONBOARDING_TEST', bodyCode: 'ONBOARDING_TEST' })),
  getNotificationStatus: () => viaPermissions<{ confirmed: boolean }>((api) => api.getNotificationStatus()),
  confirmNotification: (seen: boolean) => viaPermissions<{ confirmed: boolean }>((api) => api.confirmNotification({ seen })),
  openNotificationSettings: () => viaPermissions<{ opened: boolean }>((api) => api.openNotificationSettings()),
  // 집중 화면: 타이머와 상태 명령은 Main SessionRuntime이 맡는다.
  getCurrent: () => viaSessions<SessionSnapshot | null>((api) => api.getCurrent()),
  pause: () => viaSessions<SessionSnapshot>((api) => api.pause()),
  resume: () => viaSessions<SessionSnapshot>((api) => api.resume()),
  extend: (minutes: number) => viaSessions<SessionSnapshot>((api) => api.extend({ minutes })),
  end: () => viaSessions<SessionSnapshot>((api) => api.end()),
  onChanged: (callback: (snapshot: SessionSnapshot | null) => void) => (typeof window === 'undefined' ? undefined : window.focusOn?.sessions?.onChanged(callback)) ?? (() => {}),
}

/** 5~720분(12시간), 정수만 허용한다. */
export const isValidMinutes = (value: number) => Number.isInteger(value) && value >= MIN_MINUTES && value <= MAX_MINUTES

/** 홈의 '다시 시작'이 쓰는 지난 집중 설정. 계정마다 따로 저장해 다른 계정의 할 일이 섞이지 않게 한다. */
export type LastSessionPreset = {
  goals: SessionGoal[]
  minutes: number
  level: InterventionLevel
  channels: NotificationChannel[]
  camera: boolean
}

const PRESET_PREFIX = 'focuson.lastSessionPreset:'
const PRESET_KEY = (userId: string) => PRESET_PREFIX + userId
const PRESET_LEVELS: readonly string[] = ['GENTLE', 'NORMAL', 'ACTIVE']
const PRESET_CHANNELS: readonly string[] = ['MOLE_UI', 'MACOS_NOTIFICATION', 'SOUND']

/** 현재 로그인한 계정의 id. 확인하지 못하면 null. */
export async function currentUserId(): Promise<string | null> {
  try {
    const result = await window.focusOn?.auth.getSession()
    return result?.success ? result.data.user?.userId ?? null : null
  } catch {
    return null
  }
}

export function writeLastSessionPreset(userId: string, preset: LastSessionPreset): void {
  if (typeof window === 'undefined' || !userId) return
  try {
    window.localStorage.setItem(PRESET_KEY(userId), JSON.stringify(preset))
  } catch {
    reportRendererWarning('SESSION_PRESET_ACCESS_FAILED')
  }
}

export function readLastSessionPreset(userId: string): LastSessionPreset | null {
  if (typeof window === 'undefined' || !userId) return null
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(PRESET_KEY(userId)) ?? 'null')
    if (!raw || typeof raw !== 'object') return null
    const preset = raw as Record<string, unknown>
    const { goals, minutes, level, channels, camera } = preset
    if (!Array.isArray(goals) || goals.length < 1 || goals.length > 3) return null
    const validGoals = goals.every((goal) => !!goal && typeof goal === 'object'
      && typeof (goal as SessionGoal).goalId === 'string' && !!(goal as SessionGoal).goalId.trim()
      && isValidStoredGoalText((goal as SessionGoal).goalText))
    if (!validGoals) return null
    if (typeof minutes !== 'number' || !isValidMinutes(minutes)) return null
    if (typeof level !== 'string' || !PRESET_LEVELS.includes(level)) return null
    if (!Array.isArray(channels) || channels.length === 0 || new Set(channels).size !== channels.length
      || !channels.every((channel) => typeof channel === 'string' && PRESET_CHANNELS.includes(channel))) return null
    if (typeof camera !== 'boolean') return null
    return {
      goals: (goals as SessionGoal[]).map(({ goalId, goalText }) => ({ goalId, goalText })),
      minutes, level: level as InterventionLevel, channels: channels as NotificationChannel[], camera,
    }
  } catch {
    reportRendererWarning('SESSION_PRESET_ACCESS_FAILED')
    return null
  }
}

export function clearLastSessionPreset(userId: string): void {
  if (typeof window === 'undefined' || !userId) return
  try {
    window.localStorage.removeItem(PRESET_KEY(userId))
  } catch {
    reportRendererWarning('SESSION_PRESET_ACCESS_FAILED')
  }
}

/** 계정별 세션 설정만 정리한다. 앱의 테마 등 공용 설정은 그대로 둔다. */
export function clearOtherSessionPresets(activeUserId: string | null): void {
  try {
    const storage = window.localStorage
    const activeKey = activeUserId ? PRESET_KEY(activeUserId) : null
    for (let index = storage.length - 1; index >= 0; index--) {
      const key = storage.key(index)
      if (key?.startsWith(PRESET_PREFIX) && key !== activeKey) storage.removeItem(key)
    }
  } catch {
    reportRendererWarning('SESSION_PRESET_ACCESS_FAILED')
  }
}

export function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours === 0 ? `${rest}분` : rest === 0 ? `${hours}시간` : `${hours}시간 ${rest}분`
}
