'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { formatMinutes, MAX_MINUTES, MIN_MINUTES, sessionApi, type SessionSnapshot } from '../../shared/api/session-api'
import type { SessionGoal } from '../../electron/shared/session-contract.cjs'
import { AddSessionGoal } from './AddSessionGoal'
import { ReportBridge } from '../../shared/ui/ReportBridge'
import { errorText } from '../../shared/lib/error-text'
import { telemetryEvents } from '../../shared/api/telemetry-api'
import { ENDED_GOALS_KEY } from '../../shared/api/goal-api'
import '../../shared/styles/onboarding-window.css'
import '../../shared/styles/d-flow.css'
import './focus-session.css'

const CIRCUMFERENCE = 2 * Math.PI * 90
const EXTEND_OPTIONS = [10, 25, 50]
const POKI = { excluded: '/design/poki-floating-excluded-v2.webp', focus: '/design/poki-floating-master-v3.webp', paused: '/design/poki-floating-paused-v3.webp', thinking: '/design/poki-thinking.webp', worried: '/design/poki-worried.webp', looking: '/design/poki-looking.webp', timeUp: '/design/poki-time-up.webp' }

function formatClock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(seconds / 3600)
  const mm = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0')
  const ss = String(seconds % 60).padStart(2, '0')
  return hours ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

// 집중 중 안내(FocusOn-design/session-states.html). 포키 말은 반말, 시스템 안내는 해요체. 원인을 모르는 말은 붙이지 않는다.
const NOTICE: Record<NonNullable<SessionSnapshot['notice']>, { title: string; copy?: string; error?: boolean; caption?: string }> = {
  OFFLINE: { title: '인터넷 연결이 끊겼어요.', copy: '집중 시간은 계속 흘러요.', error: true, caption: '오프라인' },
  EXCLUDED_APP: { title: '이 앱은 안 볼게', caption: '분석 제외' },
  EXCLUDED_SITE: { title: '이 사이트는 안 볼게', caption: '분석 제외' },
  CHROME_PROTECTED: { title: '이 Chrome 화면은 분석하지 않을게', caption: '분석 보호' },
  PRIVACY: { title: '민감한 화면이라 안 볼게', caption: '개인정보 보호' },
  CAMERA_OFF: { title: '카메라 분석만 멈췄어요.', copy: '화면 분석은 그대로예요.', error: true },
}

function sessionErrorText(code: string): string {
  switch (code) {
    case 'LOCAL_RESTART_PAUSE_UNSYNCED': return '멈춘 상태를 서버에 알리지 못했어요. 연결을 확인한 뒤 ‘이어\u00a0하기’를 눌러 주세요.'
    case 'LOCAL_SCREEN_PERMISSION_REVOKED': return '화면 기록이 꺼져 있어요. 켠 뒤 앱을 다시 열어 주세요.'
    case 'LOCAL_NOTIFICATION_NOT_CONFIRMED': return '알림이 보이는지 확인이 필요해요. 세션 설정에서 시험 알림을 확인한 뒤 다시 눌러 주세요.'
    case 'SESSION_START_REQUIREMENT_MISSING': return '화면 기록 권한과 Chrome 확장 연결을 확인한 뒤 다시 눌러 주세요.'
    case 'SESSION_VERSION_CONFLICT': return '다른 곳에서 상태가 바뀌어 최신 상태로 맞췄어요. 확인한 뒤 다시 눌러 주세요.'
    default: return errorText({ code })
  }
}

/** 집중 화면 (FocusOn-design/redesign/d-rich.html?s=session, D안). 시간은 Main SessionRuntime이 센 값만 그린다. */
export function FocusSession() {
  const router = useRouter()
  // [주의] Main이 보낸 누적 시간에, 받은 뒤 흐른 시간만 더한다(화면용). 확정값은 언제나 Main의 값이다.
  const [view, setView] = useState<{ snapshot: SessionSnapshot | null | undefined; receivedAt: number }>({ snapshot: undefined, receivedAt: 0 })
  const snapshot = view.snapshot
  const [loadError, setLoadError] = useState(false)
  const retrospectiveEnabled = useRef(false)
  const [now, setNow] = useState(0)
  const [dialog, setDialog] = useState<'finish' | 'timeup' | 'extend' | 'add-goal' | null>(null)
  const [custom, setCustom] = useState('')
  const [customError, setCustomError] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [toast, setToast] = useState<string | null>(null)
  // 끝내기가 실패한 뒤의 안내(session-states.html `종료 실패`). 다시 누르거나 대화상자를 바꾸면 지운다.
  const [endFailed, setEndFailed] = useState(false)
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2000)
    return () => window.clearTimeout(timer)
  }, [toast])
  const goals = snapshot?.goals ?? []
  const addGoalSubmitting = useRef(false)
  const [screenOpened, setScreenOpened] = useState(false)

  // 화면 기록은 켜도 앱을 다시 켜야 반영된다. 다시 켜면 세션은 멈춘 채로 이어받는다.
  async function fixScreenPermission() {
    const permissions = window.focusOn?.permissions
    if (!permissions) return
    if (!screenOpened) { await permissions.openScreenSettings(); setScreenOpened(true); return }
    const status = await permissions.getScreenStatus()
    if (!(status.success && status.data.status === 'granted')) await permissions.relaunch()
  }

  const apply = (next: SessionSnapshot | null) => { if (next) telemetryEvents.focusShown(); const at = performance.now(); setView({ snapshot: next, receivedAt: at }); setNow(at) }

  useEffect(() => {
    const unsubscribeAuth = window.focusOn?.auth.onSessionChanged((auth) => { if (auth.status === 'SIGNED_OUT') router.replace('/') })
    let cancelled = false
    const unsubscribe = sessionApi.onChanged(apply)
    void sessionApi.getFocusSettings().then((result) => {
      if (!cancelled) retrospectiveEnabled.current = result.success && result.data.retrospectiveEnabled === true
    })
    void sessionApi.getCurrent().then((result) => { if (result.success) apply(result.data); else setLoadError(true) })
    const timer = setInterval(() => setNow(performance.now()), 1000)
    // 창이 가려지면 setInterval이 늦어진다. 다시 보이는 즉시 기준 시각으로 다시 맞춘다.
    const resync = () => setNow(performance.now())
    const onVisible = () => { if (document.visibilityState === 'visible') resync() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', resync)
    return () => { cancelled = true; unsubscribe(); unsubscribeAuth?.(); clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', resync) }
  }, [router])

  // 끝나는 순간 바로 이어지도록 리포트 화면과 포키를 미리 받아 둔다.
  useEffect(() => {
    router.prefetch('/session-result/')
    new window.Image().src = '/design/poki-celebrate.webp'
  }, [router])

  const sessionId = snapshot?.sessionId
  const canAddGoal = snapshot?.status === 'RUNNING' && !!snapshot.goalVersion
  useEffect(() => {
    if (!canAddGoal || new URLSearchParams(window.location.search).get('addGoal') !== sessionId) return
    const timer = window.setTimeout(() => {
      window.history.replaceState(window.history.state, '', window.location.pathname)
      setDialog('add-goal')
    }, 0)
    return () => window.clearTimeout(timer)
  }, [canAddGoal, sessionId])

  const status = snapshot?.status
  const awaiting = status === 'AWAITING_END_CONFIRMATION'
  // 시간이 끝나면 확인 창을 연다. 사용자가 고르기 전에는 닫을 수 없다.
  const activeDialog = awaiting ? (dialog === 'extend' ? 'extend' : 'timeup') : dialog
  useEffect(() => {
    const element = dialogRef.current
    if (!element) return
    if (activeDialog && !element.open) element.showModal()
    if (!activeDialog && element.open) element.close()
  }, [activeDialog])

  // 세션 종료 후 회고 설정에 따라 회고 또는 다음 화면으로 이동한다.
  const endedSessionId = snapshot && (snapshot.status === 'ENDED' || snapshot.status === 'ABANDONED') ? snapshot.sessionId : null
  const endedStatus = endedSessionId ? snapshot?.status : null
  // 끝난 순간의 할 일. 이동은 세션이 끝날 때 한 번만 한다.
  const endedGoals = useRef<SessionGoal[]>([])
  const goalsNow = snapshot?.goals
  useEffect(() => { endedGoals.current = goalsNow ?? [] }, [goalsNow])
  useEffect(() => {
    if (!endedSessionId) return
    try {
      if (endedGoals.current.length) {
        sessionStorage.setItem(ENDED_GOALS_KEY, JSON.stringify({ sessionId: endedSessionId, goals: endedGoals.current.map(({ goalId, goalText }) => ({ goalId, goalText })) }))
      }
    } catch { /* 저장소를 사용할 수 없으면 리포트에서 할 일 체크만 보이지 않는다. */ }
    router.replace(`/session-result/?session=${encodeURIComponent(endedSessionId)}&from=session${retrospectiveEnabled.current ? '&retro=1' : ''}${endedStatus === 'ABANDONED' ? '&ended=abandoned' : ''}`)
  }, [endedSessionId, endedStatus, router])

  if (snapshot === undefined && !loadError) return <main className="app-window onboarding-window d-flow focus-window" aria-busy="true" />

  if (!snapshot) {
    return <main className="app-window onboarding-window d-flow focus-window">
      <section className="finished">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="poki" src={loadError ? POKI.worried : POKI.looking} alt="" />
        <h1 className={loadError ? 'is-error' : undefined}>{loadError ? '집중 상태를 불러오지 못했어요' : '진행 중인 집중이 없어요'}</h1>
        <p>{loadError ? '인터넷 연결을 확인한 뒤 다시 열어 주세요.' : '홈에서 목표를 정하고 집중을 시작해 주세요.'}</p>
        <Link className="btn btn-primary" href="/">홈으로</Link>
      </section>
    </main>
  }

  const running = status === 'RUNNING'
  const elapsed = Math.min(snapshot.targetDurationMs, snapshot.accumulatedActiveMs + (running ? Math.max(0, now - view.receivedAt) : 0))
  const remaining = Math.ceil(Math.max(0, snapshot.targetDurationMs - elapsed) / 1000) * 1000
  const paused = status === 'PAUSED' || status === 'AUTO_PAUSED' || awaiting
  const ending = status === 'ENDING'
  const finished = status === 'ENDED' || status === 'ABANDONED'
  // 세션 중 화면 기록 권한이 꺼져 자동으로 멈춘 상태(session-states.html `권한 꺼짐`)
  const permissionLost = status === 'AUTO_PAUSED' && snapshot.error === 'LOCAL_SCREEN_PERMISSION_REVOKED'
  // 멈춘 상태마다 포키 옆 말풍선(FocusOn-design/session-states.html). 포키 말은 반말, 안내는 해요체.
  // 자동으로 멈춘 이유는 아는 것만 말한다. 이유를 모르면 추측하지 않는다.
  const say: { title: string; copy?: string; error?: boolean } | null = awaiting ? null
    : ending ? { title: '집중을 마무리하고 있어요…' }
    : permissionLost ? { title: '화면 기록 권한이 꺼졌어요.', copy: screenOpened ? '켠 뒤 ‘다시 열기’를 눌러 주세요.' : '권한을 켠 뒤 직접 이어 가 주세요.', error: true }
      : status === 'AUTO_PAUSED' ? (snapshot.pauseReason === 'APP_RESTART' ? { title: '앱이 다시 열렸어요' }
        : snapshot.pauseReason === 'EXTENSION_UNLINKED' ? { title: 'Chrome 연결이 끊겼어요.', copy: '다시 연결한 뒤 직접 이어 가 주세요.', error: true }
          : snapshot.pauseReason === 'REQUIRED_PERMISSION' ? { title: 'Chrome 사이트 접근이 꺼졌어요.', copy: '권한을 켠 뒤 직접 이어 가 주세요.', error: true }
            : { title: '자동으로 멈췄어요' })
        : status === 'PAUSED' ? { title: '잠깐 쉬는 중이야' }
          : snapshot.notice ? NOTICE[snapshot.notice] : null
  // 대화상자를 닫으면 안내도 숨긴다. 끝내기를 다시 누르면 새로 정한다.
  const endFailedShown = endFailed && !!snapshot.error && (activeDialog === 'finish' || activeDialog === 'timeup')
  const caption = endFailedShown ? '종료하지 못함 · 마지막 확정 시간' : status === 'AUTO_PAUSED' ? '자동으로 멈춤 · 마지막 확정 시간' : awaiting ? '설정한 시간이 끝났어요' : paused ? '잠시 멈췄어요' : `${formatMinutes(Math.round(snapshot.targetDurationMs / 60000))} 중${snapshot.notice && NOTICE[snapshot.notice].caption ? ` · ${NOTICE[snapshot.notice].caption}` : ''}`

  const togglePause = () => { void (running ? sessionApi.pause() : sessionApi.resume()) }
  const end = async () => { setEndFailed(false); const result = await sessionApi.end(); if (result.success) setDialog(null); else setEndFailed(true) }
  const extend = async (minutes: number) => {
    const result = await sessionApi.extend(minutes)
    if (result.success) { setDialog(null); setCustom(''); setCustomError(false) }
  }
  const submitCustom = (event: React.FormEvent) => {
    event.preventDefault()
    const value = Number(custom)
    const valid = Number.isInteger(value) && value >= MIN_MINUTES && value <= MAX_MINUTES
    setCustomError(!valid)
    if (valid) void extend(value)
  }

  const excludesCurrentPage = running && snapshot.notice === 'EXCLUDED_SITE'
  const protectedScreen = excludesCurrentPage || (running && (snapshot.notice === 'CHROME_PROTECTED' || snapshot.notice === 'PRIVACY'))
  const poki = permissionLost ? POKI.worried : paused ? POKI.paused : protectedScreen ? POKI.excluded : POKI.focus

  // 리포트 화면이 같은 모습을 이어 그린다.
  if (finished) return <ReportBridge abandoned={status === 'ABANDONED'} entering />

  return <main className={`app-window onboarding-window d-flow focus-window${paused ? ' is-paused' : ''}`}>
    {/* 집중 중에도 홈으로 나갈 수 있다. 타이머는 Main에서 계속 센다. */}
    <Link className="btn-text home-link" href="/">← 홈</Link>
    <section className="stage" aria-labelledby="goal-text">
      <div className="center">
        <div className="ring-wrap">
          <svg className="timer-ring" viewBox="0 0 200 200" aria-hidden="true">
            <circle className="track" cx="100" cy="100" r="90" />
            <circle className="fill" cx="100" cy="100" r="90" style={{ strokeDasharray: CIRCUMFERENCE, strokeDashoffset: CIRCUMFERENCE * (1 - Math.min(1, elapsed / snapshot.targetDurationMs)) }} />
          </svg>
          <div className="ring-center">
            <div className={`clock${remaining >= 10 * 60 * 60 * 1000 ? ' is-long' : ''}`} role="timer" aria-live="off">{formatClock(remaining)}</div>
            <div className={`clock-caption${status === 'AUTO_PAUSED' || endFailedShown ? ' is-error' : ''}`}>{caption}</div>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="poki" key={poki} src={poki} alt={permissionLost ? '걱정하는 포키' : paused ? '쉬고 있는 포키' : protectedScreen ? '' : '함께 집중하는 포키'} />
        </div>
        {/* 오른쪽: 목표·버튼·안내. 타이머가 세로로만 길어지지 않게 옆에 둔다. */}
        <div className="side">
        <p className="sr-only" role="status">{protectedScreen && !activeDialog ? say?.title : null}</p>
        {say && !activeDialog && <div className="say-row" key={say.title}>
          <p className={`bubble${say.error ? ' is-error' : ''}`} role={say.error ? 'alert' : protectedScreen ? undefined : 'status'}>{say.title}{say.copy && <small>{say.copy}</small>}</p>
          {permissionLost && <button className="btn btn-danger" type="button" onClick={() => { void fixScreenPermission() }}>{screenOpened ? '다시 열기' : '설정 열기'}</button>}
          {status === 'AUTO_PAUSED' && !permissionLost && snapshot.pauseReason === 'EXTENSION_UNLINKED' && <Link className="btn btn-danger" href="/settings/#devices">다시 연결</Link>}
          {running && (snapshot.notice === 'EXCLUDED_APP' || excludesCurrentPage) && <Link className="btn-text" href="/settings/exclusions/">제외 목록</Link>}
          {running && snapshot.notice === 'CAMERA_OFF' && <Link className="btn-text" href="/settings/#analysis">설정에서 확인</Link>}
        </div>}
        <ol className="session-goals" id="goal-text" aria-label="이번 할 일">
          {(goals.length ? goals : [{ goalId: 'goal', goalText: snapshot.goalText }]).map(({ goalId, goalText }, index) => <li key={goalId} title={goalText}>
            <span className={`k k${index + 1}`} aria-hidden="true">{index + 1}</span><span>{goalText}</span>
          </li>)}
        </ol>
        {canAddGoal && <button className="btn-text add-goal" type="button" onClick={() => setDialog('add-goal')}>+ 할 일 추가</button>}
        <div className="controls">
          <div className="control">
            <button className={`round${paused && !awaiting && !ending ? ' is-play' : ''}`} type="button" onClick={togglePause} disabled={snapshot.busy || awaiting || ending} aria-label={running ? '잠시 멈추기' : '다시 집중하기'}>
              {running
                ? <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1.5" /><rect x="14" y="4" width="4" height="16" rx="1.5" /></svg>
                : <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" /></svg>}
            </button>
            <span>{ending ? '마무리 중' : running ? '멈추기' : '이어 하기'}</span>
          </div>
          <div className="control">
            <button className="round" type="button" onClick={() => setDialog('finish')} disabled={snapshot.busy || ending} aria-label="집중 끝내기">
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5" /></svg>
            </button>
            <span>끝내기</span>
          </div>
        </div>
        {snapshot.error && !permissionLost && !activeDialog && <p className="session-error" role="alert">{sessionErrorText(snapshot.error)}</p>}
        </div>
      </div>
    </section>

    <dialog ref={dialogRef} className={activeDialog === 'add-goal' ? 'add-dialog' : undefined} aria-labelledby="dialog-title" onCancel={(event) => {
      event.preventDefault()
      if (!awaiting && (activeDialog !== 'add-goal' || !addGoalSubmitting.current)) setDialog(null)
    }}>
      {activeDialog === 'add-goal' ? <AddSessionGoal session={snapshot} submittingRef={addGoalSubmitting} onClose={() => setDialog(null)} onAdded={(replaced) => { setDialog(null); setToast(replaced ? '할 일을 바꿨어요' : '할 일에 추가했어요') }} /> : <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {activeDialog !== 'extend' && <img className="poki" src={activeDialog === 'finish' ? POKI.thinking : POKI.timeUp} alt="" />}
      <h2 id="dialog-title">{activeDialog === 'finish' ? '집중을 끝낼까요?' : activeDialog === 'extend' ? '얼마나 더 할까요?' : '목표한 시간이 지났어요'}</h2>
      {activeDialog === 'timeup' && <p>집중한 시간 <b className="num">{Math.floor(elapsed / 60000)}분</b></p>}
      {snapshot.error && activeDialog && <p className="dialog-error" role="alert">{endFailedShown && <strong>집중을 끝내지 못했어요.</strong>}{sessionErrorText(snapshot.error)}</p>}
      {activeDialog === 'finish' && <div className="dialog-actions"><div className="row">
        <button className="btn btn-ghost" type="button" onClick={() => setDialog(null)}>계속하기</button>
        <button className="btn btn-primary" type="button" onClick={() => { void end() }} disabled={snapshot.busy}>{snapshot.busy ? '끝내는 중…' : '끝내기'}</button>
      </div></div>}
      {activeDialog === 'timeup' && <div className="dialog-actions"><div className="row">
        <button className="btn btn-ghost" type="button" onClick={() => setDialog('extend')}>더 공부하기</button>
        <button className="btn btn-primary" type="button" onClick={() => { void end() }} disabled={snapshot.busy}>{snapshot.busy ? '끝내는 중…' : '세션 종료'}</button>
      </div></div>}
      {activeDialog === 'extend' && <div className="dialog-actions">
        <div className="row">{EXTEND_OPTIONS.map((minutes) => <button className="btn btn-ghost" type="button" key={minutes} onClick={() => { void extend(minutes) }} disabled={snapshot.busy}>{minutes}분</button>)}</div>
        <form className="extend-custom" onSubmit={submitCustom} noValidate>
          <label className="sr-only" htmlFor="extend-input">직접 입력 (분)</label>
          <input id="extend-input" type="number" inputMode="numeric" min={MIN_MINUTES} max={MAX_MINUTES} placeholder="직접 입력 (분)" value={custom} aria-invalid={customError} onChange={(event) => { setCustom(event.target.value); setCustomError(false) }} />
          <button className="btn btn-primary" type="submit" disabled={snapshot.busy}>연장</button>
        </form>
        {customError && <p className="dialog-error" role="alert">5~720분(12시간) 사이로 입력해 주세요.</p>}
        <button className="btn-text" type="button" onClick={() => setDialog('timeup')}>뒤로</button>
      </div>}
      </>}
    </dialog>
    {toast && <div className="toast" role="status">{toast}</div>}
  </main>
}
