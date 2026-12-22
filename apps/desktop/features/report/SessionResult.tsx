'use client'

import { useCallback, useEffect, useState, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ENDED_GOALS_KEY } from '../../shared/api/goal-api'
import type { SessionGoal } from '../../electron/shared/session-contract.cjs'
import { reportRendererWarning } from '../../shared/lib/renderer-warning'
import { PostSessionWrapUp } from './PostSessionWrapUp'
import { ReportBridge } from '../../shared/ui/ReportBridge'
import { canReveal, REVEAL_MAX_MS, REVEAL_MIN_MS, type RevealPhase } from './report-reveal'
import { sessionResultApi, type SessionPause, type SessionSummary } from '../../shared/api/session-result-api'
import { apportionFlowMinutes, buildDisplayFlow, flowOf, pauseRecord, projectTimeline, type DisplayRelation, type DisplaySegment } from '../../electron/shared/report-timeline'
import { LoadError, SettingsShell } from '../../shared/ui/SettingsShell'
import { SkelPack } from '../../shared/ui/Skeleton'
import { useSkeletonGate } from '../../shared/hooks/useSkeletonGate'
import { wholeMinutes } from '../../shared/lib/minutes'
import '../../shared/styles/session-result.css'

// 디자인 원본: FocusOn-design/redesign/d-rich.html `s-report` (D안).
// 위 요약(포키 말·계획·연장·목표 활동 비율) → 이어진 흐름 띠 → 멈춤·알림 한 줄. 카드 없이 띠가 주인공이다.

const timeFormat = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' })
const AUTO_PAUSE_LABEL: Record<string, string> = { REQUIRED_PERMISSION: '권한 꺼짐', EXTENSION_UNLINKED: '연결 끊김', APP_RESTART: '앱 재시작', SYSTEM: '시스템' }
const BAND: Record<DisplayRelation, { cls: string; label: string }> = {
  RELATED: { cls: '', label: '목표 활동' },
  UNRELATED: { cls: 'o', label: '다른 활동' },
  UNCERTAIN: { cls: 'u', label: '판단 보류' },
  UNANALYSED: { cls: 'x', label: '분석 제외' },
}
// 타임라인 호버·포커스 팝오버(WCAG 1.4.13): 포인터를 올리거나 포커스·클릭하면 열리고 Esc로 닫는다.
type ActiveTip =
  | { kind: 'seg'; label: string; detail: string; relation: DisplayRelation; at: number }
  | { kind: 'pin'; label: string; detail: string; at: number }

type EndedGoals = { goals: SessionGoal[]; doneIds: string[] }

type View = { kind: 'loading' } | { kind: 'error'; code: string } | { kind: 'ready'; summary: SessionSummary }

// 계획·연장·멈춤 시간은 길이를 그대로 보이는 값이라 반올림, 집중 시간(말풍선·범례·구간)은 내림이다.
const minutes = (ms: number) => Math.round(ms / 60000)
const underMinute = (ms: number) => ms > 0 && ms < 60_000
const floorMin = wholeMinutes
/** 오후 2:10–2:52처럼 오전·오후가 같으면 뒤에서 뺀다. */
function timeRange(startedAt: string, endedAt: string) {
  const from = timeFormat.format(new Date(startedAt))
  const to = timeFormat.format(new Date(endedAt))
  const period = from.split(' ')[0]
  return `${from}–${to.startsWith(`${period} `) ? to.slice(period.length + 1) : to}`
}

/** D17·D18 집중 리포트. 점수 없이 시간·흐름·멈춤을 한 화면에 보여 준다. */
export function SessionResult() {
  // 첫 렌더부터 진입 경로를 알아야 빈 화면 없이 바로 이어 그린다.
  const params = useSearchParams()
  const id = params.get('session')
  const fromSession = params.get('from') === 'session'
  const showRetro = params.get('retro') === '1'
  const [endedGoals] = useState<EndedGoals>(() => fromSession && id ? readEndedGoals(id) : { goals: [], doneIds: [] })
  const [view, setView] = useState<View>(id ? { kind: 'loading' } : { kind: 'error', code: 'NOT_FOUND' })
  const showSkeleton = useSkeletonGate(view.kind === 'loading')
  const { pauses, retryPauses } = useReportPauses(id)
  const [phase, setPhase] = useState<RevealPhase>('hold')
  // 한 번 연 리포트는 흐름을 다시 불러와도 포키 화면으로 돌아가지 않는다.
  const [revealed, setRevealed] = useState(!fromSession)
  if (!revealed && canReveal(view.kind === 'ready', pauses !== null, phase)) setRevealed(true)

  const load = useCallback(async (sessionId: string) => {
    const result = await sessionResultApi.getSummary(sessionId)
    setView(result.success ? { kind: 'ready', summary: result.data } : { kind: 'error', code: result.error.code === 'SESSION_NOT_FOUND' ? 'NOT_FOUND' : result.error.code })
  }, [])

  useEffect(() => {
    let active = true
    queueMicrotask(() => { if (active && id) void load(id) })
    return () => { active = false }
  }, [id, load])

  useEffect(() => {
    const open = window.setTimeout(() => setPhase('open'), REVEAL_MIN_MS)
    const late = window.setTimeout(() => setPhase('late'), REVEAL_MAX_MS)
    return () => { window.clearTimeout(open); window.clearTimeout(late) }
  }, [])

  if (!revealed && view.kind !== 'error') return <ReportBridge abandoned={params.get('ended') === 'abandoned'} />

  const report = <div className={`fo-report${fromSession ? ' is-bridged' : ''}`} aria-busy={view.kind === 'loading'}>
    {view.kind === 'error'
      ? view.code === 'NOT_FOUND'
        ? <div className="fo-report-missing" role="alert">
          <Image src="/design/poki-looking.webp" alt="" width={160} height={160} />
          <strong>기록을 찾을 수 없어요.</strong>
          <span>집중 기록에서 다시 열어 주세요.</span>
          <Link className="fo-button fo-button-ghost" href="/records/">집중 기록으로</Link>
        </div>
        : <div className="fo-report-error">
          <LoadError code={view.code} what="집중 리포트를" onRetry={() => { if (!id) return; setView({ kind: 'loading' }); void load(id) }} />
          {fromSession && <Link className="fo-text-button" href="/records/">기록으로</Link>}
        </div>
      : view.kind === 'loading' || showSkeleton
        ? <Skeleton canExit={fromSession} show={showSkeleton} />
        : <ReportBody summary={view.summary} fromSession={fromSession} showRetro={showRetro} endedGoals={endedGoals} pauses={pauses} retryPauses={retryPauses} />}
  </div>

  return fromSession
    ? <main className="fo-settings fo-report-standalone">{report}</main>
    : <SettingsShell active="records">{report}</SettingsShell>
}

/** 회차 시작부터 일시정지를 뺀 집중 시간 축 위의 위치(ms). */
function activeOffset(at: number, start: number, pauses: SessionPause[], endedAt: number, waits: readonly { startedAt: string; endedAt: string }[] = []) {
  // 일시정지와 목표 도달 뒤 대기는 모두 집중 시간이 아니다(projectTimeline과 같다).
  const gaps = [
    ...pauses.map(({ pausedAt, resumedAt }) => ({ from: Date.parse(pausedAt), to: resumedAt ? Date.parse(resumedAt) : endedAt })),
    ...waits.map((wait) => ({ from: Date.parse(wait.startedAt), to: Date.parse(wait.endedAt) })),
  ].filter(({ from, to }) => Number.isFinite(from) && Number.isFinite(to)).sort((a, b) => a.from - b.from)
  let paused = 0
  let covered = start
  for (const { from, to } of gaps) {
    if (from >= at) break
    const lo = Math.max(from, covered)
    const hi = Math.min(at, to)
    if (hi > lo) paused += hi - lo
    covered = Math.max(covered, to)
  }
  return Math.max(0, at - start - paused)
}

/** 세션이 끝난 순간 저장해 둔 할 일을 읽는다. 다른 세션 것이거나 깨졌으면 비운다. */
function readEndedGoals(sessionId: string): EndedGoals {
  const empty: EndedGoals = { goals: [], doneIds: [] }
  try {
    const record = JSON.parse(sessionStorage.getItem(ENDED_GOALS_KEY) ?? 'null') as { sessionId?: unknown; goals?: unknown; doneIds?: unknown } | null
    if (record?.sessionId !== sessionId || !Array.isArray(record.goals)) return empty
    const goals = record.goals.filter((goal): goal is SessionGoal => !!goal && typeof goal.goalId === 'string'
      && typeof goal.goalText === 'string' && !!goal.goalText.trim()).slice(0, 3)
    const doneIds = Array.isArray(record.doneIds) ? record.doneIds : []
    return { goals, doneIds: goals.filter(({ goalId }) => doneIds.includes(goalId)).map(({ goalId }) => goalId) }
  } catch {
    reportRendererWarning('SESSION_REPORT_STORAGE_FAILED')
    return empty
  }
}

function rememberGoalStatus(sessionId: string, goalId: string, completed: boolean): void {
  const { goals, doneIds } = readEndedGoals(sessionId)
  if (!goals.some((goal) => goal.goalId === goalId)) return
  const next = doneIds.filter((id) => id !== goalId)
  if (completed) next.push(goalId)
  try {
    sessionStorage.setItem(ENDED_GOALS_KEY, JSON.stringify({ sessionId, goals, doneIds: next }))
  } catch {
    reportRendererWarning('SESSION_REPORT_STORAGE_FAILED')
  }
}

function clearEndedGoals(): void {
  try {
    sessionStorage.removeItem(ENDED_GOALS_KEY)
  } catch {
    reportRendererWarning('SESSION_REPORT_STORAGE_FAILED')
  }
}

function ReportBody({ summary, fromSession, showRetro, endedGoals, pauses, retryPauses }: { summary: SessionSummary; fromSession: boolean; showRetro: boolean; endedGoals: EndedGoals } & ReturnType<typeof useReportPauses>) {
  const [activeTip, setActiveTip] = useState<ActiveTip | null>(null)

  const abandoned = summary.status === 'ABANDONED'
  const timeline = Array.isArray(pauses) ? projectTimeline(summary, pauses) : null
  const flow = flowOf(summary, timeline)
  const { analysed, legend, segments: bandParts } = buildDisplayFlow(flow, timeline)
  const totalMin = floorMin(summary.accumulatedActiveMs)
  // 말풍선·범례는 같은 내림 규칙을 쓴다. 목표 활동은 전체 활동의 일부라 내림해도 전체 분을 넘지 않는다.
  const legendMinutes = apportionFlowMinutes(legend)
  const relatedMin = analysed && flow ? Math.min(totalMin, legendMinutes.get('RELATED') ?? 0) : 0
  const relatedShort = analysed && flow !== null && underMinute(flow.related)
  const said = abandoned ? '집중이 자동으로 끝났어' : analysed && totalMin > 0 && (relatedMin > 0 || relatedShort)
    ? <>{totalMin}분 중 <span className="num">{relatedShort ? '1분 미만' : `${relatedMin}분`}</span>, 할 일에 집중했어!</>
    : `${totalMin > 0 ? `${totalMin}분` : '잠깐'} 동안 집중했어!`
  const goals = summary.goalFocusTimes?.length ? summary.goalFocusTimes.map(({ goalTextSnapshot }) => goalTextSnapshot) : [summary.goalText]
  const planned = summary.targetDurationMs - (summary.extendedDurationMs ?? 0)

  // 멈춤: 서버 요약에 값이 없으면 일시정지 목록으로 센다(목록을 못 받으면 '기록 없음').
  const counted = Array.isArray(pauses) ? pauseRecord(pauses, summary.endedAt) : null
  const pauseCount = summary.pauseCount ?? counted?.pauseCount ?? null
  const totalPausedMs = summary.pauseCount !== null ? summary.totalPausedMs : counted?.totalPausedMs ?? null
  const autoPauseCount = summary.autoPauseCount ?? counted?.autoPauseCount ?? null
  const autoPauseReasons = summary.autoPauseCount !== null ? summary.autoPauseReasons : counted?.autoReasons ?? []
  const called = summary.interventionStats ? summary.interventionStats.offTaskCount : summary.interventionCount

  // 포키가 부른 지점: 딴짓 알림이 간 시각을 집중 시간 축에 올린다.
  const start = summary.startedAt ? Date.parse(summary.startedAt) : NaN
  const end = summary.endedAt ? Date.parse(summary.endedAt) : NaN
  const pins = timeline && Array.isArray(pauses) && Number.isFinite(start) && Number.isFinite(end)
    ? (summary.interventionStats?.history ?? []).filter(({ type }) => type === 'OFF_TASK').map(({ interventionId, deliveredAt }) => {
      const offset = activeOffset(Date.parse(deliveredAt), start, pauses, end, summary.waitingIntervals ?? [])
      return { id: interventionId, at: Math.min(1, offset / summary.accumulatedActiveMs), minute: floorMin(offset) }
    }) : []

  const segments = buildTimelineSegments(bandParts, timeline !== null)
  // 팝오버는 마우스·키보드가 트랙 안에 있는 동안만 둔다. 트랙 밖으로 나가거나 Esc를 누르면 닫는다.
  const openTip = (tip: ActiveTip) => setActiveTip((current) => current && current.kind === tip.kind && current.at === tip.at && current.detail === tip.detail ? current : tip)
  const leaveTrack = (event: FocusEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setActiveTip(null)
  }
  const escapeTrack = (event: KeyboardEvent<HTMLDivElement>) => { if (event.key === 'Escape' && activeTip) { event.stopPropagation(); setActiveTip(null) } }

  return <>
    <div className="fo-report-page">
      <div className="fo-report-top">
        <div className="fo-report-hero">
          <Image src={abandoned ? '/design/poki-thinking.webp' : '/design/poki-celebrate.webp'} alt="" width={172} height={172} priority decoding={fromSession ? 'sync' : 'async'} />
          <div>
            <p className="fo-report-bubble"><span className="fo-report-said">{said}</span></p>
            <span className="fo-report-sub">
              <span title={goals.join('\n')}>{goals.join(' · ')}</span>
              {summary.startedAt && summary.endedAt && <span className="num">{timeRange(summary.startedAt, summary.endedAt)}</span>}
            </span>
            {abandoned && <p className="fo-report-note">연결이 3분 넘게 끊겨 마지막으로 확인한 시간까지 기록했어요.</p>}
          </div>
        </div>
        <dl className="fo-report-kpis num">
          <div><dt>계획</dt><dd>{minutes(planned)}<small>분</small></dd></div>
          <div><dt>연장</dt><dd>{summary.extensionCount === null ? <span className="is-empty">–</span> : summary.extensionCount === 0 ? '없음' : <>{summary.extensionCount}<small>번</small> {minutes(summary.extendedDurationMs ?? 0)}<small>분</small></>}</dd></div>
          <div><dt>목표 활동 비율</dt><dd>{flow?.rate == null ? <span className="is-empty">–</span> : <>{flow.rate}<small>%</small></>}</dd></div>
        </dl>
      </div>

      <section className="fo-report-flow" aria-labelledby="flow-title">
        <h2 id="flow-title">이번 시간의 흐름</h2>
        {!analysed ? <p className="fo-report-empty">화면을 분석하지 못해 흐름은 그리지 않았어요.</p>
          : pauses === 'error' ? <div className="fo-report-fail" role="alert">
            <span><strong>집중 흐름을 그리지 못했어요.</strong> 일시정지 구간을 불러오지 못했어요.</span>
            <button className="fo-text-button" type="button" onClick={retryPauses}>다시 시도</button>
          </div>
          : <>
            <div className="fo-report-track" onMouseLeave={leaveTrack} onBlur={leaveTrack} onKeyDown={escapeTrack}>
              <div className="fo-report-pins" aria-hidden={pins.length > 0 ? undefined : 'true'}>
                {pins.map(({ id, at, minute }) => {
                  const tip: ActiveTip = { kind: 'pin', label: '포키 알림', detail: `${minute}분째 · 포키 알림`, at }
                  return <button key={id} type="button" className="face" style={{ '--at': at } as CSSProperties} aria-label={`${minute}분째 포키 알림`}
                    onMouseEnter={() => openTip(tip)} onFocus={() => openTip(tip)} onClick={() => openTip(tip)} />
                })}
              </div>
              {pauses === null ? <div className="fo-report-band is-loading" />
                : <div className="fo-report-band" role="group" aria-label="이번 시간 활동 흐름 막대">
                  {segments.map(({ relation, ms, at, label, detail }, index) => {
                    const tip: ActiveTip = { kind: 'seg', label, detail, relation, at }
                    return <button key={index} type="button" className={BAND[relation].cls} style={{ '--m': ms } as CSSProperties} aria-label={`${label}, ${detail}`}
                      onMouseEnter={() => openTip(tip)} onFocus={() => openTip(tip)} onClick={() => openTip(tip)} />
                  })}
                </div>}
              {activeTip && <div className="fo-timeline-popover" role="tooltip" style={{ left: `${Math.min(0.88, Math.max(0.12, activeTip.at)) * 100}%` }}>
                {activeTip.kind === 'pin'
                  ? <i className="fo-tip-swatch is-poki" aria-hidden="true" />
                  : <i className={`fo-tip-swatch ${BAND[activeTip.relation].cls}`} aria-hidden="true" />}
                <span>{activeTip.kind === 'seg' && <b>{activeTip.label}</b>}<span className="num">{activeTip.detail}</span></span>
              </div>}
            </div>
            <ul className="fo-report-legend num">
              {legend.map(([relation, ms]) => <li key={relation}><span><i className={BAND[relation].cls} aria-hidden="true" />{BAND[relation].label}</span><b>{underMinute(ms) ? <>1<small>분 미만</small></> : <>{legendMinutes.get(relation) ?? 0}<small>분</small></>}</b></li>)}
            </ul>
          </>}
      </section>

      <dl className="fo-report-meta num">
        <div><dt>직접 멈춤</dt><dd>{pauseCount === null ? <span className="is-empty">기록 없음</span> : pauseCount === 0 ? '없음' : <>{pauseCount}<small>번</small>{totalPausedMs !== null && <> {minutes(totalPausedMs)}<small>분</small></>}</>}</dd></div>
        <div><dt>자동 멈춤</dt><dd title={autoPauseReasons.length ? [...new Set(autoPauseReasons.map((reason) => AUTO_PAUSE_LABEL[reason] ?? '시스템'))].join(', ') : undefined}>{autoPauseCount === null ? <span className="is-empty">기록 없음</span> : autoPauseCount === 0 ? '없음' : <>{autoPauseCount}<small>번</small></>}</dd></div>
        <div><dt>포키가 부름</dt><dd>{called === null ? <span className="is-empty">기록 없음</span> : called === 0 ? '없음' : <>{called}<small>번</small></>}</dd></div>
      </dl>
      {fromSession && <PostSessionWrapUp sessionId={summary.sessionId} showRetro={showRetro} goals={endedGoals.goals}
        completedGoalIds={endedGoals.doneIds} onGoalStatus={(goalId, completed) => rememberGoalStatus(summary.sessionId, goalId, completed)} />}
    </div>
    <div className="fo-report-foot">
      <div className="fo-report-foot-inner">
        <Link className="fo-text-button" href={`/notes/?session=${encodeURIComponent(summary.sessionId)}`} onClick={fromSession ? clearEndedGoals : undefined}>학습 노트에서 보기</Link>
        <Link className="fo-button fo-button-primary" href="/records/" onClick={fromSession ? clearEndedGoals : undefined}>기록으로</Link>
      </div>
    </div>
  </>
}

/** 불러오는 동안: 같은 자리에 회색 칸을 둔다(시안 ?st=loading). */
function Skeleton({ canExit, show }: { canExit: boolean; show: boolean }) {
  return <>
    <SkelPack show={show} text="집중 리포트를 불러오고 있어요.">
    <div className="fo-report-page">
      <div className="fo-report-top">
        <div className="fo-report-hero"><Image src="/design/poki-celebrate.webp" alt="" width={172} height={172} priority /><div><p className="fo-report-bubble"><span className="sk">42분 중 31분, 할 일에 집중했어!</span></p><span className="fo-report-sub"><span className="sk">리액트 커스텀 훅 정리하기</span></span></div></div>
        <dl className="fo-report-kpis num">{['계획', '연장', '목표 활동 비율'].map((label) => <div key={label}><dt>{label}</dt><dd><span className="sk">40분</span></dd></div>)}</dl>
      </div>
      <section className="fo-report-flow"><h2>이번 시간의 흐름</h2><div className="fo-report-pins" /><div className="fo-report-band is-loading" /></section>
      <dl className="fo-report-meta num">{['직접 멈춤', '자동 멈춤', '포키가 부름'].map((label) => <div key={label}><dt>{label}</dt><dd><span className="sk">1번</span></dd></div>)}</dl>
    </div>
    </SkelPack>
    {canExit && <div className="fo-report-foot">
      <div className="fo-report-foot-inner">
        <Link className="fo-text-button" href="/records/">기록으로</Link>
      </div>
    </div>}
  </>
}

function buildTimelineSegments(bandParts: DisplaySegment[], hasTimeline: boolean) {
  const totalBandMs = bandParts.reduce((sum, part) => sum + part.ms, 0)
  let cumulativeMs = 0
  const segments: Array<{ relation: DisplayRelation; ms: number; at: number; label: string; detail: string }> = []
  for (const { relation, ms, from, to } of bandParts) {
    const at = totalBandMs > 0 ? (cumulativeMs + ms / 2) / totalBandMs : 0.5
    cumulativeMs += ms
    const label = BAND[relation].label
    const detail = hasTimeline
      ? `${floorMin(from)}–${floorMin(to)}분 · ${underMinute(ms) ? '1분 미만' : `${Math.max(1, floorMin(ms))}분`}`
      : `총 ${underMinute(ms) ? '1분 미만' : `${floorMin(ms)}분`}`
    segments.push({ relation, ms, at, label, detail })
  }
  return segments
}

function useReportPauses(sessionId: string | null) {
  const [pauses, setPauses] = useState<SessionPause[] | 'error' | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!sessionId) return
    let cancelled = false
    void sessionResultApi.getPauses(sessionId).then((result) => {
      if (!cancelled) setPauses(result.success ? result.data : 'error')
    })
    return () => { cancelled = true }
  }, [sessionId, attempt])

  return { pauses, retryPauses: () => { setPauses(null); setAttempt((value) => value + 1) } }
}
