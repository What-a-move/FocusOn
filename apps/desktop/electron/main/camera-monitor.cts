// 카메라 분석 상태 기계 (Notion 카메라 분석 3·5·6장, #222).
// 도우미가 2초마다 주는 추상 신호로 이탈 지속 시간을 잰다. 시간은 monotonic(now)으로만 센다.

export type CameraSample = { faceCount: number; eyesVisible: boolean; gaze: 'SCREEN' | 'AWAY' | 'UNKNOWN'; quality: 'GOOD' | 'LOW' | 'UNUSABLE' }
export type CameraState = 'CAMERA_STARTING' | 'CAMERA_ATTENTION' | 'CAMERA_AWAY_CANDIDATE' | 'CAMERA_ALERT_CANDIDATE' | 'CAMERA_AWAY_CONFIRMED' | 'CAMERA_UNKNOWN' | 'LOCAL_CAMERA_UNAVAILABLE'
/** 도우미 응답 하나. 켜는 중(STARTING)과 실패(UNAVAILABLE)도 들어온다. */
export type CameraReading = { kind: 'SAMPLE'; sample: CameraSample } | { kind: 'STARTING' } | { kind: 'UNAVAILABLE'; reason?: 'DENIED' | 'NO_DEVICE' }
/** 설정 화면에 보여 줄 카메라 실패 사유(Notion 카메라 분석 7.2·7.3, #228). */
export type CameraIssue = 'denied' | 'missing'

export const CANDIDATE_MS = 60_000
export const CONFIRM_MS = 90_000
// 카메라 알림끼리의 간격. 서버 알림 cooldown(첫 SENT부터 5분)과 같게 둔다.
export const CAMERA_COOLDOWN_MS = 5 * 60_000
// 고개를 숙여 휴대폰을 볼 때 2초 판정이 잠깐 SCREEN·LOW로 흔들려도 이탈을 이어서 센다(#432).
export const AWAY_GRACE_MS = 6_000

const GAZES = ['SCREEN', 'AWAY', 'UNKNOWN'] as const
const QUALITIES = ['GOOD', 'LOW', 'UNUSABLE'] as const

/** 도우미 응답에서 정한 값만 꺼낸다. 모르는 모양이면 UNAVAILABLE로 본다. */
export function parseCameraReply(reply: Record<string, unknown> | null): CameraReading {
  if (!reply) return { kind: 'UNAVAILABLE' }
  if (reply.state === 'STARTING') return { kind: 'STARTING' }
  if (reply.state === 'UNAVAILABLE') return reply.reason === 'DENIED' || reply.reason === 'NO_DEVICE' ? { kind: 'UNAVAILABLE', reason: reply.reason } : { kind: 'UNAVAILABLE' }
  const { faceCount, eyesVisible, gaze, quality } = reply
  if (reply.state !== 'SAMPLE' || !Number.isSafeInteger(faceCount) || typeof eyesVisible !== 'boolean'
    || !GAZES.includes(gaze as CameraSample['gaze']) || !QUALITIES.includes(quality as CameraSample['quality'])) return { kind: 'UNAVAILABLE' }
  return { kind: 'SAMPLE', sample: { faceCount: faceCount as number, eyesVisible, gaze: gaze as CameraSample['gaze'], quality: quality as CameraSample['quality'] } }
}

/**
 * 유효한 AWAY가 끊기지 않고 60초면 후보, 90초면 확정이다.
 * - SCREEN 복귀, 신호 불량(LOW·UNUSABLE·UNKNOWN)은 마지막 AWAY 뒤 6초가 지나도 이어질 때 누적을 지운다. 그 사이에는 누적만 두고 AWAY로 세지 않는다(설계서 4.3, #432).
 * - 켜는 중, 카메라 실패는 바로 누적을 지운다.
 * - 최신 화면 판정이 RELATED이면(screenRelated) 누적을 지우고 알리지 않는다(설계서 5.3).
 * - 한 번 이탈한 동안 알림은 한 번이고, 카메라 알림 사이는 5분을 둔다.
 */
export class CameraMonitor {
  private awaySince: number | null = null
  private lastAwayAt: number | null = null
  private alerted = false
  private lastAlertAt: number | null = null
  private state: CameraState = 'CAMERA_STARTING'
  private lastIssue: CameraIssue | null = null

  constructor(private readonly now: () => number) {}

  /** 새 상태와, 이번에 포키를 띄울지(alert)를 돌려준다. canShow는 세션·화면·포키 창 등 바깥 최종 게이트다. */
  update(reading: CameraReading, { screenRelated, canShow }: { screenRelated: boolean; canShow: boolean }): { state: CameraState; alert: boolean } {
    const t = this.now()
    this.trackIssue(reading)
    const away = reading.kind === 'SAMPLE' && reading.sample.quality === 'GOOD' && reading.sample.gaze === 'AWAY'
    // 짧은 흔들림은 상태·누적을 그대로 둔다. 이 판정으로는 알리지 않는다.
    if (!away && !screenRelated && reading.kind === 'SAMPLE' && this.lastAwayAt !== null && t - this.lastAwayAt <= AWAY_GRACE_MS) {
      return { state: this.state, alert: false }
    }
    if (!away || screenRelated) {
      this.awaySince = null
      this.lastAwayAt = null
      this.alerted = false
      this.state = reading.kind === 'STARTING' ? 'CAMERA_STARTING'
        : reading.kind === 'UNAVAILABLE' ? 'LOCAL_CAMERA_UNAVAILABLE'
        // 화면 판정이 RELATED라 지운 AWAY도 이탈로 보지 않으므로 ATTENTION이다.
        : reading.sample.quality === 'GOOD' && reading.sample.gaze !== 'UNKNOWN' ? 'CAMERA_ATTENTION'
        : 'CAMERA_UNKNOWN'
      return { state: this.state, alert: false }
    }
    this.awaySince ??= t
    this.lastAwayAt = t
    const elapsed = t - this.awaySince
    this.state = elapsed >= CONFIRM_MS ? 'CAMERA_AWAY_CONFIRMED' : elapsed >= CANDIDATE_MS ? 'CAMERA_ALERT_CANDIDATE' : 'CAMERA_AWAY_CANDIDATE'
    const cooled = this.lastAlertAt === null || t - this.lastAlertAt >= CAMERA_COOLDOWN_MS
    if (this.state !== 'CAMERA_AWAY_CONFIRMED' || this.alerted || !cooled || !canShow) return { state: this.state, alert: false }
    this.alerted = true
    this.lastAlertAt = t
    return { state: this.state, alert: true }
  }

  /** 마지막으로 본 실패 사유. 세션이 끝나도 남겨 두어 설정 화면에서 볼 수 있게 한다. 다시 시도하면 지운다. */
  issue(): CameraIssue | null {
    return this.lastIssue
  }

  clearIssue(): void {
    this.lastIssue = null
  }

  // macOS가 확실히 알려 준 실패만 남긴다. 켜는 중(프레임 없음)은 추정이라 사유로 쓰지 않는다.
  private trackIssue(reading: CameraReading): void {
    if (reading.kind === 'SAMPLE') this.lastIssue = null
    else if (reading.kind === 'UNAVAILABLE' && reading.reason) this.lastIssue = reading.reason === 'DENIED' ? 'denied' : 'missing'
  }

  current(): CameraState {
    return this.state
  }

  /** 세션이 멈추거나 끝나거나 카메라를 끄면 처음부터 센다. cooldown은 앱이 켜져 있는 동안 유지한다. */
  reset(): void {
    this.awaySince = null
    this.lastAwayAt = null
    this.alerted = false
    this.state = 'CAMERA_STARTING'
  }
}
