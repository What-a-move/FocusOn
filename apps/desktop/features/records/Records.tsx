'use client'

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { dashboardApi, dayKey, monthKey, type DailySession } from '../../shared/api/dashboard-api'
import type { DailyFlow, DailyReport } from '../../electron/shared/report-contract.cjs'
import { apportionFlowMinutes, formatFlowMinutes } from '../../electron/shared/report-timeline'
import { LoadError, SettingsShell } from '../../shared/ui/SettingsShell'
import { Skel, SkelPack } from '../../shared/ui/Skeleton'
import { BodyRegion, useBodyPending } from '../../shared/ui/BodyGate'
import { useSkeletonGate } from '../../shared/hooks/useSkeletonGate'
import { REFRESH_NOTE_MS } from '../../shared/lib/skeleton-gate'
import type { PatternRange } from '../../electron/shared/report-patterns.cjs'
import { RecordPatterns } from './RecordPatterns'
import './records.css'

// 디자인 원본: FocusOn-design/records.html. 시안의 `기록 시안 보기`·`예시` 태그, 하루 흐름 막대, 회차 `n회 연장`은
// 미리보기 요소이거나 일간 리포트 응답에 없는 값이라 넣지 않는다(records-PLAN.md).
type Load<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; code: string }

const TABS = [{ id: 'daily', label: '날짜별' }, { id: 'pattern', label: '패턴' }] as const
type Tab = typeof TABS[number]['id']

const WEEKDAYS = '월화수목금토일'
const fromKey = (key: string) => new Date(`${key}T12:00:00`)
const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12)
const weekStart = (key: string) => { const date = fromKey(key); return addDays(date, -((date.getDay() + 6) % 7)) }
const isDayKey = (value: string | null): value is string => !!value && /^\d{4}-\d{2}-\d{2}$/u.test(value) && dayKey(fromKey(value)) === value
const minutesText = (minutes: number) => minutes >= 60 ? `${Math.floor(minutes / 60)}시간${minutes % 60 ? ` ${minutes % 60}분` : ''}` : `${minutes}분`
const clock = new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false })
const longDate = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' })
const shortDate = (date: Date) => `${date.getMonth() + 1}월 ${date.getDate()}일`

/** 집중 기록: 고른 날이 속한 주(월~일)의 하루별 집중 시간과, 고른 날의 회차 목록. */
export function Records() {
  const [tab, setTab] = useState<Tab>('daily')
  const [focusedTab, setFocusedTab] = useState<Tab | null>(null)
  const [range, setRange] = useState<PatternRange>(30)
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({})
  const [today, setToday] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  // 기록 있음(서버 hasStudyActivity)인 날만 분으로 담는다.
  const [week, setWeek] = useState<Load<Record<string, number>>>({ status: 'loading' })
  const [day, setDay] = useState<Load<DailyReport>>({ status: 'loading' })
  // 다른 날짜를 불러오는 동안은 이전 날짜 기록을 그 날짜 제목과 함께 그대로 둔다.
  const [dayPending, setDayPending] = useState(false)
  // 날짜 기록·주간 막대 준비는 날짜별 탭일 때만 이동 문을 붙잡는다(패턴 탭은 이 요청을 시작하지 않는다).
  const daily = tab === 'daily'
  const showSkeleton = useSkeletonGate(daily && day.status === 'loading')
  const dayLoading = day.status === 'loading' || (showSkeleton && day.status === 'ready')
  const slowDay = useSkeletonGate(daily && dayPending, REFRESH_NOTE_MS, 0)
  // 주간 막대도 이동 문이 열리기 전에 준비돼야 한다(날짜 기록은 위 게이트가 알린다).
  useBodyPending(daily && week.status === 'loading')
  const weekRequest = useRef(0)
  const dayRequest = useRef(0)
  const shownWeek = useRef('')

  useEffect(() => {
    // 정적 빌드라 주소의 ?date= 값은 화면이 열린 뒤 읽는다. 잘못됐거나 미래면 오늘이다.
    const now = dayKey(new Date())
    const params = new URLSearchParams(window.location.search)
    const requested = params.get('date')
    queueMicrotask(() => {
      setToday(now)
      setSelected(isDayKey(requested) && requested <= now ? requested : now)
      if (params.get('tab') === 'pattern') setTab('pattern')
      if (params.get('range') === '7') setRange(7)
    })
  }, [])

  const loadWeek = useCallback(async (startKey: string) => {
    const id = ++weekRequest.current
    setWeek({ status: 'loading' })
    const start = fromKey(startKey)
    // 한 주가 두 달에 걸치면 두 달을 모두 부른다.
    const months = [...new Set([monthKey(start), monthKey(addDays(start, 6))])]
    const results = await Promise.all(months.map((month) => dashboardApi.getCalendar(month)))
    if (id !== weekRequest.current) return
    const failed = results.find((result) => !result.success)
    if (failed && !failed.success) { setWeek({ status: 'error', code: failed.error.code }); return }
    const minutes: Record<string, number> = {}
    for (const result of results) if (result.success) for (const item of result.data.days) if (item.hasStudyActivity) minutes[item.date] = Math.floor(item.totalActiveMs / 60000)
    setWeek({ status: 'ready', data: minutes })
  }, [])

  const loadDay = useCallback(async (key: string) => {
    const id = ++dayRequest.current
    setDay((previous) => previous.status === 'ready' ? previous : { status: 'loading' })
    setDayPending(true)
    const result = await dashboardApi.getDaily(key)
    if (id !== dayRequest.current) return
    setDayPending(false)
    setDay(result.success
      ? { status: 'ready', data: { ...result.data, sessions: [...result.data.sessions].sort((a, b) => a.startedAt.localeCompare(b.startedAt)) } }
      : { status: 'error', code: result.error.code })
  }, [])

  useEffect(() => {
    if (!selected) return
    const params = new URLSearchParams({ date: selected })
    if (tab === 'pattern') {
      params.set('tab', tab)
      params.set('range', String(range))
    }
    window.history.replaceState(null, '', `?${params}`)
  }, [selected, tab, range])

  useEffect(() => {
    if (!selected || tab !== 'daily') return
    const startKey = dayKey(weekStart(selected))
    // 같은 주 안에서 날짜만 바꾸면 주간 막대는 다시 부르지 않는다.
    queueMicrotask(() => {
      if (shownWeek.current !== startKey) { shownWeek.current = startKey; void loadWeek(startKey) }
      void loadDay(selected)
    })
  }, [selected, tab, loadWeek, loadDay])

  if (!today || !selected) return <SettingsShell active="records"><div className="fo-records" aria-busy="true" /></SettingsShell>

  const start = weekStart(selected)
  const end = addDays(start, 6)
  const days = Array.from({ length: 7 }, (_, index) => {
    const key = dayKey(addDays(start, index))
    return { key, index, minutes: week.status === 'ready' ? week.data[key] ?? 0 : 0 }
  })
  const scale = Math.max(60, ...days.map((item) => item.minutes))
  const weekSum = days.reduce((sum, item) => sum + item.minutes, 0)
  const error = week.status === 'error' ? week : day.status === 'error' ? day : null
  const pick = (key: string) => setSelected(key > today ? today : key)
  const shift = (delta: number) => pick(dayKey(addDays(fromKey(selected), delta)))
  const retry = () => { shownWeek.current = dayKey(start); void loadWeek(dayKey(start)); void loadDay(selected) }

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === 'Home' ? TABS[0] : event.key === 'End' ? TABS[1]
      : event.key === 'ArrowLeft' || event.key === 'ArrowRight' ? TABS[1 - index] : null
    if (!next) return
    event.preventDefault()
    tabRefs.current[next.id]?.focus()
  }

  return <SettingsShell active="records">
    <div className={`fo-records${tab === 'pattern' ? ' is-pattern' : ''}`}>
      <header className="fo-records-head">
        <div className="fo-records-title">
          <h1>집중 기록</h1>
          <div className="fo-records-tabs" role="tablist" aria-label="집중 기록 보기"
            onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocusedTab(null) }}>
            {TABS.map(({ id, label }, index) => <button key={id} id={`records-tab-${id}`} type="button" role="tab"
              aria-selected={tab === id} tabIndex={(focusedTab ?? tab) === id ? 0 : -1}
              ref={(element) => { tabRefs.current[id] = element }}
              onFocus={() => setFocusedTab(id)} onClick={() => setTab(id)} onKeyDown={(event) => onTabKey(event, index)}>
              {label}
            </button>)}
          </div>
        </div>
        {tab === 'daily' && <div className="fo-records-tools">
          <button className="fo-icon-tool" type="button" aria-label="이전 주" onClick={() => shift(-7)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
          <span className="fo-week-range" aria-live="polite">{shortDate(start)} – {start.getMonth() === end.getMonth() ? `${end.getDate()}일` : shortDate(end)}</span>
          <button className="fo-icon-tool" type="button" aria-label="다음 주" onClick={() => shift(7)} disabled={dayKey(addDays(start, 7)) > today}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg></button>
          <DatePicker selected={selected} today={today} onPick={pick} />
          <button className="fo-text-tool" type="button" onClick={() => pick(today)} disabled={selected === today}>오늘</button>
        </div>}
      </header>

      <BodyRegion label="집중 기록을 불러오고 있어요.">
        <div role="tabpanel" aria-labelledby="records-tab-daily" hidden={tab !== 'daily'}>
          {/* 불러오지 못하면 빈 막대 자리를 남기지 않고 아래 오류 안내만 둔다. */}
          {week.status !== 'error' && <div className="fo-week-wrap">
            {/* 불러오는 중·실패면 합계를 비워 둔다. 자리는 남겨 막대 위치가 흔들리지 않게 한다. */}
            <div className="fo-week-total">{week.status === 'ready' && <>
              <span>{dayKey(start) === dayKey(weekStart(today)) ? '이번 주' : '이 주'}</span>
              <strong>{minutesText(weekSum)}</strong>
              {weekSum > 0 && <em>{days.filter((item) => item.minutes).length}일 집중</em>}
            </>}</div>
            <div className="fo-week" role="group" aria-label="주간 날짜">
              {days.map(({ key, index, minutes }) => <button
                className={`fo-day${key === today ? ' is-today' : ''}${minutes ? ' has-record' : ''}`}
                type="button" key={key} disabled={key > today} aria-pressed={key === selected} onClick={() => pick(key)}
                aria-label={`${shortDate(fromKey(key))}${minutes ? `, ${minutesText(minutes)} 집중` : ''}`}>
                <span className="fo-bar-area">
                  <span className="fo-bar-val">{minutes ? minutesText(minutes) : ''}</span>
                  <span className="fo-bar" style={{ height: minutes ? `calc(${(minutes / scale) * 100}% - 18px)` : undefined}} />
                </span>
                <span className="fo-day-name">{key === today ? '오늘' : WEEKDAYS[index]}</span>
                <span className="fo-day-num">{fromKey(key).getDate()}</span>
              </button>)}
            </div>
          </div>}

          {week.status === 'error' ? (daily ? <LoadError code={week.code} what="기록을" onRetry={retry} /> : null) : <section className="fo-day-section" aria-label={`${longDate.format(fromKey(day.status === 'ready' ? day.data.date : selected))} 기록`}>
            {error ? (daily ? <LoadError code={error.code} what="기록을" onRetry={retry} /> : null)
              : dayLoading ? <SkelPack show={showSkeleton} text="기록을 불러오고 있어요.">
                <div className="fo-records-skeleton" aria-hidden="true"><Skel w={180} h={44} />{[0, 1, 2].map((key) => <Skel key={key} w="100%" h={56} />)}</div>
              </SkelPack>
              : day.status === 'ready' && <><DayRecords date={day.data.date} today={today} report={day.data} />{slowDay && <p className="fo-refresh-note" role="status">{longDate.format(fromKey(selected))} 기록을 불러오고 있어요.</p>}</>}
          </section>}
        </div>
        <div role="tabpanel" aria-labelledby="records-tab-pattern" hidden={tab !== 'pattern'}>
          {tab === 'pattern' && <RecordPatterns range={range} onRange={setRange} />}
        </div>
      </BodyRegion>
    </div>
  </SettingsShell>
}

function DayRecords({ date, today, report }: { date: string; today: string; report: DailyReport }) {
  // [주의] 하루 총합은 서버가 종료 확정 세션만으로 계산한 값을 쓴다. 진행 중 회차의 현재 시간은 목록에만 보인다(리포트 설계서 2.2).
  const { sessions } = report
  const total = Math.floor(report.totalActiveMs / 60000)
  return <div className="fo-swap" key={date}>
    <div className="fo-day-summary">
      <span className="fo-day-date">{longDate.format(fromKey(date))}{date === today ? ' · 오늘' : ''}</span>
      <span className="fo-day-time" aria-label="이날 집중한 시간">
        {total >= 60 ? <><b>{Math.floor(total / 60)}</b><small>시간</small><b>{total % 60}</b><small>분</small></> : <><b>{total}</b><small>분</small></>}
      </span>
      <span className="fo-day-count">{sessions.filter((item) => item.endedAt).length}회</span>
    </div>
    {report.flow && <DayFlow flow={report.flow} />}
    {sessions.length === 0 ? <div className="fo-records-empty">
      <Image src="/design/poki-looking.webp" alt="두리번거리는 포키" width={240} height={240} />
      <h2>이날은 기록이 없어요</h2>
      <Link className="fo-button fo-button-primary" href="/todo/">집중 시작하기</Link>
    </div> : <ol className="fo-timeline" aria-label="이날의 집중 회차">
      {sessions.map((item) => {
        const minutes = Math.floor(item.activeMs / 60000)
        // 끝나지 않은 회차는 결과가 없으니 집중 화면으로 보낸다.
        return <li key={item.sessionId}>
          <span className="fo-clock">{clock.format(new Date(item.startedAt))}</span>
          <span className="fo-dot" />
          <Link className="fo-entry" href={item.endedAt ? `/session-result/?session=${encodeURIComponent(item.sessionId)}` : '/session/'}
            aria-label={`${item.goal}, ${minutes}분 집중, ${item.endedAt ? '회차 리포트 보기' : '진행 중인 집중 보기'}`}>
            <span className="fo-entry-main">
              <span className="fo-entry-goal" title={item.goal}>{item.goal}</span>
              <span className="fo-entry-sub">{item.endedAt ? `~ ${clock.format(new Date(item.endedAt))}` : '진행 중'}</span>
            </span>
            <span className="fo-entry-time">{minutes}분</span>
            <span className="fo-entry-arrow" aria-hidden="true">›</span>
          </Link>
        </li>
      })}
    </ol>}
  </div>
}

const FLOW_PARTS = [
  ['relatedMs', '목표 활동'],
  ['unrelatedMs', '다른 활동'],
  ['uncertainMs', '판단 보류'],
  ['unavailableMs', '분석 제외'],
] as const

function DayFlow({ flow }: { flow: DailyFlow }) {
  const flowMinutes = apportionFlowMinutes(FLOW_PARTS.map(([key]) => [key, flow[key]] as const))
  return <section className="fo-day-flow" aria-labelledby="day-flow-heading">
    <h2 id="day-flow-heading">하루 활동 흐름</h2>
    <div className="fo-day-flow-track" aria-hidden="true">{FLOW_PARTS.map(([key]) =>
      flow[key] > 0 && <span key={key} data-part={key} style={{ flexGrow: flow[key] }} />,
    )}</div>
    <ul>{FLOW_PARTS.map(([key, label]) => <li key={key}>
      <i data-part={key} aria-hidden="true" />{label} <b>{formatFlowMinutes(flow[key], flowMinutes.get(key) ?? 0)}</b>
    </li>)}</ul>
  </section>
}

/** 날짜 고르기 팝업(시안 records.html). 월요일 시작, 기록 있는 날 점, 미래 날짜 막음, 바깥 클릭·Esc로 닫힘. */
function DatePicker({ selected, today, onPick }: { selected: string; today: string; onPick: (key: string) => void }) {
  const [month, setMonth] = useState<Date | null>(null)
  const [studied, setStudied] = useState<Set<string>>(new Set())
  const root = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const open = month !== null
  const close = useCallback((focus: boolean) => { setMonth(null); if (focus) button.current?.focus() }, [])

  useEffect(() => {
    if (!open) return
    const onClick = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) close(false) }
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') close(true) }
    document.addEventListener('click', onClick)
    document.addEventListener('keydown', onKey)
    root.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
    return () => { document.removeEventListener('click', onClick); document.removeEventListener('keydown', onKey) }
  }, [open, close])

  useEffect(() => {
    if (!month) return
    let live = true
    // 기록 점은 꾸밈이라 불러오지 못하면 점 없이 둔다.
    void dashboardApi.getCalendar(monthKey(month)).then((result) => {
      if (live) setStudied(new Set(result.success ? result.data.days.filter((item) => item.hasStudyActivity).map((item) => item.date) : []))
    })
    return () => { live = false }
  }, [month])

  const now = fromKey(today)
  const y = month?.getFullYear() ?? 0
  const m = month?.getMonth() ?? 0
  return <span className="fo-date-picker" ref={root}>
    <button className="fo-icon-tool" type="button" ref={button} aria-label="날짜 고르기" aria-haspopup="dialog" aria-expanded={open}
      onClick={() => { const date = fromKey(selected); setMonth(open ? null : new Date(date.getFullYear(), date.getMonth(), 1, 12)) }}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>
    </button>
    {month && <div className="fo-dp" role="dialog" aria-label="날짜 고르기">
      <div className="fo-dp-head">
        <b>{y}년 {m + 1}월</b>
        <div>
          <button className="fo-icon-tool" type="button" aria-label="이전 달" onClick={() => setMonth(new Date(y, m - 1, 1, 12))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
          <button className="fo-icon-tool" type="button" aria-label="다음 달" disabled={y === now.getFullYear() && m === now.getMonth()} onClick={() => setMonth(new Date(y, m + 1, 1, 12))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg></button>
        </div>
      </div>
      <div className="fo-dp-grid">
        {[...WEEKDAYS].map((name) => <span className="fo-dp-wd" key={name}>{name}</span>)}
        {Array.from({ length: (new Date(y, m, 1).getDay() + 6) % 7 }, (_, index) => <span key={`blank-${index}`} />)}
        {Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, index) => {
          const key = dayKey(new Date(y, m, index + 1, 12))
          return <button key={key} type="button" className={`fo-dp-day${key === today ? ' is-today' : ''}${studied.has(key) ? ' has-record' : ''}`}
            aria-pressed={key === selected} disabled={key > today} aria-label={`${m + 1}월 ${index + 1}일${studied.has(key) ? ', 기록 있음' : ''}`}
            onClick={() => { onPick(key); close(true) }}>{index + 1}</button>
        })}
      </div>
    </div>}
  </span>
}
