'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AppSidebar } from '../../shared/ui/AppSidebar'
import {
  clearLastSessionPreset, currentUserId, formatMinutes, readLastSessionPreset, sessionApi,
  type LastSessionPreset,
} from '../../shared/api/session-api'
import { telemetryEvents } from '../../shared/api/telemetry-api'
import { writePicked } from '../../shared/api/goal-api'
import { errorText } from '../../shared/lib/error-text'
import { CHANNELS } from '../../shared/lib/intervention-options'
import { useOngoingSession } from '../../shared/api/useOngoingSession'
import { dashboardApi, dayKey, loadRecentSessions, monthKey, type CalendarMonth, type DailySession } from '../../shared/api/dashboard-api'
import type { CalendarDay, FocusProgress } from '../../electron/shared/report-contract.cjs'
import { LoadError } from '../../shared/ui/LoadError'
import { Skel, SkelPack } from '../../shared/ui/Skeleton'
import { useSkeletonGate } from '../../shared/hooks/useSkeletonGate'
import { REFRESH_NOTE_MS } from '../../shared/lib/skeleton-gate'
import { homeMemory } from '../../shared/lib/home-memory'
import { fetchOpenGoals } from '../../shared/api/useOpenGoals'
import { hasSeenServiceGuide, markServiceGuideSeen, ServiceGuideModal } from './ServiceGuideModal'
import './dashboard.css'

const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일']

type CalendarView =
  | { status: 'loading' }
  | { status: 'ready'; data: CalendarMonth }
  | { status: 'error'; code: string }
  // 오프라인이면 이전에 확인한 값만 그 시각과 함께 보여 준다. 현재 값처럼 단정하지 않는다.
  | { status: 'offline'; cached: { data: CalendarMonth; loadedAt: Date } | null }
type RecentView = { status: 'loading' } | { status: 'ready'; items: DailySession[] } | { status: 'error'; code: string }

const timeFormat = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' })

function CountUp({ value, instant }: { value: number; instant?: boolean }) {
  const [shown, setShown] = useState(instant ? value : 0)
  const from = useRef(shown)
  useEffect(() => { from.current = shown })
  useEffect(() => {
    if (value === from.current) return
    if (value === 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) { queueMicrotask(() => setShown(value)); return }
    const start = performance.now()
    const base = from.current
    let frame = 0
    const step = (time: number) => {
      const progress = Math.min(1, (time - start) / 700)
      setShown(Math.round(base + (value - base) * (1 - Math.pow(1 - progress, 3))))
      if (progress < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [value])
  return <b>{shown}</b>
}

function Calendar({ today, target, view, pending, refreshing, skeleton, showSkeleton, onMove, onRetry }: {
  today: Date; target: Date; view: CalendarView; pending: boolean; refreshing: boolean; skeleton: boolean; showSkeleton: boolean; onMove: (delta: number) => void; onRetry: () => void
}) {
  const data = view.status === 'ready' ? view.data : view.status === 'offline' ? view.cached?.data ?? null : null
  // [주의] 다른 달을 불러오는 동안 이전 달을 남겨 둘 때는 제목·격자·이동 기준이 모두 그 달의 것이어야 한다. 데이터가 없으면 요청한 달이다.
  const month = data ? new Date(Number(data.month.slice(0, 4)), Number(data.month.slice(5, 7)) - 1, 1) : target
  const slow = useSkeletonGate(pending || refreshing, REFRESH_NOTE_MS, 0)
  const byDate = new Map<string, CalendarDay>((data?.days ?? []).map((day) => [day.date, day]))
  const isCurrentMonth = monthKey(month) === monthKey(today)
  const offset = (month.getDay() + 6) % 7
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()

  return <>
    <div className="fo-panel-head">
      <h2 id="calendar-title">집중 달력</h2>
      <div className="fo-month-controls">
        {/* 불러오는 중에는 disabled 대신 aria-disabled로 막아 키보드 초점을 잃지 않는다. 달이 바뀐 동안 연속으로 눌러도 한 번에 하나만 처리한다. */}
        <button type="button" onClick={() => { if (!pending) onMove(-1) }} aria-disabled={pending || undefined} aria-label="이전 달">‹</button>
        <span>{month.getFullYear()}년 {month.getMonth() + 1}월</span>
        <button type="button" onClick={() => { if (!pending) onMove(1) }} disabled={isCurrentMonth} aria-disabled={pending || undefined} aria-label="다음 달">›</button>
      </div>
    </div>
    {skeleton && <SkelPack show={showSkeleton} text="집중 기록을 불러오고 있어요.">
      <div className="fo-calendar-grid" aria-hidden="true">
        {WEEKDAYS.map((day) => <span className="fo-weekday" key={day}>{day}</span>)}
        {Array.from({ length: offset + days }, (_, index) => index < offset ? <span key={index} /> : <Skel key={index} w={40} h={40} round />)}
      </div>
      <div className="fo-calendar-legend" aria-hidden="true" />
    </SkelPack>}
    {!skeleton && (view.status === 'ready' || (view.status === 'offline' && view.cached)) && <div className="fo-calendar-grid" key={monthKey(month)} aria-label={`${month.getFullYear()}년 ${month.getMonth() + 1}월 집중 달력`}>
      {WEEKDAYS.map((day) => <span className="fo-weekday" key={day}>{day}</span>)}
      {Array.from({ length: offset }, (_, index) => <span key={`blank-${index}`} />)}
      {Array.from({ length: days }, (_, index) => {
        const date = new Date(month.getFullYear(), month.getMonth(), index + 1)
        const key = dayKey(date)
        const future = date > today
        // [주의] 미래 날짜와 확인되지 않은 날에는 포키를 표시하지 않는다.
        const record = byDate.get(key)
        const studied = !future && !!record?.hasStudyActivity
        const reached = !future && !!record?.dailyTargetAchieved
        const classes = ['fo-calendar-day', key === dayKey(today) ? 'today' : '', future ? 'future' : '', studied ? 'completed' : '', reached ? 'goal-achieved' : ''].filter(Boolean).join(' ')
        // 공부량을 4단계로 나눠 칸의 음영에 쓴다(1~29분 · 30~59분 · 60~119분 · 120분 이상).
        const studiedMinutes = studied && record ? Math.floor(record.totalActiveMs / 60000) : 0
        const level = studiedMinutes >= 120 ? 4 : studiedMinutes >= 60 ? 3 : studiedMinutes >= 30 ? 2 : 1
        const duration = studied ? formatMinutes(Math.max(1, studiedMinutes)) : ''
        const label = `${date.getMonth() + 1}월 ${date.getDate()}일${studied ? `, ${duration} 집중` : ', 기록 없음'}${reached ? ', 하루 목표 달성' : ''}`
        const content = studied ? <span className="fo-poki-face" aria-hidden="true" /> : date.getDate()
        // 오늘까지의 날짜는 그날 집중 기록으로 간다.
        return future
          ? <span className={classes} key={key} aria-label={label}>{content}</span>
          : <Link className={classes} key={key} href={`/records/?date=${key}`} aria-label={label} data-level={studied ? level : undefined} title={studied ? `${duration} 집중` : undefined}>{content}{reached && <span className="fo-achieved-mark" aria-hidden="true">✓</span>}</Link>
      })}
    </div>}
    {!skeleton && (view.status === 'ready' || (view.status === 'offline' && view.cached)) && <div className="fo-calendar-legend" aria-hidden="true">
      <span>적음</span>{[1, 2, 3, 4].map((level) => <i key={level} data-level={level} />)}<span>많음</span>
    </div>}
    {slow && !skeleton && <p className="fo-refresh-note" role="status">{target.getMonth() + 1}월 기록을 불러오고 있어요.</p>}
    {view.status === 'error' && <LoadError compact code={view.code} what="집중 달력을" onRetry={onRetry} />}
    {view.status === 'offline' && (view.cached
      ? <p className="fo-calendar-note" role="status">인터넷 연결이 끊겨 {timeFormat.format(view.cached.loadedAt)}에 확인한 기록을 보여 드려요.<button type="button" onClick={onRetry}>다시 시도</button></p>
      : <LoadError compact code="LOCAL_NETWORK_UNAVAILABLE" what="집중 달력을" onRetry={onRetry} />)}
  </>
}

function RecentGoals({ view, skeleton, showSkeleton, onRetry }: { view: RecentView; skeleton: boolean; showSkeleton: boolean; onRetry: () => void }) {
  return <>
    <div className="fo-panel-head"><h2 id="recent-title">지난 목표</h2></div>
    {skeleton && <SkelPack show={showSkeleton}>
      <ul className="fo-recent-list" aria-hidden="true">
        {[0, 1, 2].map((key) => <li key={key}><div className="fo-recent-item">
          <Skel w={52} h={48} /><div><Skel w="70%" h={20} /><Skel w="40%" h={14} /></div><Skel w={36} h={18} />
        </div></li>)}
      </ul>
    </SkelPack>}
    {view.status === 'error' && <LoadError compact code={view.code} what="지난 목표를" onRetry={onRetry} />}
    {!skeleton && view.status === 'ready' && <ul className="fo-recent-list">
      {view.items.length === 0 && <li className="fo-records-empty"><strong>아직 기록이 없어요</strong><span>첫 집중을 마치면 여기에 나타나요.</span></li>}
      {view.items.map((item) => {
        const ended = new Date(item.endedAt ?? item.startedAt)
        return <li key={item.sessionId}><Link className="fo-recent-item" href={item.endedAt ? `/session-result/?session=${encodeURIComponent(item.sessionId)}` : '/session/'}>
          <span className="fo-recent-day" aria-hidden="true"><small>{new Intl.DateTimeFormat('ko-KR', { weekday: 'short' }).format(ended)}</small><b>{ended.getDate()}</b></span>
          <div><span className="fo-recent-goal" title={item.goal}>{item.goal}</span><small className="fo-recent-date">{`${ended.getMonth() + 1}월 · ${new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' }).format(ended)}`}</small></div>
          <span className="fo-recent-time">{Math.floor(item.activeMs / 60000)}분</span>
        </Link></li>
      })}
    </ul>}
  </>
}

/** D05·D08 홈 (FocusOn-design/main.html). 기록 값은 서버가 확정한 값만 보여 준다. */
export function HomeDashboard({ userId, name, onLogout, busy, message }: { userId: string; name: string; onLogout: () => void; busy: boolean; message: string | null }) {
  const router = useRouter()
  // 다른 화면에서 돌아오면 같은 계정의 마지막 값을 먼저 그리고 뒤에서 다시 확인한다(결정 056·057과 같은 원칙).
  const [seed] = useState(() => homeMemory.read(userId))
  const [initialNow] = useState(() => seed ? new Date() : null)
  const [today, setToday] = useState<Date | null>(initialNow)
  const [month, setMonth] = useState<Date | null>(() => initialNow ? new Date(initialNow.getFullYear(), initialNow.getMonth(), 1) : null)
  const [calendar, setCalendar] = useState<CalendarView>(() => {
    const known = initialNow && seed?.months?.get(monthKey(initialNow))
    return known ? { status: 'ready', data: known.data } : { status: 'loading' }
  })
  const [current, setCurrent] = useState<CalendarMonth | null | 'error'>(() => seed?.current ?? null)
  const [recent, setRecent] = useState<RecentView>(() => seed?.recent ? { status: 'ready', items: seed.recent } : { status: 'loading' })
  // 다른 달을 불러오는 동안은 이전 달을 그대로 두므로 따로 기억한다(제목·격자는 그 달 것으로 맞춘다).
  const [monthPending, setMonthPending] = useState(false)
  // 이미 본 달을 뒤에서 다시 확인하는 중(이동은 막지 않고 600ms를 넘길 때 한 줄 상태만 보인다).
  const [monthRefreshing, setMonthRefreshing] = useState(false)
  // 달력과 지난 목표는 같은 시각(250ms)에 함께 나타나고, 각자 데이터가 오는 대로 실제 내용으로 바뀐다.
  // 지난 목표는 달력 다음에 일간 요청을 이어서 하므로 달력까지 거기에 붙들어 두지 않는다.
  const showCalendarSkeleton = useSkeletonGate(calendar.status === 'loading')
  const showRecentSkeleton = useSkeletonGate(recent.status === 'loading')
  const calendarSkeleton = calendar.status === 'loading' || (showCalendarSkeleton && calendar.status === 'ready')
  const recentSkeleton = recent.status === 'loading' || (showRecentSkeleton && recent.status === 'ready')
  const cache = useRef(new Map<string, { data: CalendarMonth; loadedAt: Date }>(seed?.months ?? []))
  const latestCalendar = useRef(0)
  const latestSummary = useRef(0)
  const shownDay = useRef(initialNow ? dayKey(initialNow) : '')
  const ongoing = useOngoingSession()
  const [lastPreset, setLastPreset] = useState<LastSessionPreset | null>(() => seed ? readLastSessionPreset(userId) : null)
  const [restarting, setRestarting] = useState(false)
  const [restartNotice, setRestartNotice] = useState<{ kind: 'info' | 'error'; title: string; body: string } | null>(null)
  const userIdRef = useRef<string | null>(null)
  const restartAttemptRef = useRef<{ fingerprint: string; key: string } | null>(null)
  const [progress, setProgress] = useState<FocusProgress | null>(() => seed?.progress ?? null)
  const [runningTime, setRunningTime] = useState<{ sessionId: string; ms: number } | null>(null)
  const [guideOpen, setGuideOpen] = useState(false)
  const ongoingId = ongoing?.sessionId
  const running = ongoing?.status === 'RUNNING'

  const closeGuide = useCallback(() => {
    if (userIdRef.current) markServiceGuideSeen(userIdRef.current)
    setGuideOpen(false)
  }, [])

  useEffect(() => {
    if (!running || !ongoingId) return
    let cancelled = false
    const timer = window.setInterval(() => {
      void sessionApi.getCurrent().then((result) => {
        if (!cancelled && result.success && result.data?.sessionId === ongoingId) {
          setRunningTime({ sessionId: ongoingId, ms: result.data.accumulatedActiveMs })
        }
      })
    }, 10_000)
    return () => { cancelled = true; window.clearInterval(timer) }
  }, [running, ongoingId])

  useEffect(() => {
    // [유지보수] 정적 빌드 시각과 실행 시각이 달라도 날짜가 어긋나지 않게 실행 후 계산한다.
    // 앱을 켜 둔 채 자정이 지나거나 창으로 돌아왔을 때 날짜가 바뀌었으면 이번 달로 다시 불러온다.
    let timer: ReturnType<typeof setTimeout> | undefined
    const sync = () => {
      const now = new Date()
      if (dayKey(now) !== shownDay.current) {
        shownDay.current = dayKey(now)
        setToday(now)
        setMonth(new Date(now.getFullYear(), now.getMonth(), 1))
      }
      clearTimeout(timer)
      timer = setTimeout(sync, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime() + 1000)
    }
    queueMicrotask(sync)
    window.addEventListener('focus', sync)
    return () => { clearTimeout(timer); window.removeEventListener('focus', sync) }
  }, [])

  const loadMonth = useCallback(async (target: Date, now: Date) => {
    const key = monthKey(target)
    const isCurrentMonth = key === monthKey(now)
    // [주의] 늦게 온 이전 응답이 새 화면을 덮지 않게 달력과 이번 달 요약은 각자 마지막 요청만 반영한다.
    const calendarRequest = ++latestCalendar.current
    const summaryRequest = isCurrentMonth ? ++latestSummary.current : 0
    // 이미 본 달은 바로 보여 주고 뒤에서 다시 확인한다. 처음 보는 달은 이전 달을 그대로 둔 채 불러온다(비어 있을 때만 모양을 쓴다).
    const known = cache.current.get(key)
    if (known) { setCalendar({ status: 'ready', data: known.data }); setMonthPending(false); setMonthRefreshing(true) }
    else { setMonthPending(true); setMonthRefreshing(false); setCalendar((previous) => previous.status === 'ready' || (previous.status === 'offline' && previous.cached) ? previous : { status: 'loading' }) }
    const result = await dashboardApi.getCalendar(key)
    if (result.success) { cache.current.set(key, { data: result.data, loadedAt: new Date() }); homeMemory.patch(userId, { months: cache.current }) }
    if (calendarRequest === latestCalendar.current) {
      setMonthPending(false)
      setMonthRefreshing(false)
      // 이미 보이는 달을 다시 확인하다 실패하면(오프라인 아님) 그 달을 그대로 둔다.
      if (result.success || !known || result.error.code === 'LOCAL_NETWORK_UNAVAILABLE') {
        setCalendar(result.success ? { status: 'ready', data: result.data }
          : result.error.code === 'LOCAL_NETWORK_UNAVAILABLE' ? { status: 'offline', cached: cache.current.get(key) ?? null } : { status: 'error', code: result.error.code })
      }
    }
    // 이미 보이는 달을 다시 확인하다 실패했으면(오프라인 제외) 보이는 값을 그대로 둔다.
    if (!result.success && known && result.error.code !== 'LOCAL_NETWORK_UNAVAILABLE') {
      // 이번 달 재확인이 실패해 앞선 지난 목표 요청이 버려졌다면 로딩에 남기지 않고 다시 시도할 수 있는 오류로 바꾼다.
      if (isCurrentMonth && summaryRequest === latestSummary.current) setRecent((previous) => previous.status === 'loading' ? { status: 'error', code: result.error.code } : previous)
      return
    }
    // 상단 요약과 지난 목표는 이번 달 기준이다. 다른 달로 넘겨도 이번 달 응답은 끝까지 반영한다.
    if (!isCurrentMonth || summaryRequest !== latestSummary.current) return
    // 오프라인인데 이번 달을 전에 확인했으면 달력처럼 요약·지난 목표도 그때 값을 둔다. 한쪽만 오류로 바꾸지 않는다.
    if (!result.success && result.error.code === 'LOCAL_NETWORK_UNAVAILABLE' && cache.current.has(key)) {
      setCurrent(cache.current.get(key)?.data ?? 'error')
      setRecent((previous) => previous.status === 'ready' ? previous : { status: 'error', code: result.error.code })
      return
    }
    if (!result.success) { setCurrent('error'); setRecent({ status: 'error', code: result.error.code }); return }
    setCurrent(result.data)
    homeMemory.patch(userId, { current: result.data })
    // 이미 지난 목표가 보이면 그대로 두고 새 값이 오면 바꾼다.
    setRecent((previous) => previous.status === 'ready' ? previous : { status: 'loading' })
    const sessions = await loadRecentSessions(result.data, dayKey(now))
    if (summaryRequest !== latestSummary.current) return
    if (sessions.success) homeMemory.patch(userId, { recent: sessions.data })
    setRecent(sessions.success ? { status: 'ready', items: sessions.data } : { status: 'error', code: sessions.error.code })
  }, [userId])

  // 할 일 고르기가 첫 진입부터 빈 화면 없이 열리게 미리 받아 둔다.
  useEffect(() => { void fetchOpenGoals() }, [])
  useEffect(() => {
    if (today && month) queueMicrotask(() => { void loadMonth(month, today) })
  }, [today, month, loadMonth])

  const dateKey = today ? dayKey(today) : null
  useEffect(() => {
    if (!dateKey) return
    let cancelled = false
    void dashboardApi.getProgress(dateKey).then((result) => {
      if (!cancelled) setProgress(result.success ? result.data : null)
      if (!cancelled && result.success) homeMemory.patch(userId, { progress: result.data })
    })
    return () => { cancelled = true }
  }, [dateKey, ongoingId, userId])
  const currentProgress = progress?.date === dateKey ? progress : null
  const activeMs = Math.max(ongoing?.accumulatedActiveMs ?? 0,
    running && runningTime?.sessionId === ongoingId ? runningTime?.ms ?? 0 : 0)

  const todayMinutes = currentProgress ? Math.floor((currentProgress.today.totalActiveMs + activeMs) / 60000) : today && current && current !== 'error'
    ? Math.floor((current.days.find((day) => day.date === dayKey(today))?.totalActiveMs ?? 0) / 60000)
    : null
  const streak = currentProgress?.streak
  const monthDays = current && current !== 'error' ? current.studyDayCount : null

  // 지난 집중 설정과 첫 진입 사용법 안내는 계정별로 읽는다. 진행 중인 집중이 있으면 안내를 자동으로 띄우지 않는다.
  const hasOngoing = !!ongoing
  useEffect(() => {
    let active = true
    void Promise.all([
      currentUserId(),
      hasOngoing ? Promise.resolve(null) : sessionApi.getCurrent(),
    ]).then(([id, currentSession]) => {
      if (!active) return
      userIdRef.current = id
      setLastPreset(id ? readLastSessionPreset(id) : null)
      const ongoingNow = hasOngoing || (
        !!currentSession?.success
        && !!currentSession.data
        && currentSession.data.status !== 'ENDED'
        && currentSession.data.status !== 'ABANDONED'
      )
      if (!ongoingNow && id && !hasSeenServiceGuide(id)) setGuideOpen(true)
    })
    return () => { active = false }
  }, [hasOngoing])

  const quickRestart = async () => {
    const userId = userIdRef.current
    if (!lastPreset || !userId || restarting) return
    const preset = lastPreset
    setRestarting(true)
    setRestartNotice(null)
    try {
      // 바뀐 설정이 있으면 그걸 쓰고, 못 받으면 지난번 값으로 시작한다.
      const settings = await sessionApi.getFocusSettings()
      const level = settings.success ? settings.data.interventionLevel : preset.level
      const channels = settings.success ? settings.data.notificationChannels : preset.channels
      const camera = settings.success ? settings.data.cameraAnalysisEnabled : preset.camera
      const payload = {
        ...(preset.goals.length === 1 ? { goalId: preset.goals[0].goalId } : { goalIds: preset.goals.map(({ goalId }) => goalId) }),
        goalText: preset.goals[0].goalText,
        targetDurationMs: preset.minutes * 60_000,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        sessionOptions: { interventionLevel: level, notificationChannels: CHANNELS.map(({ key }) => key).filter((key) => channels.includes(key)), cameraAnalysisEnabled: camera },
      }
      // 같은 설정으로 다시 누르면 같은 Idempotency-Key를 보내 세션이 두 번 만들어지지 않게 한다.
      const fingerprint = `${userId}:${JSON.stringify(payload)}`
      if (restartAttemptRef.current?.fingerprint !== fingerprint) restartAttemptRef.current = { fingerprint, key: crypto.randomUUID() }
      telemetryEvents.focusStartBegin()
      const result = await sessionApi.start({ ...payload, idempotencyKey: restartAttemptRef.current.key })
      if (!result.success) telemetryEvents.focusStartCancel()
      if (result.success || result.error.code === 'SESSION_ACTIVE_EXISTS') {
        restartAttemptRef.current = null
        router.push('/session/')
        return
      }
      if (result.error.code === 'GOAL_NOT_FOUND') {
        restartAttemptRef.current = null
        clearLastSessionPreset(userId)
        setLastPreset(null)
        setRestartNotice({ kind: 'info', title: '', body: '지난 목표가 이미 완료되었거나 삭제되었어요. 새 할 일을 골라 주세요.' })
        return
      }
      if (result.error.code === 'LOCAL_NOTIFICATION_NOT_CONFIRMED' || result.error.code === 'SESSION_START_REQUIREMENT_MISSING') {
        // 알림·권한 확인은 집중 준비 화면에 있어, 지난 할 일을 담아 그리로 보낸다.
        writePicked(preset.goals)
        router.push(`/session-setup/?minutes=${preset.minutes}`)
        return
      }
      setRestartNotice({ kind: 'error', title: '집중을 바로 시작하지 못했어요.', body: errorText(result.error) })
    } finally {
      setRestarting(false)
    }
  }
  const goalSummary = lastPreset ? lastPreset.goals.length > 1 ? `${lastPreset.goals[0].goalText} 외 ${lastPreset.goals.length - 1}개` : lastPreset.goals[0].goalText : ''

  return <main className={`fo-home-window${seed ? ' is-restored' : ''}`}>
    <AppSidebar active="home" name={name} onLogout={onLogout} busy={busy} />
    <div className="fo-home-content">
      <header className="fo-topbar">
        <div className="fo-rise"><span>{today ? new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' }).format(today) : '오늘'}</span><p><strong>{name}</strong>님, 안녕하세요</p></div>
        <div className="fo-topbar-right">
          <ul role="list" aria-label="오늘 요약">
            <li><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#f2b632"/><circle cx="12" cy="12" r="7" fill="#fff6dc"/><path d="M12 8v4.2l2.8 1.8" fill="none" stroke="#8a5a3b" strokeWidth="2" strokeLinecap="round"/></svg><span>오늘 {todayMinutes === null ? <b>–</b> : <CountUp value={todayMinutes} instant={!!seed} />}분{currentProgress && (currentProgress.today.totalActiveMs + activeMs >= currentProgress.today.dailyTargetMs ? ' · 목표 달성' : ` / ${currentProgress.today.dailyTargetMs / 60000}분`)}</span></li>
            {streak && <li>
              <span>연속 <b>{streak.currentDays}</b>일{streak.currentDays > 0 && <span aria-hidden="true"> 🔥</span>}</span>          </li>}
            {currentProgress?.week.weeklyTargetMs != null && <li><span>이번 주 <b>{Math.floor((currentProgress.week.totalActiveMs + activeMs) / 60000)}</b> / {currentProgress.week.weeklyTargetMs / 60000}분</span></li>}
            <li><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4.5" width="18" height="16" rx="4" fill="#8a5a3b"/><rect x="5" y="9" width="14" height="9.5" rx="2" fill="#fff6dc"/><path d="M9 13.8l2 2 4-4" fill="none" stroke="#e0a52a" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg><span>이번 달 {monthDays === null ? <b>–</b> : <CountUp value={monthDays} instant={!!seed} />}일</span></li>
          </ul>
          <button type="button" className="fo-guide-trigger" onClick={() => setGuideOpen(true)}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" strokeWidth="1.7" />
              <path d="M8.1 7.6a2 2 0 1 1 3.2 1.6c-.7.5-1.3.9-1.3 1.9" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              <circle cx="10" cy="14.2" r="1" fill="currentColor" />
            </svg>
            사용법 보기
          </button>
        </div>
      </header>
      <div className="fo-dashboard">
        {message && <div className="fo-notice" role="alert"><strong>로그아웃하지 못했어요.</strong><span>{message}</span></div>}
        {restartNotice && !ongoing && (restartNotice.kind === 'error'
          ? <div className="fo-notice" role="alert"><strong>{restartNotice.title}</strong><span>{restartNotice.body}</span></div>
          : <div className="fo-notice is-info" role="status"><span>{restartNotice.body}</span></div>)}
        <section className="fo-hero" aria-labelledby="focus-title">
          <div className="fo-poki-stage"><Image src="/design/poki-main-planning.webp" alt="체크리스트를 든 포키" width={220} height={220} priority /></div>
          <div>
            {/* 진행 중인 집중이 있으면 새 목표 대신 그 집중으로 돌아가게 한다(서버는 사용자당 진행 중 세션 1개). */}
            <h1 id="focus-title">{ongoing
              ? <>진행 중인 <span className="fo-hl">집중</span>이 있어요</>
              : <>오늘은 뭐에 <span className="fo-hl">집중</span>할까요?</>}</h1>
            {ongoing && <p className="fo-hero-goal" title={ongoing.goalText}>{ongoing.goalText}</p>}
            <div className="fo-hero-actions">
              <button className="fo-button fo-button-primary fo-goal-button" type="button" onClick={() => router.push(ongoing ? '/session/' : '/todo/')}>
                {ongoing ? '집중 화면으로' : '할 일 고르기'} <span aria-hidden="true">→</span>
              </button>
              {!ongoing && lastPreset && <button className="fo-button fo-button-ghost fo-restart-button" type="button" disabled={restarting} aria-label={`${goalSummary}, ${formatMinutes(lastPreset.minutes)} 바로 다시 시작`} onClick={() => { void quickRestart() }}>
                {restarting ? '시작하는 중…' : <><span aria-hidden="true">↺</span> {formatMinutes(lastPreset.minutes)} 다시 시작</>}
              </button>}
            </div>
          </div>
        </section>
        <div className="fo-dashboard-grid">
          <section className="fo-dashboard-block" aria-labelledby="calendar-title">
            {today && month && <Calendar today={today} target={month} view={calendar} pending={monthPending} refreshing={monthRefreshing} skeleton={calendarSkeleton} showSkeleton={showCalendarSkeleton}
              onMove={(delta) => setMonth(new Date(month.getFullYear(), month.getMonth() + delta, 1))}
              onRetry={() => { void loadMonth(month, today) }} />}
          </section>
          <section className="fo-dashboard-block" aria-labelledby="recent-title">
            <RecentGoals view={recent} skeleton={recentSkeleton} showSkeleton={showRecentSkeleton} onRetry={() => {
              if (!today || !month) return
              // 지난 목표는 이번 달 달력에서 만든다. 다른 달을 보고 있으면 이번 달로 돌아온다.
              if (monthKey(month) === monthKey(today)) void loadMonth(month, today)
              else setMonth(new Date(today.getFullYear(), today.getMonth(), 1))
            }} />
          </section>
        </div>
      </div>
    </div>
    <ServiceGuideModal open={guideOpen} onClose={closeGuide} />
  </main>
}
