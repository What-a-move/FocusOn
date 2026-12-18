'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { OnboardingShell } from './OnboardingShell'
import { describeError, onboardingApi, type Notice } from '../../shared/api/onboarding-api'
import { reportRendererWarning } from '../../shared/lib/renderer-warning'
import { settingsApi } from '../../shared/api/settings-api'
import { telemetryEvents } from '../../shared/api/telemetry-api'

const CODE_TTL_MS = 5 * 60 * 1000
const defaultHint = '5분 동안 유효 · 3번까지 입력할 수 있어요'

type Status = 'loading' | 'waiting' | 'expired' | 'error' | 'connected'

export function ExtensionStep() {
  const router = useRouter()
  const [status, setStatus] = useState<Status>('loading')
  const [code, setCode] = useState('')
  const [deadline, setDeadline] = useState(0)
  const [now, setNow] = useState(0)
  const [hint, setHint] = useState<{ kind: '' | 'error' | 'success'; text: string }>({ kind: '', text: defaultHint })
  const [feedback, setFeedback] = useState<Notice | null>(null)
  const [copied, setCopied] = useState(false)
  const [downloadState, setDownloadState] = useState<'idle' | 'busy' | 'opened'>('idle')
  const [downloadError, setDownloadError] = useState<Notice | null>(null)
  const [pathCopied, setPathCopied] = useState<'idle' | 'copied' | 'failed'>('idle')
  const guideRef = useRef<HTMLDialogElement>(null)

  const issue = useCallback(async () => {
    setStatus('loading')
    setFeedback(null)
    const result = await onboardingApi.issuePairingCode()
    if (!result.success) {
      setCode('')
      setStatus('error')
      const reason = describeError(result.error, '연결 코드를 받지 못했어요.')
      setHint({ kind: 'error', text: `${reason.title} ${reason.body}` })
      return
    }
    setCopied(false)
    setCode(result.data.code.replace('-', ''))
    setDeadline(Date.parse(result.data.expiresAt))
    setNow(Date.now())
    setStatus('waiting')
    setHint({ kind: '', text: defaultHint })
  }, [])

  useEffect(() => {
    // [유지보수] 화면에 들어올 때 코드를 한 번 받는다. 화면을 떠나면 state와 함께 버려진다.
    queueMicrotask(() => { void issue() })
  }, [issue])

  useEffect(() => {
    if (status !== 'waiting') return
    const timer = setInterval(() => {
      const current = Date.now()
      setNow(current)
      if (current >= deadline) {
        setStatus('expired')
        setHint({ kind: '', text: '연결 코드가 만료됐어요.' })
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [status, deadline])

  // [유지보수] 대기 중 3초마다 연결된 기기를 GET 한 번으로 확인한다. getReadiness는 PUT+GET이라 1분에 40번이 돼 서버 한도(60회/분)를 거의 다 쓴다.
  // shortcut: 실시간 알림 채널이 생기면 polling 대신 구독으로 바꾼다.
  useEffect(() => {
    if (status !== 'waiting') return
    const timer = setInterval(() => {
      void settingsApi.getDevices().then((result) => {
        if (result.success && result.data.extension) {
          setStatus('connected')
          telemetryEvents.extensionConnected()
          setHint({ kind: 'success', text: 'Chrome 확장 프로그램이 연결됐어요.' })
          setFeedback(null)
        }
      })
    }, 3000)
    return () => clearInterval(timer)
  }, [status])

  const left = status === 'waiting' ? Math.max(0, deadline - now) : 0
  const seconds = Math.ceil(left / 1000)
  const characters = [...code.padEnd(6, ' ').slice(0, 6)]
  const prompt = status === 'connected'
    ? { text: '연결됐어!', error: false }
    : status === 'expired'
      ? { text: '새 코드를 받아 줘!', error: false }
      : { text: 'Chrome이랑 연결해 볼까?', error: false }

  async function copyCode() {
    try {
      // Extension 입력칸은 하이픈이 있어도 받는다. 화면에 보이는 형식 그대로 복사한다.
      await navigator.clipboard.writeText(`${code.slice(0, 3)}-${code.slice(3)}`)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setHint({ kind: 'error', text: '복사하지 못했어요. 코드를 보고 직접 입력해 주세요.' })
    }
  }

  async function downloadExtension() {
    if (downloadState === 'busy') return
    setDownloadState('busy')
    setDownloadError(null)
    const result = await onboardingApi.openExtensionDownload()
    if (!result.success || !result.data.opened) {
      setDownloadState('idle')
      const notice = { title: '다운로드 페이지를 열지 못했어요.', body: '브라우저에서 FocusOn 릴리스 페이지로 이동해 주세요.', info: true }
      if (guideRef.current?.open) setDownloadError(notice)
      else setFeedback(notice)
      return
    }
    setFeedback(null)
    setDownloadState('opened')
    setTimeout(() => setDownloadState('idle'), 2500)
  }

  async function copyExtensionsPath() {
    try {
      await navigator.clipboard.writeText('chrome://extensions')
      setPathCopied('copied')
    } catch {
      reportRendererWarning('EXTENSION_PATH_COPY_FAILED')
      setPathCopied('failed')
    }
    setTimeout(() => setPathCopied('idle'), 2500)
  }

  function closeGuideOnBackdrop(event: React.MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) guideRef.current?.close()
  }

  const downloadLabel = downloadState === 'busy' ? '여는 중…' : downloadState === 'opened' ? '열었어요' : '확장 파일 받기'

  function goNext() {
    if (status !== 'connected') {
      setFeedback(status === 'expired'
        ? { title: '연결 코드가 만료됐어요.', body: '‘새 코드 받기’를 눌러 다시 연결해 주세요.', info: true }
        : { title: 'Chrome 연결이 필요해요.', body: '확장 프로그램에 연결 코드를 입력해 주세요.', info: true })
      return
    }
    router.push('/onboarding/permissions/')
  }

  return (
    <OnboardingShell
      currentStep={1}
      poki="/design/poki-plug.webp"
      prompt={prompt.text}
      promptError={prompt.error}
      backHref="/onboarding/"
      feedback={feedback}
      next={{ label: '다음', blocked: status !== 'connected', onClick: goNext }}
    >
      <p className="field-label">연결 코드</p>
      <div className={`code-tiles${status === 'connected' ? ' is-connected' : ''}${status === 'expired' ? ' is-expired' : ''}`} aria-live="polite" aria-label="연결 코드">
        {characters.slice(0, 3).map((character, index) => <span key={index}>{character.trim()}</span>)}
        <span className="dash">-</span>
        {characters.slice(3).map((character, index) => <span key={index + 3}>{character.trim()}</span>)}
      </div>

      <div className="code-meta">
        {code ? <>
          <div className="timer" aria-hidden="true"><i style={{ width: status === 'connected' ? '100%' : `${(left / CODE_TTL_MS) * 100}%` }} /></div>
          <span className="countdown">
            {status === 'connected' ? '완료' : status === 'waiting' ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : '0:00'}
          </span>
        </> : <span className="spacer" />}
        {status === 'waiting' && (
          <button className="link-button" type="button" onClick={() => { void copyCode() }} aria-live="polite">
            {copied ? '복사했어요' : '복사'}
          </button>
        )}
        <button className="link-button" type="button" disabled={status === 'loading' || status === 'connected'} onClick={() => { void issue() }}>
          새 코드 받기
        </button>
      </div>
      <p className={`hint${hint.kind ? ` is-${hint.kind}` : ''}`} aria-live="polite">{hint.text}</p>

      <ol className="fo-step-list steps-guide">
        <li><span>Chrome 오른쪽 위의 <b>FocusOn 아이콘</b>을 눌러 주세요.</span></li>
        <li><span>위 코드를 <code>ABC-123</code> 형식 그대로 입력해 주세요.</span></li>
      </ol>

      <div className="ext-install-bar">
        <div className="ext-install-copy">
          <strong>아직 확장 프로그램이 없나요?</strong>
          <span>개발자 모드로 1분 만에 추가할 수 있어요.</span>
        </div>
        <div className="ext-install-actions">
          <button className="btn btn-ghost ext-install-btn" type="button" disabled={downloadState === 'busy'} onClick={() => { void downloadExtension() }} aria-live="polite">{downloadLabel}</button>
          <button className="btn btn-ghost ext-install-btn" type="button" onClick={() => guideRef.current?.showModal()}>설치 방법 보기</button>
        </div>
      </div>

      <dialog className="consent-dialog guide-dialog" ref={guideRef} aria-labelledby="ext-guide-title" onClick={closeGuideOnBackdrop} onClose={() => setDownloadError(null)}>
        <div className="guide-head">
          <h2 id="ext-guide-title">Chrome 확장 프로그램 설치 방법</h2>
          <span className="guide-pill">3단계 · 약 1분</span>
        </div>
        <svg className="guide-visual" viewBox="0 0 360 132" role="img" aria-label="Chrome의 확장 프로그램 화면 그림입니다. 오른쪽 위에서 개발자 모드 스위치를 켜는 곳이 1번, 왼쪽 위의 압축해제된 확장 프로그램을 로드합니다 버튼이 2번입니다.">
          <rect className="gv-window" x="2" y="2" width="356" height="128" rx="12" />
          <circle className="gv-dot" cx="18" cy="16" r="4" />
          <circle className="gv-dot" cx="31" cy="16" r="4" />
          <circle className="gv-dot" cx="44" cy="16" r="4" />
          <rect className="gv-field" x="62" y="8" width="200" height="16" rx="8" />
          <text className="gv-text" x="74" y="20">chrome://extensions</text>
          <line className="gv-line" x1="2" y1="32" x2="358" y2="32" />
          <text className="gv-title" x="16" y="54">확장 프로그램</text>
          <text className="gv-text" x="232" y="54">개발자 모드</text>
          <rect className="gv-switch-on" x="306" y="43" width="34" height="18" rx="9" />
          <circle className="gv-knob" cx="331" cy="52" r="7" />
          <rect className="gv-ring" x="224" y="39" width="124" height="26" rx="13" />
          <circle className="gv-badge" cx="214" cy="52" r="9.5" />
          <text className="gv-badge-text gv-badge-num" x="214" y="52" dominantBaseline="central">1</text>
          <rect className="gv-btn" x="16" y="80" width="196" height="26" rx="8" />
          <text className="gv-btn-text" x="28" y="97">압축해제된 확장 프로그램을 로드합니다</text>
          <rect className="gv-ring" x="10" y="75" width="208" height="36" rx="12" />
          <circle className="gv-badge" cx="232" cy="93" r="9.5" />
          <text className="gv-badge-text gv-badge-num" x="232" y="93" dominantBaseline="central">2</text>
        </svg>
        <ol className="fo-step-list guide-steps">
          <li>
            <span className="guide-step-copy"><strong><code>focuson-extension.zip</code> 받기 및 압축 풀기</strong><small>내려받은 ZIP 파일을 더블클릭해 폴더로 풀어 주세요.</small></span>
          </li>
          <li>
            <span className="guide-step-copy"><strong>Chrome에서 <code>chrome://extensions</code> 열기 → 개발자 모드 켜기</strong><small>주소창에 붙여 넣고 오른쪽 위 <b>개발자 모드</b> 스위치를 켜 주세요.</small></span>
            <button className="btn btn-ghost guide-copy" type="button" onClick={() => { void copyExtensionsPath() }} aria-live="polite">
              {pathCopied === 'copied' ? '복사했어요' : pathCopied === 'failed' ? '직접 입력해 주세요' : 'chrome://extensions 복사'}
            </button>
          </li>
          <li>
            <span className="guide-step-copy"><strong>‘압축해제된 확장 프로그램을 로드합니다’로 폴더 선택</strong><small>압축을 푼 폴더를 선택하면 Chrome 오른쪽 위에 FocusOn 아이콘이 나타나요. 위 6자리 코드를 입력해 연결해 주세요.</small></span>
          </li>
        </ol>
        {downloadError && <p role="alert"><strong>{downloadError.title}</strong> {downloadError.body}</p>}
        <div className="guide-dialog-actions">
          <button className="btn btn-primary" type="button" disabled={downloadState === 'busy'} onClick={() => { void downloadExtension() }}>{downloadLabel}</button>
          <button className="btn btn-ghost" type="button" onClick={() => guideRef.current?.close()}>닫기</button>
        </div>
      </dialog>
    </OnboardingShell>
  )
}
