'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { getActiveSession, unlinkThisBrowser } from '../../shared/api/session-api'
import { LogCopy } from '../../shared/ui/LogCopy'
import { ExtensionLogo } from '../../shared/ui/ExtensionLogo'
import { displayActiveMs, formatClock, formatDurationLabel, keepForward, progressPercent, type ActiveSession } from '../../shared/lib/session-model'
import '../../shared/styles/pairing.css'
import './session-popup.css'

// 팝업이 열려 있는 동안만 서버 상태를 다시 읽는다. 시간 확정·조작은 Desktop이 맡는다(팝업은 표시만, 결정 012).
const POLL_MS = 10_000
const timeFormat = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' })

type View =
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'session'; session: ActiveSession; fetchedAt: number }
  // 서버에 닿지 않으면 마지막으로 확인한 값만 그 시각과 함께 보여 준다. 지금 값처럼 단정하지 않는다.
  | { kind: 'offline'; code: string }
  | { kind: 'unlink-confirm' }

// 상황별 포키는 Desktop과 같다(#179 poki-swap-PLAN, #236). name은 public/design의 파일 이름이다.
function Poki({ name, alt }: { name: string; alt: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="poki" src={`/design/${name}.webp`} alt={alt} width={96} height={96} />
}

/** E02 세션 없음 · E03 세션 진행 중(표시 전용) · E06 서버 연결 불가 (FocusOn-design/extension-popup.html). */
/** 실패 원인별 안내. 인터넷 끊김이 아닌 실패를 '인터넷 연결 확인'으로 보이지 않게 나눈다. */
function describeFailure(code: string): { pill: string; title: string; lines: string[] } {
  switch (code) {
    case 'LOCAL_NETWORK_UNAVAILABLE':
    case 'REQUEST_TIMEOUT': return { pill: '서버 연결 끊김', title: '서버에 연결할 수 없어요.', lines: ['인터넷 연결을 확인해 주세요.'] }
    case 'ORIGIN_NOT_ALLOWED': return { pill: '서버가 요청을 막음', title: '서버가 이 확장 프로그램의 요청을 막았어요.', lines: ['서버의 허용 주소 설정을 확인해 주세요.', `오류 코드 ${code}`] }
    case 'SERVICE_UNAVAILABLE': return { pill: '서버 오류', title: '서버가 잠시 응답하지 못해요.', lines: ['잠시 후 다시 시도해 주세요.'] }
    default: return { pill: '연결 오류', title: '서버 요청이 실패했어요.', lines: [`오류 코드 ${code}`] }
  }
}

export function SessionPopup({ onRelink }: { onRelink: () => void }) {
  const [view, setView] = useState<View>({ kind: 'loading' })
  const [last, setLast] = useState<{ session: ActiveSession; at: Date } | null>(null)
  const [now, setNow] = useState(0)
  const [busy, setBusy] = useState(false)
  const [unlinkError, setUnlinkError] = useState(false)
  const [retry, setRetry] = useState<'idle' | 'busy' | 'failed'>('idle')
  const latest = useRef(0)

  const load = useCallback(async (): Promise<boolean> => {
    // [주의] 재시도 중인 이전 조회가 늦게 끝나도 새 결과를 덮지 않게 마지막 조회 결과만 쓴다.
    const id = ++latest.current
    const result = await getActiveSession()
    if (id !== latest.current) return result.success
    const at = Date.now()
    setNow(at)
    if (result.success) {
      setLast(result.data ? { session: result.data, at: new Date(at) } : null)
      setView((current) => current.kind === 'unlink-confirm' ? current : result.data ? { kind: 'session', session: keepForward(current.kind === 'session' ? current : null, result.data, at), fetchedAt: at } : { kind: 'none' })
      return true
    }
    if (result.error.code === 'RELINK_REQUIRED') { onRelink(); return false }
    setView((current) => current.kind === 'unlink-confirm' ? current : { kind: 'offline', code: result.error.code })
    return false
  }, [onRelink])

  // 다시 연결: 실패가 바로 돌아와도 눌린 것이 보이게 잠깐 '연결하는 중'을 보여 주고, 또 실패하면 그렇다고 알린다(#257).
  const reconnect = async () => {
    setRetry('busy')
    const [ok] = await Promise.all([load(), new Promise((resolve) => setTimeout(resolve, 600))])
    setRetry(ok ? 'idle' : 'failed')
  }

  useEffect(() => {
    queueMicrotask(() => { void load() })
    const poll = setInterval(() => { void load() }, POLL_MS)
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => { clearInterval(poll); clearInterval(tick) }
  }, [load])

  const unlink = async () => {
    setBusy(true)
    setUnlinkError(false)
    const result = await unlinkThisBrowser()
    setBusy(false)
    if (result.success) onRelink()
    else setUnlinkError(true)
  }

  const offline = view.kind === 'offline'
  const failure = view.kind === 'offline' ? describeFailure(view.code) : null
  return <main className="pairing-stage">
    <section className="pairing-popup" aria-label="FocusOn">
      <header className="p-head">
        <ExtensionLogo />
        <span className="conn" data-tone={offline ? 'bad' : 'ok'}>{failure ? failure.pill : '연결됨'}</span>
      </header>
      <div className="p-body session-body">
        {view.kind === 'loading' && <p className="center muted" role="status">집중 상태를 확인하고 있어요.</p>}

        {view.kind === 'none' && <>
          <div className="center"><Poki name="poki-looking" alt="두리번거리는 포키" /><h1>지금은 집중 중이 아니에요</h1></div>
          <p className="center muted">데스크톱 앱에서 집중을 시작하면 여기서도 보여요.</p>
          <div className="checks"><span>데스크톱 연결됨</span></div>
          <p className="center"><button className="text-btn" type="button" onClick={() => setView({ kind: 'unlink-confirm' })}>이 브라우저 연결 해제</button></p>
        </>}

        {view.kind === 'unlink-confirm' && <>
          <h1>이 브라우저의 연결을 해제할까요?</h1>
          <ul className="facts">
            <li><span className="mark no" aria-hidden="true">■</span><span><b>멈추는 것</b>이 브라우저의 페이지 분석</span></li>
            <li><span className="mark no" aria-hidden="true">!</span><span><b>세션 중이라면</b>진행 중인 세션은 자동으로 멈춰요</span></li>
            <li><span className="mark yes" aria-hidden="true">↻</span><span><b>다시 쓰려면</b>데스크톱 앱에서 새 코드를 받아 연결해요</span></li>
          </ul>
          {unlinkError && <div className="notice is-error" role="alert"><strong>연결을 해제하지 못했어요.</strong><span>인터넷 연결을 확인한 뒤 다시 눌러 주세요.</span></div>}
          <div className="actions two">
            <button className="btn btn-ghost" type="button" onClick={() => { setUnlinkError(false); void load() }} disabled={busy}>취소</button>
            <button className="btn btn-danger" type="button" onClick={() => { void unlink() }} disabled={busy}>{busy ? '해제하는 중' : '연결 해제'}</button>
          </div>
        </>}

        {view.kind === 'session' && <SessionView session={view.session} activeMs={displayActiveMs(view.session, view.fetchedAt, Math.max(now, view.fetchedAt))} />}

        {view.kind === 'offline' && <>
          <div className="notice is-error" role="alert"><strong>{failure?.title}</strong>{failure?.lines.map((line) => <span key={line}>{line}</span>)}<span>타이머는 데스크톱 앱이 계속 재고 있어요.</span></div>
          {last && (() => {
            const offlineClock = formatClock(Math.max(0, last.session.targetDurationMs - last.session.accumulatedActiveMs))
            return <div>
              <span className="label">마지막으로 확인한 남은 시간</span>
              <div className="timer-row"><span className={`timer is-dim${offlineClock.length >= 7 ? ' is-long' : ''}`}>{offlineClock}</span></div>
              <div className="progress is-dim"><i style={{ width: `${progressPercent(last.session.accumulatedActiveMs, last.session.targetDurationMs)}%` }} /></div>
              <p className="small muted">{timeFormat.format(last.at)} 기준이라 지금과 다를 수 있어요.</p>
            </div>
          })()}
          {retry === 'failed' && <p className="small muted center" role="status">다시 시도했지만 아직 연결되지 않았어요.</p>}
          <button className="btn btn-primary" type="button" disabled={retry === 'busy'} onClick={() => { void reconnect() }}>{retry === 'busy' ? '연결하는 중…' : '다시 연결'}</button>
        </>}
      </div>
      <LogCopy />
    </section>
  </main>
}

function SessionView({ session, activeMs }: { session: ActiveSession; activeMs: number }) {
  const remaining = Math.max(0, session.targetDurationMs - activeMs)
  const percent = progressPercent(activeMs, session.targetDurationMs)
  const durationLabel = formatDurationLabel(session.targetDurationMs)
  const clock = formatClock(remaining)
  const paused = session.status !== 'RUNNING'

  if (session.status === 'AWAITING_END_CONFIRMATION') {
    return <>
      <div className="center"><Poki name="poki-time-up" alt="알람을 든 포키" /><h1>목표한 {durationLabel}이 지났어요</h1></div>
      <p className="center muted">데스크톱 앱에서 끝내거나 시간을 늘려 주세요.</p>
    </>
  }

  return <>
    {session.goals.map((goal, index) => <div className="goal" key={`${index}-${goal}`} title={goal}>{goal}</div>)}
    {session.status === 'AUTO_PAUSED' && <div className="notice is-error" role="alert"><strong>집중이 자동으로 멈췄어요.</strong><span>데스크톱 앱에서 확인한 뒤 직접 재개해 주세요.</span></div>}
    <div className="timer-row">
      <div>
        <span className={`timer${paused ? ' is-dim' : ''}${clock.length >= 7 ? ' is-long' : ''}`} role="timer" aria-live="off">{clock}</span>
        <span className="timer-cap">{paused ? '잠시 멈췄어요 · 분석도 쉬는 중' : `${durationLabel} 중`}</span>
      </div>
      <Poki name={session.status === 'AUTO_PAUSED' ? 'poki-worried' : paused ? 'poki-floating-paused-v3' : 'poki-floating-master-v3'} alt={paused ? '쉬고 있는 포키' : '함께 집중하는 포키'} />
    </div>
    <div className={`progress${paused ? ' is-dim' : ''}`}><i style={{ width: `${percent}%` }} /></div>
    {/* 멈추기·끝내기는 Desktop에서만 한다. Desktop이 타이머와 서버 신호를 맡기 때문이다(결정 012). */}
    <p className="small muted">멈추기·끝내기는 데스크톱 앱에서 할 수 있어요.</p>
  </>
}
