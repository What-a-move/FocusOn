'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { SessionGoal } from '../../electron/shared/session-contract.cjs'
import type { GoalProfile } from '../../electron/shared/goal-contract.cjs'
import { telemetryEvents } from '../../shared/api/telemetry-api'
import { readPicked, readPickedProfiles, writePickedProfiles } from '../../shared/api/goal-api'
import {
  currentUserId, formatMinutes, isValidMinutes, MAX_MINUTES, MIN_MINUTES, sessionApi, writeLastSessionPreset,
  type InterventionLevel, type NotificationChannel,
} from '../../shared/api/session-api'
import { CHANNELS, LEVELS } from '../../shared/lib/intervention-options'
import { errorText } from '../../shared/lib/error-text'
import '../../shared/styles/onboarding-window.css'
import '../../shared/styles/d-flow.css'
import { ScopeDialog } from './ScopeDialog'
import { ScopeEdits } from './scope-edit-queue'
import './session-setup.css'

// 시간 선택지는 Notion 계약(30분·1시간·2시간·직접)을 따른다. MVP에 종료 없는 세션은 없다.
const DURATIONS = [{ key: '30', label: '30분' }, { key: '60', label: '1시간' }, { key: '120', label: '2시간' }, { key: 'custom', label: '직접' }] as const
const DEFAULT_CHANNELS: NotificationChannel[] = ['MOLE_UI', 'MACOS_NOTIFICATION']
const timeFormat = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' })
// 개입 세기 칸: 강도별 실제 팻말 포키 + 기준 (개입 정책 v2, 시안 d-rich.html .tiles)
const TILES: Record<InterventionLevel, { poki: string; lines: [string, string] }> = {
  GENTLE: { poki: '/design/poki-sign-gentle.webp', lines: ['3분 넘게 딴짓하면', '구석에서 팻말만'] },
  NORMAL: { poki: '/design/poki-sign-normal.webp', lines: ['1분 넘게 딴짓하면', '고개를 내밀어'] },
  ACTIVE: { poki: '/design/poki-active-sign-1.webp', lines: ['30초 넘게 딴짓하면', '화면을 흐리고 크게'] },
}
const TICK = <span className="tick" aria-hidden="true"><svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7.2 5.8 10 11 4.5" /></svg></span>

// action: 안내 아래에 붙는 바로 가기 (시안 session-setup.html START_ERRORS)
type Feedback = { title: string; body: string; info?: boolean; action?: 'session' | 'todo' | 'screen' } | null

function startError(error: { code: string; retryable: boolean }): Feedback {
  switch (error.code) {
    case 'SESSION_START_REQUIREMENT_MISSING': return { title: '시작에 필요한 준비가 빠졌어요.', body: '화면 기록·알림 권한과 Chrome 확장 연결을 확인한 뒤 다시 눌러 주세요.' }
    case 'SESSION_ACTIVE_EXISTS': return { title: '이미 진행 중인 집중이 있어요.', body: '진행 중인 집중으로 가서 이어 하거나 끝내 주세요.', action: 'session' }
    // 서버는 끝났거나 지운 할 일을 같은 404로 돌려준다.
    case 'GOAL_NOT_FOUND': return { title: '고른 할 일 중 하나가 이미 끝났어요.', body: '할 일을 다시 골라 주세요.', action: 'todo' }
    case 'LOCAL_NOTIFICATION_NOT_CONFIRMED': return { title: '알림이 보이는지 확인이 필요해요.', body: '시험 알림을 보내 볼게요. 알림이 보이면 ‘보였어요’를 눌러 주세요.' }
    case 'LOCAL_NETWORK_UNAVAILABLE': return { title: '집중을 시작하지 못했어요.', body: '인터넷 연결을 확인한 뒤 다시 눌러 주세요.' }
    default: return { title: '집중을 시작하지 못했어요.', body: errorText(error) }
  }
}

/** 집중 준비 (FocusOn-design/redesign/d-rich.html?s=setup, D안). 기본값은 서버 집중 설정, 시작은 POST /sessions.
 *  오른쪽 이번에 할 일을 누르면 공부로 볼 범위를 보고 고친다. */
export function SessionSetup() {
  const router = useRouter()
  const [selectedGoals, setSelectedGoals] = useState<SessionGoal[]>([])
  const [profiles, setProfiles] = useState<Record<string, GoalProfile>>({})
  const [scopeOf, setScopeOf] = useState<number | null>(null)
  // 범위 저장의 주인. 화면에는 바로 보이는 값을, 저장소에는 서버가 받은 값만 둔다.
  const [edits] = useState(() => new ScopeEdits({
    view: (goalId, next) => setProfiles((current) => ({ ...current, [goalId]: next })),
    saved: (goalId, next) => writePickedProfiles({ ...readPickedProfiles(), [goalId]: next }),
  }))
  // 화면을 떠나면 아직 안 보낸 변경은 버리고 저장소에도 쓰지 않는다. 이미 나간 요청 하나는 서버가 끝낸다.
  useEffect(() => { edits.revive(); return () => edits.dispose() }, [edits])
  const [duration, setDuration] = useState<string>('60')
  const [custom, setCustom] = useState('40')
  const [level, setLevel] = useState<InterventionLevel>('NORMAL')
  const [channels, setChannels] = useState<NotificationChannel[]>(DEFAULT_CHANNELS)
  const [camera, setCamera] = useState<boolean | null>(null)
  const [channelError, setChannelError] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>(null)
  const [busy, setBusy] = useState(false)
  const [started, setStarted] = useState(false)
  // 알림 확인: 서버는 알림을 검증하지 않아 Desktop이 시험 알림 + 사용자 확인으로 막는다(결정 022).
  const [notifyCheck, setNotifyCheck] = useState<'ask' | 'sent' | 'denied' | null>(null)
  const [now, setNow] = useState<Date | null>(null)
  const [screenOpened, setScreenOpened] = useState(false)
  // [주의] 같은 선택으로 다시 누르면 같은 Idempotency-Key를 보내 서버가 세션을 두 번 만들지 않게 한다.
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null)
  const customRef = useRef<HTMLInputElement>(null)
  // 지난 집중 설정은 계정마다 따로 저장한다.
  const userIdRef = useRef<string | null>(null)
  // [주의] 기본값 응답이 늦게 와도 사용자가 이미 바꾼 항목은 덮어쓰지 않는다.
  const touched = useRef({ level: false, channels: false })

  useEffect(() => {
    const unsubscribe = window.focusOn?.auth.onSessionChanged((snapshot) => {
      if (snapshot.user?.userId !== userIdRef.current && snapshot.status !== 'OFFLINE') userIdRef.current = null
      if (snapshot.status === 'SIGNED_OUT') router.replace('/')
    })
    return () => unsubscribe?.()
  }, [router])

  useEffect(() => {
    let active = true
    void currentUserId().then((userId) => { if (active) userIdRef.current = userId })
    return () => { active = false }
  }, [])

  useEffect(() => {
    // 고른 할 일 없이 들어오면 할 일 고르기로 보낸다.
    queueMicrotask(() => {
      const picked = readPicked()
      if (!picked.length) {
        router.replace('/todo/')
        return
      }
      setSelectedGoals(picked)
      setProfiles(readPickedProfiles())
      setNow(new Date())
      const previousMinutes = Number(new URLSearchParams(window.location.search).get('minutes'))
      if (!isValidMinutes(previousMinutes)) return
      const preset = DURATIONS.find(({ key }) => Number(key) === previousMinutes)
      setDuration(preset?.key ?? 'custom')
      if (!preset) setCustom(String(previousMinutes))
    })
    const timer = setInterval(() => setNow(new Date()), 30_000)
    void sessionApi.getFocusSettings().then((result) => {
      if (!result.success) return
      if (!touched.current.level) setLevel(result.data.interventionLevel)
      if (!touched.current.channels) setChannels(result.data.notificationChannels)
      setCamera(result.data.cameraAnalysisEnabled)
    })
    return () => clearInterval(timer)
  }, [router])

  const minutes = duration === 'custom' ? Number(custom) : Number(duration)
  const validMinutes = isValidMinutes(minutes)
  const end = validMinutes && now ? timeFormat.format(new Date(now.getTime() + minutes * 60_000)) : null
  const chooseLevel = (key: InterventionLevel) => { touched.current.level = true; setLevel(key); setFeedback(null) }

  const moveSegment = <T extends string>(event: React.KeyboardEvent, keys: readonly T[], current: T, choose: (key: T) => void) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const index = keys.indexOf(current)
    const next = keys[(index + (event.key === 'ArrowRight' ? 1 : keys.length - 1)) % keys.length]
    choose(next)
    const buttons = (event.currentTarget as HTMLElement).querySelectorAll('button')
    buttons[keys.indexOf(next)]?.focus()
  }

  const chooseDuration = (key: string) => {
    setDuration(key)
    setFeedback(null)
    if (key === 'custom') queueMicrotask(() => customRef.current?.focus())
  }
  const step = (delta: number) => setCustom(String(Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, (Number(custom) || 0) + delta))))
  const toggleChannel = (key: NotificationChannel) => {
    touched.current.channels = true
    const next = channels.includes(key) ? channels.filter((item) => item !== key) : [...channels, key]
    setChannels(next)
    setChannelError(next.length === 0)
    setFeedback(null)
  }

  const start = async () => {
    if (busy || started || selectedGoals.length === 0) return
    if (!validMinutes) { customRef.current?.focus(); return }
    if (channels.length === 0) { setChannelError(true); return }
    const payload = {
      ...(selectedGoals.length === 1 ? { goalId: selectedGoals[0].goalId } : { goalIds: selectedGoals.map(({ goalId }) => goalId) }),
      goalText: selectedGoals[0].goalText,
      targetDurationMs: minutes * 60_000,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      sessionOptions: { interventionLevel: level, notificationChannels: CHANNELS.map(({ key }) => key).filter((key) => channels.includes(key)), cameraAnalysisEnabled: camera === true },
    }
    const fingerprint = JSON.stringify(payload)
    // 서버는 시작할 때 저장된 범위를 쓴다. 보내는 중인 범위 변경과 재생성이 끝난 뒤에 시작한다.
    if (edits.busy) {
      setBusy(true)
      setFeedback(null)
      await edits.settled()
      // 기다리는 사이 화면을 떠났으면 시작하지 않는다.
      if (edits.disposed) return
      setBusy(false)
    }
    if (edits.failure) { setFeedback({ title: '바꾼 범위를 저장하지 못했어요.', body: `${errorText(edits.failure)} 범위를 확인한 뒤 다시 시작해 주세요.` }); edits.clearFailure(); return }
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, key: crypto.randomUUID() }
    setBusy(true)
    setFeedback(null)
    telemetryEvents.focusStartBegin()
    const result = await sessionApi.start({ ...payload, idempotencyKey: attempt.current.key })
    setBusy(false)
    if (!result.success) {
      telemetryEvents.focusStartCancel()
      setNotifyCheck(result.error.code === 'LOCAL_NOTIFICATION_NOT_CONFIRMED' ? 'ask' : null)
      // 서버는 빠진 조건을 알려 주지 않는다. 화면 기록 권한은 이 기기에서 확인할 수 있어 그것만 따로 안내한다.
      const screen = result.error.code === 'SESSION_START_REQUIREMENT_MISSING' ? await window.focusOn?.permissions?.getScreenStatus() : undefined
      setFeedback(screen?.success && screen.data.status !== 'granted'
        ? { title: '화면 기록 권한이 꺼져 있어요.', body: '시스템 설정에서 FocusOn을 켠 뒤 앱을 다시 열어 주세요.', action: 'screen' }
        : startError(result.error))
      return
    }
    attempt.current = null
    const userId = userIdRef.current
    if (userId) {
      const preset = { goals: selectedGoals, minutes, level, channels: payload.sessionOptions.notificationChannels, camera: camera === true }
      void currentUserId().then((activeUserId) => {
        if (activeUserId === userId && userIdRef.current === userId) writeLastSessionPreset(userId, preset)
      })
    }
    // 시작한 세션은 Main 타이머(SessionRuntime)가 이어 센다.
    setStarted(true)
    router.push('/session/')
  }

  // 화면 기록은 켜도 앱을 다시 켜야 반영된다(FocusSession과 같은 순서).
  const fixScreen = async () => {
    const permissions = window.focusOn?.permissions
    if (!permissions) return
    if (!screenOpened) { await permissions.openScreenSettings(); setScreenOpened(true); return }
    const status = await permissions.getScreenStatus()
    if (status.success && status.data.status !== 'granted') await permissions.relaunch()
  }
  const sendTest = async () => {
    const sent = await sessionApi.sendTestNotification()
    if (!sent.success) { setFeedback({ title: '알림을 보내지 못했어요.', body: errorText(sent.error) }); return }
    if (!sent.data.shown) { setFeedback({ title: '알림이 꺼져 있어요.', body: '시스템 설정 › 알림에서 FocusOn을 켜 주세요.' }); setNotifyCheck('denied'); return }
    setNotifyCheck('sent')
    setFeedback({ title: '방금 보낸 알림이 보였나요?', body: '화면 오른쪽 위에 FocusOn 알림이 떴는지 확인해 주세요.', info: true })
  }
  const answerTest = async (seen: boolean) => {
    const saved = await sessionApi.confirmNotification(seen)
    if (!saved.success) { setFeedback({ title: '알림 확인을 저장하지 못했어요.', body: errorText(saved.error) }); return }
    if (seen) { setNotifyCheck(null); setFeedback({ title: '알림을 확인했어요.', body: '‘집중 시작하기’를 다시 눌러 주세요.', info: true }); return }
    setNotifyCheck('denied')
    setFeedback({ title: '알림이 꺼져 있는 것 같아요.', body: '알림을 켠 뒤 ‘다시 보내기’를 눌러 주세요.', info: true })
    void sessionApi.openNotificationSettings()
  }

  const scopeGoal = scopeOf === null ? null : selectedGoals[scopeOf]
  return <main className="app-window onboarding-window d-flow d-setup">
    <div className="flowbar">
      <Link className="btn-text" href="/todo/">← 할 일 다시 고르기</Link>
      <ol className="steps"><li className="done"><b>1</b>할 일 고르기</li><li className="bar" aria-hidden="true" /><li className="on"><b>2</b>집중 준비</li></ol>
      <span />
    </div>
    <div className="p2">
      <div className="p2-main">
        <section role="radiogroup" aria-labelledby="dur-t">
          <div className="grp-head"><h2 id="dur-t">집중 시간</h2></div>
          <div className="dur">
            <div className="readout" aria-live="polite">
              <strong className="num">{validMinutes ? formatMinutes(minutes) : '—'}</strong>
              {validMinutes ? end && <span className="num">{end}까지</span> : <span className="err" id="custom-hint">5~720분(12시간) 사이로 입력해 주세요</span>}
            </div>
            <div className="dur-ctl">
              <div className="pills" onKeyDown={(event) => moveSegment(event, DURATIONS.map(({ key }) => key), duration as typeof DURATIONS[number]['key'], chooseDuration)}>
                {DURATIONS.map(({ key, label }) => <button className="pill" type="button" role="radio" aria-checked={duration === key} tabIndex={duration === key ? 0 : -1} key={key} onClick={() => chooseDuration(key)}>{label}</button>)}
              </div>
              {duration === 'custom' && <div className="custom">
                <button className="stepper" type="button" onClick={() => step(-5)} aria-label="5분 줄이기">−</button>
                <input className="num" ref={customRef} type="number" inputMode="numeric" min={MIN_MINUTES} max={MAX_MINUTES} step={5} title={`${MIN_MINUTES}~${MAX_MINUTES}분`}
                  value={custom} onChange={(event) => { setCustom(event.target.value); setFeedback(null) }} aria-label={`직접 입력한 집중 시간(분), ${MIN_MINUTES}~${MAX_MINUTES}분`} aria-describedby={validMinutes ? undefined : 'custom-hint'} aria-invalid={!validMinutes} />
                <button className="stepper" type="button" onClick={() => step(5)} aria-label="5분 늘리기">+</button>
              </div>}
            </div>
          </div>
        </section>
        <section>
          <div className="grp-head"><h2 id="level-t">포키가 알려주는 정도</h2></div>
          <div className="tiles" role="radiogroup" aria-labelledby="level-t" onKeyDown={(event) => moveSegment(event, LEVELS.map(({ key }) => key), level, chooseLevel)}>
            {LEVELS.map(({ key, label }) => <button className="tile" type="button" role="radio" aria-checked={level === key} tabIndex={level === key ? 0 : -1} key={key} onClick={() => chooseLevel(key)}>
              {level === key && <span className="tile-check" aria-hidden="true"><svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7.2 5.8 10 11 4.5" /></svg></span>}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={TILES[key].poki} alt="" />
              <b>{label}</b><span>{TILES[key].lines[0]}<br />{TILES[key].lines[1]}</span>
            </button>)}
          </div>
        </section>
        <section>
          <div className="grp-head"><h2 id="notify-t">알림 방식</h2></div>
          <div className="checks" role="group" aria-labelledby="notify-t">
            {CHANNELS.map(({ key, label }) => <button className="chip" type="button" role="checkbox" aria-checked={channels.includes(key)} key={key} onClick={() => toggleChannel(key)}>{TICK}{label}</button>)}
          </div>
          {channelError && <p className="group-error" role="alert">알림 방식을 하나 이상 골라 주세요.</p>}
        </section>
      </div>

      <aside className="p2-side" aria-label="이번 집중">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="poki" src="/design/poki-main-planning.webp" alt="" />
        <h2>이번에 할 일 <Link href="/todo/">바꾸기</Link></h2>
        <ol className="order">
          {selectedGoals.map((goal, index) => <li key={goal.goalId}>
            <button type="button" title={goal.goalText} disabled={busy || started} onClick={() => setScopeOf(index)} aria-haspopup="dialog">
              <span className={`k k${index + 1}`} aria-hidden="true">{index + 1}</span><span className="txt">{goal.goalText}</span><span className="go">범위</span>
            </button>
          </li>)}
        </ol>
        {feedback && <div className={`feedback${feedback.info ? ' info' : ''}`} role={feedback.info ? 'status' : 'alert'}>
          <strong>{feedback.title}</strong><span>{feedback.body}</span>
          {(feedback.action || notifyCheck) && <div className="acts">
            {feedback.action === 'session' && <Link className="btn-text" href="/session/">진행 중인 집중 보기</Link>}
            {feedback.action === 'todo' && <Link className="btn-text" href="/todo/">할 일 다시 고르기</Link>}
            {feedback.action === 'screen' && <button className="btn-text" type="button" onClick={() => { void fixScreen() }}>{screenOpened ? '앱 다시 열기' : '시스템 설정 열기'}</button>}
            {notifyCheck === 'sent'
              ? <><button className="btn-text" type="button" onClick={() => { void answerTest(true) }}>보였어요</button><button className="btn-text" type="button" onClick={() => { void answerTest(false) }}>안 보였어요</button></>
              : notifyCheck && <button className="btn-text" type="button" onClick={() => { void sendTest() }}>{notifyCheck === 'denied' ? '다시 보내기' : '시험 알림 보내기'}</button>}
          </div>}
        </div>}
        <dl className="side-meta">
          <div><dt>끝나는 시각</dt><dd className="num">{end ?? '—'}</dd></div>
          <div><dt>카메라</dt><dd>{camera === null ? '확인하지 못했어요' : camera ? '사용 중' : '사용 안 함'}</dd></div>
        </dl>
        <button className="btn btn-primary" type="button" onClick={() => { void start() }} disabled={busy || started || selectedGoals.length === 0}>
          {busy ? '시작하는 중…' : started ? '시작했어요' : <>집중 시작하기 <span aria-hidden="true">→</span></>}
        </button>
      </aside>
    </div>
    {scopeGoal && <ScopeDialog key={scopeGoal.goalId} goal={scopeGoal} order={(scopeOf ?? 0) + 1} profile={profiles[scopeGoal.goalId]}
      edits={edits} onClose={() => setScopeOf(null)} />}
  </main>
}
