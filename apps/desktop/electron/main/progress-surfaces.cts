import type { AuthSessionSnapshot } from '../shared/auth-contract.cjs'
import type { FocusProgress } from '../shared/report-contract.cjs'
import type { ReportService } from './report-ipc.cjs'

export type ProgressView = { state: 'signed-out' | 'loading' | 'unavailable' }
  | { state: 'ready'; progress: FocusProgress }

const localDay = (now: Date) => [now.getFullYear(), now.getMonth() + 1, now.getDate()]
  .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-')

export class ProgressSurfaces {
  private account: string | null | undefined
  private hasSessionError = false
  private request = 0
  private requestedDate = ''
  private publishedDate = ''
  private requestedAt = 0

  constructor(
    private readonly reports: Pick<ReportService, 'getProgress'>,
    private readonly render: (view: ProgressView) => void,
    private readonly publish: (progress: FocusProgress | null) => void,
    private readonly now = () => new Date(),
  ) {}

  setAuth(snapshot: AuthSessionSnapshot): void {
    const account = snapshot.status === 'SIGNED_IN' ? snapshot.user?.userId ?? null : null
    const hasError = snapshot.status === 'OFFLINE' || snapshot.status === 'EXPIRED'
    if (account === this.account && hasError === this.hasSessionError) return
    this.account = account
    this.hasSessionError = hasError
    ++this.request
    this.requestedDate = ''
    this.publishedDate = ''
    this.publish(null)
    this.render({ state: account ? 'loading' : hasError ? 'unavailable' : 'signed-out' })
    if (account) void this.refresh()
  }

  async refresh(force = false): Promise<void> {
    if (!this.account) return
    const now = this.now()
    const date = localDay(now)
    const dayChanged = date !== this.requestedDate
    if (!force && !dayChanged && now.getTime() - this.requestedAt < 5 * 60_000) return
    const request = ++this.request
    this.requestedDate = date
    this.requestedAt = now.getTime()
    if (dayChanged) this.render({ state: 'loading' })

    const result = await this.reports.getProgress(date).catch(() => null)
    if (request !== this.request || date !== localDay(this.now())) return
    if (result?.success) {
      this.render({ state: 'ready', progress: result.data })
      this.publishedDate = date
      this.publish(result.data)
    } else {
      this.render({ state: 'unavailable' })
      // 전날 기록은 날짜만 표시하고, 오늘 수치 조회 실패는 기존처럼 비운다.
      // 지우기가 실패해도 다음 조회에서 다시 지운다. 성공한 중복 지우기는 publisher가 걸러낸다.
      if (this.publishedDate === date) this.publish(null)
    }
  }
}

const duration = (ms: number) => {
  const minutes = Math.floor(ms / 60_000)
  const hours = Math.floor(minutes / 60)
  return hours ? `${hours}시간${minutes % 60 ? ` ${minutes % 60}분` : ''}` : `${minutes}분`
}

function summary(label: string, activeMs: number, targetMs: number | null): string {
  if (targetMs === null) return `${label} ${duration(activeMs)} · 주간 목표 미설정`
  const percent = Math.min(100, Math.floor(activeMs / targetMs * 100))
  return `${label} ${duration(activeMs)} / ${duration(targetMs)} · ${percent}%`
}

export function progressMenuLines(view: ProgressView): string[] {
  if (view.state === 'signed-out') return ['로그인하면 집중 목표를 볼 수 있어요.']
  if (view.state === 'loading') return ['집중 목표를 불러오는 중이에요.']
  if (view.state !== 'ready') return ['집중 목표를 불러오지 못했어요.']
  const { today, week, streak } = view.progress
  return [
    summary('오늘', today.totalActiveMs, today.dailyTargetMs),
    summary('이번 주', week.totalActiveMs, week.weeklyTargetMs),
    ...(streak && streak.currentDays > 0 ? [`${streak.currentDays}일 연속 집중`] : []),
  ]
}
