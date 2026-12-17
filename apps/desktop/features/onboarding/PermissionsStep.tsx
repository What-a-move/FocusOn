'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { OnboardingShell } from './OnboardingShell'
import { describeError, onboardingApi, type Notice } from '../../shared/api/onboarding-api'
import { cameraDetail, requiredConsents, type Detail } from '../../shared/lib/consent-docs'
import consentDocument from '../../electron/shared/consent-document.json'
import { ConsentDocument } from '../../shared/ui/ConsentDocument'
import { telemetryApi, telemetryEvents } from '../../shared/api/telemetry-api'
import { enableTelemetryAfterConsent } from '../../shared/lib/telemetry-choice'

type PermName = 'screen' | 'camera' | 'notify'
type PermState = { state: 'idle' | 'opened' | 'granted' | 'denied' | 'requested'; error: string | null }

const permCopy: Record<PermName, { title: string; required: boolean; idle: string; action: string }> = {
  screen: { title: '화면 기록', required: true, idle: '보고 있는 화면이 목표와 맞는지 확인할 때만 써요', action: '설정 열기' },
  camera: { title: '카메라', required: false, idle: '동의한 카메라 분석에 필요해요', action: '허용하기' },
  notify: { title: '알림', required: true, idle: '집중이 흐트러졌을 때 알려 드려요', action: '허용하기' },
}

const idle: PermState = { state: 'idle', error: null }
// 설정 창을 열지 못한 경우다. 직접 여는 길을 알리고, 켠 뒤 ‘다시 확인’·‘다시 보내기’를 누를 수 있게 opened로 둔다.
const SETTINGS_NOT_OPENED: Record<'screen' | 'notify', Notice> = {
  screen: { title: '시스템 설정을 열지 못했어요.', body: '시스템 설정 › 개인정보 보호 및 보안 › 화면 기록에서 직접 켜 주세요.' },
  notify: { title: '시스템 설정을 열지 못했어요.', body: '시스템 설정 › 알림에서 FocusOn을 직접 켜 주세요.' },
}
const NOTIFY_BLOCKED: Record<PermState['state'], string> = {
  idle: '‘허용하기’로 시험 알림을 받은 뒤 ‘보였어요’를 눌러 주세요.',
  requested: '시험 알림이 보였다면 ‘보였어요’를 눌러 주세요.',
  denied: '‘설정 열기’로 알림을 켠 뒤 ‘다시 보내기’를 눌러 주세요.',
  opened: '알림을 허용한 뒤 ‘다시 보내기’를 눌러 주세요.',
  granted: '',
}

// [유지보수] 앱을 다시 켜면 동의 체크가 사라지므로 이 기기에만 잠깐 기억한다. 저장에 성공하면 지운다.
const CONSENT_DRAFT_KEY = `focuson.onboarding.consent-draft:${consentDocument.version}`
type ConsentDraft = { accepted: string[]; cameraConsent: boolean | null }
function readDraft(key: string): ConsentDraft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(key) ?? 'null') as ConsentDraft | null
    return draft && Array.isArray(draft.accepted)
      && requiredConsents.every(({ id }) => draft.accepted.includes(id))
      && (draft.cameraConsent === null || typeof draft.cameraConsent === 'boolean') ? draft : null
  } catch { return null }
}
function writeDraft(key: string, draft: ConsentDraft | null) {
  try {
    if (draft) localStorage.setItem(key, JSON.stringify(draft))
    else localStorage.removeItem(key)
  } catch { /* 저장소를 못 쓰면 다시 켠 뒤 동의만 다시 받는다 */ }
}

// [유지보수] 화면 기록은 macOS가 앱 안에서 허용 창을 띄우지 않는다. 또 켜도 앱을 다시 켜야 허용으로 알려 준다.
// 그래서 시스템 설정을 연 뒤 ‘다시 열기’로 앱을 다시 켠다.
function permText(name: PermName, perm: PermState): string {
  if (perm.error) return perm.error
  if (name === 'screen' && perm.state === 'opened') return 'FocusOn을 켠 뒤 앱을 다시 열어야 적용돼요'
  if (name === 'screen' && perm.state === 'denied') return '아직 꺼져 있어요. 켰다면 ‘다시 열기’를 눌러 주세요'
  // [유지보수] macOS가 알림 허용 여부를 알려 주지 않아 시험 알림을 보내고 사용자에게 보였는지 묻는다.
  if (name === 'notify' && perm.state === 'requested') return '방금 보낸 알림이 보였나요?'
  if (name === 'notify' && perm.state === 'denied') return '알림이 꺼져 있어요. ‘설정 열기’로 켜 주세요'
  if (name === 'notify' && perm.state === 'opened') return '허용한 뒤 ‘다시 보내기’를 눌러 주세요.'
  if (perm.state === 'denied') return '시스템 설정에서 언제든 허용할 수 있어요.'
  return permCopy[name].idle
}

export function PermissionsStep() {
  const router = useRouter()
  const [view, setView] = useState<'consents' | 'permission'>('consents')
  const [accepted, setAccepted] = useState<Set<string>>(new Set())
  const [cameraConsent, setCameraConsent] = useState<boolean | null>(null)
  const [savedConsents, setSavedConsents] = useState<{ draftKey: string; cameraGranted: boolean } | 'error' | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [perms, setPerms] = useState<Record<PermName, PermState>>({ screen: idle, camera: idle, notify: idle })
  const [detail, setDetail] = useState<Detail | null>(null)
  const [prompt, setPrompt] = useState({ text: '시작하려면 동의가 필요해!', error: false })
  const [feedback, setFeedback] = useState<Notice | null>(null)
  const [saving, setSaving] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const guideRef = useRef<HTMLDialogElement>(null)
  const [guide, setGuide] = useState<'screen' | 'notify' | null>(null)

  useEffect(() => {
    let current = true
    void onboardingApi.getSavedConsents(consentDocument.version).then((result) => {
      if (!current) return
      if (!result.success) {
        setSavedConsents('error')
        setFeedback(describeError(result.error, '저장된 동의를 확인하지 못했어요.'))
        return
      }
      const draftKey = `${CONSENT_DRAFT_KEY}:${result.data.userId}`
      const draft = readDraft(draftKey)
      setAccepted(new Set(draft?.accepted ?? result.data.accepted))
      setCameraConsent(draft?.cameraConsent ?? null)
      setSavedConsents({ draftKey, cameraGranted: result.data.cameraGranted })
      if (draft) {
        setView('permission')
        setPrompt({ text: '다시 왔네! 권한 확인할게', error: false })
      }
    })
    return () => { current = false }
  }, [loadAttempt])

  const cameraChecked = cameraConsent ?? (savedConsents !== 'error' && savedConsents?.cameraGranted === true)
  const allAccepted = requiredConsents.every(({ id }) => accepted.has(id))
  const screenReady = perms.screen.state === 'granted'
  const notifyReady = perms.notify.state === 'granted'
  const setPerm = (name: PermName, next: PermState) => setPerms((current) => ({ ...current, [name]: next }))

  function updateConsents(next: Set<string>) {
    setAccepted(next)
    setFeedback(null)
    const ready = requiredConsents.every(({ id }) => next.has(id))
    setPrompt({ text: ready ? '좋아, 다 됐어!' : '시작하려면 동의가 필요해!', error: false })
  }

  function showDetail(next: Detail) {
    setDetail(next)
    dialogRef.current?.showModal()
  }

  function openGuide(kind: 'screen' | 'notify') {
    setGuide(kind)
    guideRef.current?.showModal()
  }

  function closeGuide() {
    guideRef.current?.close()
  }

  function closeGuideOnBackdrop(event: React.MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) closeGuide()
  }

  async function openScreenFromGuide() {
    closeGuide()
    if (perms.screen.state === 'idle') await runPerm('screen')
    else await openScreenSettingsAgain()
  }

  async function openNotifyFromGuide() {
    closeGuide()
    if (perms.notify.state === 'idle') {
      await runPerm('notify')
      return
    }
    setFeedback(null)
    const result = await onboardingApi.openNotificationSettings()
    if (!result.success || !result.data.opened) {
      if (perms.notify.state === 'granted') setFeedback(SETTINGS_NOT_OPENED.notify)
      else failPerm('notify', 'opened', SETTINGS_NOT_OPENED.notify)
      return
    }
    if (perms.notify.state === 'granted') return
    setPerm('notify', { state: 'opened', error: null })
    setPrompt({ text: '설정에서 켜고 돌아와 줘!', error: false })
  }

  function failPerm(name: PermName, state: PermState['state'], notice: Notice) {
    setPerm(name, { state, error: `${notice.title} ${notice.body}` })
    setPrompt({ text: '권한을 확인하지 못했어.', error: true })
  }

  // [유지보수] 시스템 설정에서 돌아오면(창 포커스) 화면 기록 상태를 조용히 다시 확인한다.
  const recheckScreen = useCallback(async (silent: boolean) => {
    const result = await onboardingApi.checkScreenRecording()
    const setScreen = (next: PermState) => setPerms((current) => ({ ...current, screen: next }))
    if (!result.success) {
      if (!silent) {
        const notice = describeError(result.error, '화면 기록 권한을 확인하지 못했어요.')
        setScreen({ state: 'opened', error: `${notice.title} ${notice.body}` })
        setPrompt({ text: '권한을 확인하지 못했어.', error: true })
      }
      return
    }
    if (result.data.granted) {
      setScreen({ state: 'granted', error: null })
      setPrompt({ text: '좋아, 준비됐어!', error: false })
    } else if (!silent) {
      setScreen({ state: 'denied', error: null })
      setPrompt({ text: '아직 꺼져 있는 것 같아.', error: false })
    }
  }, [])

  // [유지보수] 이 기기에서 이미 시험 알림을 확인했다면 다시 묻지 않는다(설정·집중 준비에서 확인한 경우 포함).
  useEffect(() => {
    if (view !== 'permission') return
    void onboardingApi.getNotificationStatus().then((result) => {
      if (result.success && result.data.confirmed) setPerms((current) => current.notify.state === 'idle' ? { ...current, notify: { state: 'granted', error: null } } : current)
    })
  }, [view])

  useEffect(() => {
    if (view !== 'permission') return
    queueMicrotask(() => { void recheckScreen(true) })
    const onFocus = () => { void recheckScreen(true) }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [view, recheckScreen])

  async function runPerm(name: PermName) {
    setFeedback(null)
    const current = perms[name]
    if (name === 'screen' && current.state === 'idle') {
      const result = await onboardingApi.openScreenRecordingSettings()
      if (!result.success || !result.data.opened) return failPerm(name, 'opened', SETTINGS_NOT_OPENED.screen)
      setPerm(name, { state: 'opened', error: null })
      setPrompt({ text: '켠 다음 다시 열어 줘!', error: false })
      return
    }
    if (name === 'camera') {
      const result = await onboardingApi.requestCamera()
      if (!result.success) return failPerm(name, current.state, describeError(result.error, '카메라 권한을 요청하지 못했어요.'))
      setPerm(name, { state: result.data.granted ? 'granted' : 'denied', error: null })
      if (result.data.granted) setPrompt({ text: '카메라도 준비됐어!', error: false })
      return
    }
    if (current.state === 'denied') {
      const result = await onboardingApi.openNotificationSettings()
      if (!result.success || !result.data.opened) return failPerm(name, 'opened', SETTINGS_NOT_OPENED.notify)
      setPerm(name, { state: 'opened', error: null })
      setPrompt({ text: '설정에서 켜고 돌아와 줘!', error: false })
      return
    }
    const result = await onboardingApi.requestNotifications()
    // Main은 실패해도 '꺼져 있음'으로 답한다. 여기로 오면 앱과 화면 연결이 끊긴 것이라 다시 열기를 안내한다.
    if (!result.success) return failPerm(name, current.state, { title: '시험 알림을 보내지 못했어요.', body: '앱을 다시 연 뒤 시도해 주세요.' })
    setPerm(name, { state: result.data.requested ? 'requested' : 'denied', error: null })
    setPrompt(result.data.requested ? { text: '알림이 왔는지 봐 줘!', error: false } : { text: '알림이 꺼져 있나 봐', error: false })
  }

  async function openScreenSettingsAgain() {
    setFeedback(null)
    const result = await onboardingApi.openScreenRecordingSettings()
    if (!result.success || !result.data.opened) {
      setPerms((current) => current.screen.state === 'granted' ? current : { ...current, screen: { state: 'opened', error: SETTINGS_NOT_OPENED.screen.title + ' ' + SETTINGS_NOT_OPENED.screen.body } })
      setFeedback(SETTINGS_NOT_OPENED.screen)
    }
  }

  // 이미 반영됐으면 다시 켜지 않는다. 아니면 앱을 다시 켜고, 돌아오면 이 화면에서 다시 확인한다.
  async function relaunchForScreen() {
    setFeedback(null)
    const status = await onboardingApi.checkScreenRecording()
    if (status.success && status.data.granted) {
      setPerm('screen', { state: 'granted', error: null })
      setPrompt({ text: '좋아, 준비됐어!', error: false })
      return
    }
    const result = await onboardingApi.relaunchApp()
    if (!result.success) failPerm('screen', 'opened', { title: '앱을 다시 열지 못했어요.', body: 'FocusOn을 직접 종료한 뒤 다시 열어 주세요.' })
  }

  async function answerNotification(seen: boolean) {
    setFeedback(null)
    const saved = await onboardingApi.confirmNotification(seen)
    if (!saved.success && seen) {
      setFeedback({ title: '알림 확인을 저장하지 못했어요.', body: '‘보였어요’를 다시 눌러 주세요.' })
      return
    }
    setPerm('notify', { state: seen ? 'granted' : 'denied', error: null })
    setPrompt(seen ? { text: '알림도 준비됐어!', error: false } : { text: '설정에서 알림을 켜 줘.', error: false })
  }

  async function goNext() {
    if (savedConsents === 'error') {
      setFeedback(null)
      setSavedConsents(null)
      setLoadAttempt((attempt) => attempt + 1)
      return
    }
    if (!savedConsents || saving) return
    if (view === 'consents') {
      if (!allAccepted) {
        setFeedback({ title: '필수 항목에 동의해 주세요.', body: '필수 항목 3개에 모두 동의해야 시작할 수 있어요.', info: true })
        return
      }
      // 개인정보 처리방침에 포함된 사용 통계를 켠다. 저장하지 못해도 온보딩은 막지 않는다.
      void enableTelemetryAfterConsent(telemetryApi)
      setView('permission')
      writeDraft(savedConsents.draftKey, { accepted: [...accepted], cameraConsent })
      setFeedback(null)
      setPrompt({ text: '권한 두 개만 켜 주면 돼', error: false })
      return
    }
    if (!screenReady) {
      setFeedback({ title: '화면 기록 권한이 필요해요.', body: perms.screen.state === 'idle' ? '‘설정 열기’로 시스템 설정을 열어 화면 기록을 켜 주세요.' : '시스템 설정에서 화면 기록을 켠 뒤 ‘다시 열기’를 눌러 주세요.', info: true })
      return
    }
    if (!notifyReady) {
      setFeedback({ title: '알림 권한이 필요해요.', body: NOTIFY_BLOCKED[perms.notify.state], info: true })
      return
    }
    setSaving(true)
    const result = await onboardingApi.savePermissionsStep({ consents: [...accepted], cameraConsent })
    setSaving(false)
    if (!result.success) {
      setFeedback(describeError(result.error, '동의와 권한을 저장하지 못했어요.'))
      return
    }
    telemetryEvents.permissionsDone()
    writeDraft(savedConsents.draftKey, null)
    router.push('/onboarding/sites/')
  }

  const visiblePerms: PermName[] = cameraChecked ? ['screen', 'camera', 'notify'] : ['screen', 'notify']

  return (
    <OnboardingShell
      currentStep={2}
      poki={view === 'consents' ? '/design/poki-consent.webp' : '/design/poki-key.webp'}
      prompt={prompt.text}
      promptError={prompt.error}
      backHref={view === 'consents' ? '/onboarding/extension/' : undefined}
      onBack={view === 'permission' && savedConsents && savedConsents !== 'error' ? () => { writeDraft(savedConsents.draftKey, null); setView('consents'); setFeedback(null); setPrompt({ text: '시작하려면 동의가 필요해!', error: false }) } : undefined}
      feedback={feedback}
      next={{ label: savedConsents === 'error' ? '다시 확인' : '다음', blocked: savedConsents !== 'error' && (view === 'consents' ? !allAccepted : !(screenReady && notifyReady)), busy: saving, onClick: () => { void goNext() } }}
    >
      {savedConsents === null ? <p role="status">저장된 동의를 확인하고 있어요.</p> : savedConsents === 'error' ? null : view === 'consents' ? (
        <div className="consents">
          <p className="substep">필수 동의 <span>1 / 2</span></p>
          <ul className="choice-list">
            <li>
              <button className="choice all" type="button" role="checkbox" aria-checked={allAccepted} onClick={() => updateConsents(allAccepted ? new Set() : new Set(requiredConsents.map(({ id }) => id)))}>
                <span className="check" aria-hidden="true">✓</span>
                <span className="choice-text"><strong>모두 동의하기</strong></span>
              </button>
            </li>
            <li className="divider" aria-hidden="true" />
            {requiredConsents.map((consent) => {
              const checked = accepted.has(consent.id)
              return (
                <li key={consent.id}>
                  <button
                    className="choice"
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => {
                      const next = new Set(accepted)
                      if (checked) next.delete(consent.id)
                      else next.add(consent.id)
                      updateConsents(next)
                    }}
                  >
                    <span className="check" aria-hidden="true">✓</span>
                    <span className="choice-text"><strong>{consent.title}</strong>{consent.summary ? <small>{consent.summary}</small> : null}</span>
                    <span className="tag required">필수</span>
                  </button>
                  <button className="detail-link" type="button" onClick={() => showDetail(consent.detail)}>자세히</button>
                </li>
              )
            })}
            <li className="optional-label">선택 동의</li>
            <li>
              <button
                className="choice"
                type="button"
                role="checkbox"
                aria-checked={cameraChecked}
                onClick={() => {
                  const on = !cameraChecked
                  setCameraConsent(on === savedConsents.cameraGranted ? null : on)
                  if (!on) setPerm('camera', idle)
                  setPrompt({ text: on ? '카메라도 같이 볼게!' : '카메라는 안 켜도 괜찮아!', error: false })
                }}
              >
                <span className="check" aria-hidden="true">✓</span>
                <span className="choice-text"><strong>카메라 분석</strong><small>얼굴·시선을 기기 안에서만 분석해요. 영상은 저장하지 않아요.</small></span>
                <span className="tag">선택</span>
              </button>
              <button className="detail-link" type="button" onClick={() => showDetail(cameraDetail)}>자세히</button>
            </li>
          </ul>
        </div>
      ) : (
        <>
          <p className="substep">권한 확인 <span>2 / 2</span></p>
          <ul className="perm-list">
            {visiblePerms.map((name) => {
              const perm = perms[name]
              const copy = permCopy[name]
              const action = name === 'notify' && perm.state === 'denied' ? '설정 열기'
                  : name === 'notify' && perm.state === 'opened' ? '다시 보내기' : copy.action
              return (
                <li className="perm" data-state={perm.state} key={name}>
                  <span className="perm-state" aria-hidden="true">{perm.state === 'denied' ? '!' : '✓'}</span>
                  <span className="choice-text">
                    <span className="perm-title-row">
                      <strong>{copy.title} <span className={`tag${copy.required ? ' required' : ''}`}>{copy.required ? '필수' : '선택'}</span></strong>
                      {name !== 'camera' ? (
                        <button className="perm-guide-btn" type="button" aria-label={`${copy.title} 3초 설정 가이드 보기`} onClick={() => openGuide(name)}>3초 가이드</button>
                      ) : null}
                    </span>
                    <small className={`perm-desc${perm.error ? ' is-error' : ''}`} aria-live="polite">{permText(name, perm)}</small>
                  </span>
                  {perm.state === 'granted'
                    ? <span className="perm-done">허용됨</span>
                    : name === 'screen' && perm.state !== 'idle'
                      ? (
                        <span className="perm-answer">
                          <button className="btn btn-ghost perm-action" type="button" onClick={() => { void openScreenSettingsAgain() }}>설정 열기</button>
                          <button className="btn btn-primary perm-action" type="button" onClick={() => { void relaunchForScreen() }}>다시 열기</button>
                        </span>
                      )
                    : name === 'notify' && perm.state === 'requested'
                      ? (
                        <span className="perm-answer">
                          <button className="btn btn-ghost perm-action" type="button" onClick={() => { void answerNotification(false) }}>안 보였어요</button>
                          <button className="btn btn-primary perm-action" type="button" onClick={() => { void answerNotification(true) }}>보였어요</button>
                        </span>
                      )
                      : <button className="btn btn-ghost perm-action" type="button" onClick={() => { void runPerm(name) }}>{action}</button>}
                </li>
              )
            })}
          </ul>
          {perms.screen.state === 'opened' || perms.screen.state === 'denied' ? (
            <p className="perm-path-strip"><span>시스템 설정</span> › <span>개인정보 보호 및 보안</span> › <span>화면 기록</span> › <b>FocusOn 켜기</b> › <b>다시 열기</b></p>
          ) : null}
          {perms.notify.state === 'opened' || perms.notify.state === 'denied' ? (
            <p className="perm-path-strip"><span>시스템 설정</span> › <span>알림</span> › <span>FocusOn</span> › <b>알림 허용 켜기</b> › <b>다시 보내기</b></p>
          ) : null}
          <p className="perm-note">화면 원본과 캡처는 저장하지 않아요.</p>
        </>
      )}

      <dialog className="consent-dialog" ref={dialogRef} aria-labelledby="consent-dialog-title" onClose={() => setDetail(null)}>
        {detail ? (
          <>
            <ConsentDocument docs={[detail]} titleId="consent-dialog-title" />
            <form method="dialog"><button className="btn btn-primary" type="submit">확인</button></form>
          </>
        ) : null}
      </dialog>
      <dialog className="consent-dialog guide-dialog" ref={guideRef} aria-labelledby="perm-guide-title" onClick={closeGuideOnBackdrop} onClose={() => setGuide(null)}>
        {guide === 'screen' ? (
          <>
            <div className="guide-head">
              <h2 id="perm-guide-title">화면 기록 3초 가이드</h2>
              <span className="guide-pill">3단계 · 약 3초</span>
            </div>
            <svg className="guide-visual" viewBox="0 0 360 132" role="img" aria-label="macOS 시스템 설정 그림입니다. 왼쪽 목록에서 개인정보 보호 및 보안이 선택되어 있고, 오른쪽 화면 기록 목록의 FocusOn 스위치가 켜진 모습을 가리킵니다.">
              <rect className="gv-window" x="2" y="2" width="356" height="128" rx="12" />
              <line className="gv-line" x1="112" y1="2" x2="112" y2="130" />
              <rect className="gv-item" x="10" y="14" width="94" height="20" rx="6" />
              <text className="gv-text" x="18" y="28">Wi‑Fi</text>
              <rect className="gv-active" x="10" y="40" width="94" height="26" rx="6" />
              <text className="gv-active-text" x="16" y="57">개인정보 보호 및 보안</text>
              <text className="gv-title" x="126" y="26">화면 기록</text>
              <rect className="gv-field" x="126" y="40" width="222" height="26" rx="8" />
              <text className="gv-text" x="138" y="57">Safari</text>
              <rect className="gv-switch-off" x="310" y="45" width="28" height="16" rx="8" />
              <circle className="gv-knob" cx="317" cy="53" r="6" />
              <rect className="gv-field" x="126" y="74" width="222" height="26" rx="8" />
              <text className="gv-title" x="138" y="91">FocusOn</text>
              <rect className="gv-switch-on" x="310" y="79" width="28" height="16" rx="8" />
              <circle className="gv-knob" cx="331" cy="87" r="6" />
              <rect className="gv-ring" x="302" y="72" width="44" height="30" rx="15" />
              <rect className="gv-callout" x="214" y="108" width="108" height="18" rx="9" />
              <text className="gv-badge-text" x="268" y="121">여기를 켜요</text>
            </svg>
            <ol className="guide-steps">
              <li><span className="guide-step-copy"><strong>목록에서 <b>FocusOn</b> 스위치를 켜 주세요.</strong></span></li>
              <li><span className="guide-step-copy"><strong>Mac 암호 또는 Touch ID로 확인해 주세요.</strong></span></li>
              <li><span className="guide-step-copy"><strong>FocusOn으로 돌아와 <b>‘다시 열기’</b>를 눌러 주세요.</strong><small>macOS는 앱을 다시 열어야 권한이 적용돼요.</small></span></li>
            </ol>
            <div className="guide-dialog-actions">
              <button className="btn btn-primary" type="button" onClick={() => { void openScreenFromGuide() }}>화면 기록 설정 열기</button>
              <button className="btn btn-ghost" type="button" onClick={closeGuide}>닫기</button>
            </div>
          </>
        ) : guide === 'notify' ? (
          <>
            <div className="guide-head">
              <h2 id="perm-guide-title">알림 3초 가이드</h2>
              <span className="guide-pill">3단계 · 약 3초</span>
            </div>
            <svg className="guide-visual" viewBox="0 0 360 132" role="img" aria-label="macOS 시스템 설정 알림 화면 그림입니다. 왼쪽 목록에서 알림이 선택되어 있고, 오른쪽에 FocusOn의 알림 허용 스위치가 켜져 있으며 배너 스타일이 강조되어 있습니다.">
              <rect className="gv-window" x="2" y="2" width="356" height="128" rx="12" />
              <line className="gv-line" x1="112" y1="2" x2="112" y2="130" />
              <rect className="gv-item" x="10" y="14" width="94" height="20" rx="6" />
              <text className="gv-text" x="18" y="28">Wi‑Fi</text>
              <rect className="gv-active" x="10" y="40" width="94" height="26" rx="6" />
              <text className="gv-active-text" x="16" y="57">알림</text>
              <text className="gv-title" x="126" y="26">FocusOn</text>
              <text className="gv-text" x="126" y="54">알림 허용</text>
              <rect className="gv-switch-on" x="310" y="44" width="28" height="16" rx="8" />
              <circle className="gv-knob" cx="331" cy="52" r="6" />
              <rect className="gv-ring" x="302" y="37" width="44" height="30" rx="15" />
              <rect className="gv-field" x="126" y="76" width="64" height="42" rx="8" />
              <text className="gv-text" x="158" y="101" textAnchor="middle">없음</text>
              <rect className="gv-field gv-tile-on" x="200" y="76" width="64" height="42" rx="8" />
              <text className="gv-title" x="232" y="101" textAnchor="middle">배너</text>
              <rect className="gv-field" x="274" y="76" width="64" height="42" rx="8" />
              <text className="gv-text" x="306" y="101" textAnchor="middle">알림</text>
            </svg>
            <ol className="guide-steps">
              <li><span className="guide-step-copy"><strong>알림 목록에서 <b>FocusOn</b>을 선택해 주세요.</strong></span></li>
              <li><span className="guide-step-copy"><strong><b>알림 허용</b>을 켜고 알림 스타일을 ‘배너’ 또는 ‘알림’으로 두세요.</strong></span></li>
              <li><span className="guide-step-copy"><strong>앱으로 돌아와 <b>‘다시 보내기’</b>를 누른 뒤 알림이 보이면 <b>‘보였어요’</b>를 눌러 주세요.</strong></span></li>
            </ol>
            <div className="guide-dialog-actions">
              <button className="btn btn-primary" type="button" onClick={() => { void openNotifyFromGuide() }}>
                {perms.notify.state === 'idle' ? '시험 알림 보내기' : '알림 설정 열기'}
              </button>
              <button className="btn btn-ghost" type="button" onClick={closeGuide}>닫기</button>
            </div>
          </>
        ) : null}
      </dialog>
    </OnboardingShell>
  )
}
