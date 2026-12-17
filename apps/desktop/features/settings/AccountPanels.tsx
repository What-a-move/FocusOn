'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { errorText } from '../../shared/lib/error-text'
import { requiredConsents, screenAnalysisSummary } from '../../shared/lib/consent-docs'
import { ConsentDocument } from '../../shared/ui/ConsentDocument'
import { onboardingApi } from '../../shared/api/onboarding-api'
import { Skel, SkelPack } from './SettingsSkeleton'
import { useSkeletonGate } from '../../shared/hooks/useSkeletonGate'
import { LoadError, failText, knownNickname, type Toast } from '../../shared/ui/SettingsShell'
import { telemetryApi } from '../../shared/api/telemetry-api'
import { settingsApi, type ConsentList, type DeviceStatus } from '../../shared/api/settings-api'

// 디자인 원본: FocusOn-design/settings.html 계정(D25)·기기 연결(D24) 패널. 철회·해제·삭제는 오류가 아니므로 빨간색을 쓰지 않는다(결정 031).
type Load<T> = { status: 'loading' } | { status: 'error'; code: string } | { status: 'ready'; data: T }
type ShowToast = (toast: Toast) => void
const NICKNAME = /^[가-힣A-Za-z0-9]{2,12}$/u
const dateText = (value: string) => new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric' }).format(new Date(value))
// 연결 상태 한 줄이 좁은 창에서도 버튼과 겹치지 않게, 오늘이면 시각만 쓴다.
const checkedText = (value: string) => {
  const at = new Date(value)
  const today = at.toDateString() === new Date().toDateString()
  return new Intl.DateTimeFormat('ko-KR', today ? { hour: 'numeric', minute: '2-digit' } : { month: 'long', day: 'numeric' }).format(at)
}

/** 확인 창 하나를 여러 동작이 함께 쓴다. 고른 동작은 확인을 누를 때만 실행한다. */
type Confirm = { title: string; body: string; action: string; run: () => Promise<void> }
function useConfirm(): [(confirm: Confirm) => void, ReactNode] {
  const ref = useRef<HTMLDialogElement>(null)
  const [pending, setPending] = useState<Confirm | null>(null)
  const open = (confirm: Confirm) => { setPending(confirm); ref.current?.showModal() }
  const dialog = <dialog ref={ref} className="fo-dialog" aria-labelledby="confirm-title" aria-describedby="confirm-copy" onClose={() => setPending(null)}>
    <h2 id="confirm-title">{pending?.title}</h2>
    <p id="confirm-copy">{pending?.body}</p>
    <div className="fo-dialog-actions">
      <button className="fo-button fo-button-ghost" type="button" onClick={() => ref.current?.close()}>취소</button>
      <button className="fo-button fo-button-primary" type="button" onClick={() => { const item = pending; ref.current?.close(); if (item) void item.run() }}>{pending?.action}</button>
    </div>
  </dialog>
  return [open, dialog]
}

/** 계정: 닉네임 · 동의 내역 · 화면 분석 동의 · 로그아웃 · 계정 삭제. */
export function AccountPanel({ showToast }: { showToast: ShowToast }) {
  const router = useRouter()
  const [nickname, setNickname] = useState(knownNickname)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [nameError, setNameError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [consents, setConsents] = useState<Load<ConsentList>>({ status: 'loading' })
  const showConsentSkeleton = useSkeletonGate(consents.status === 'loading')
  // 오류는 바로 보이고, 모양이 켜졌으면 데이터가 와도 잠깐 유지한다. 동의 두 줄이 한 묶음으로 바뀐다.
  const consentSkeleton = consents.status !== 'error' && (consents.status === 'loading' || showConsentSkeleton)
  const docsRef = useRef<HTMLDialogElement>(null)
  const [confirm, confirmDialog] = useConfirm()

  useEffect(() => {
    const auth = window.focusOn?.auth
    if (!auth) return
    void auth.getSession().then((result) => { if (result.success && result.data.user?.nickname) setNickname(result.data.user.nickname) })
    return auth.onSessionChanged((snapshot) => { if (snapshot.user?.nickname) setNickname(snapshot.user.nickname) })
  }, [])

  const load = useCallback(async () => {
    setConsents({ status: 'loading' })
    const result = await settingsApi.getConsents()
    setConsents(result.success ? { status: 'ready', data: result.data } : { status: 'error', code: result.error.code })
  }, [])
  useEffect(() => { queueMicrotask(() => { void load() }) }, [load])

  async function saveName() {
    const value = draft.trim()
    if (!NICKNAME.test(value)) { setNameError(value.length < 2 ? '2자 이상 입력해 주세요.' : '2~12자의 한글·영문·숫자만 쓸 수 있어요.'); return }
    if (value === nickname) { setEditing(false); return }
    setSaving(true)
    const result = await onboardingApi.saveNickname(value)
    setSaving(false)
    if (!result.success) {
      setNameError(result.error.code === 'PROFILE_NICKNAME_DUPLICATE' ? '이미 사용 중인 닉네임이에요. 다른 이름을 적어 주세요.' : `저장하지 못했어요. ${errorText(result.error)}`)
      return
    }
    setEditing(false)
    showToast({ text: '닉네임을 바꿨어요' })
  }

  async function setScreenConsent(granted: boolean) {
    const result = await settingsApi.setScreenConsent(granted)
    if (!result.success) return showToast({ error: true, text: failText(result.error.code, granted ? '동의하지' : '철회하지') })
    setConsents({ status: 'ready', data: result.data })
    showToast({ text: granted ? '화면 분석에 다시 동의했어요' : '화면 분석 동의를 철회했어요' })
  }

  async function logout() {
    const result = await window.focusOn?.auth.logout()
    // 서버 로그아웃이 실패하면 로그인이 남아 있으므로 첫 화면으로 보내지 않는다.
    if (!result?.success) return showToast({ error: true, text: failText(result?.error.code ?? 'LOCAL_APP_ERROR', '로그아웃하지') })
    router.replace('/')
  }

  async function deleteAccount() {
    if (deleting) return
    setDeleting(true)
    const result = await window.focusOn?.auth.deleteAccount()
    setDeleting(false)
    if (!result?.success) return showToast({ error: true, text: failText(result?.error.code ?? 'LOCAL_APP_ERROR', '계정을 삭제하지') })
    await telemetryApi.setEnabled(false) // 삭제 약속(결정 059): 통계 전송을 끄고 기기 큐를 지운다. 실패는 삼켜진다.
    router.replace('/')
  }

  const screen = consents.status === 'ready' ? consents.data.items.find((item) => item.type === 'SCREEN_ANALYSIS') : undefined

  return <>
    <div className="fo-account-hero">
      <span className="fo-account-avatar" aria-hidden="true" />
      <div className="fo-row-copy">
        {editing ? <>
          <input className={`fo-text-input${nameError ? ' is-error' : ''}`} type="text" maxLength={12} autoComplete="off" autoFocus aria-label="새 닉네임" aria-describedby="name-hint" aria-invalid={Boolean(nameError)} value={draft}
            onChange={(event) => { setDraft(event.target.value); setNameError('') }} onKeyDown={(event) => { if (event.key === 'Enter') void saveName(); if (event.key === 'Escape') setEditing(false) }} />
          <small id="name-hint" className={nameError ? 'fo-hint is-error' : ''} role={nameError ? 'alert' : undefined}>{nameError || '2~12자 · 한글·영문·숫자'}</small>
        </> : <><strong className="fo-account-name">{nickname}</strong><small>Google 계정</small></>}
      </div>
      {editing ? <div className="fo-account-actions">
        <button className="fo-small-btn" type="button" onClick={() => setEditing(false)} disabled={saving}>취소</button>
        <button className="fo-small-btn" type="button" onClick={() => { void saveName() }} disabled={saving}>{saving ? '저장 중…' : '저장'}</button>
      </div> : <button className="fo-small-btn" type="button" onClick={() => { setDraft(nickname); setNameError(''); setEditing(true) }}>닉네임 변경</button>}
    </div>

    {consents.status === 'error' ? <LoadError compact code={consents.code} what="동의 내역을" onRetry={() => { void load() }} /> : <div className="fo-group">
      <h2 className="fo-group-title">동의</h2>
      <SkelPack mixed show={showConsentSkeleton} text="동의 내역을 불러오고 있어요.">
      <div className="fo-card">
        <div className="fo-row">
          <div className="fo-row-copy"><strong>동의 내역</strong></div>
          <span className="fo-row-value">{consentSkeleton ? <Skel w={120} h={18} /> : screen?.granted ? '필수 3개 모두 동의' : '화면 분석 철회함'}</span>
          <button className="fo-small-btn" type="button" onClick={() => { docsRef.current?.showModal(); docsRef.current?.scrollTo(0, 0) }}>전문 보기</button>
        </div>
        <div className="fo-row">
          {consentSkeleton ? <>
            <div className="fo-row-copy"><strong>화면 분석 동의</strong></div>
            <Skel w={62} h={38} />
          </> : screen?.granted === false ? <>
            <div className="fo-row-copy"><strong>화면 분석 동의</strong><span className="fo-error-line">{screen.withdrawnAt ? `${dateText(screen.withdrawnAt)}에 철회 · ` : ''}다시 동의해야 새 집중을 시작할 수 있어요</span></div>
            <button className="fo-small-btn" type="button" onClick={() => confirm({ title: '화면 분석에 다시 동의할까요?', body: screenAnalysisSummary, action: '동의하기', run: () => setScreenConsent(true) })}>다시 동의</button>
          </> : <>
            <div className="fo-row-copy"><strong>화면 분석 동의</strong></div>
            <button className="fo-small-btn" type="button" onClick={() => confirm({ title: '화면 분석 동의를 철회할까요?', body: '다시 동의할 때까지 새 집중을 시작할 수 없고, 홈 대신 동의 화면이 열려요. 이미 남은 집중 기록은 그대로예요.', action: '철회하기', run: () => setScreenConsent(false) })}>철회</button>
          </>}
        </div>
      </div>
      </SkelPack>
    </div>}

    <div className="fo-card">
      <div className="fo-row">
        <div className="fo-row-copy"><strong>로그아웃</strong></div>
        <button className="fo-small-btn" type="button" disabled={deleting} onClick={() => confirm({ title: '로그아웃할까요?', body: '다시 쓰려면 Google로 로그인해야 해요.', action: '로그아웃', run: logout })}>로그아웃</button>
      </div>
      <div className="fo-row">
        <div className="fo-row-copy"><strong>계정 삭제</strong></div>
        <button className="fo-small-btn" type="button" disabled={deleting} onClick={() => confirm({
          title: '계정을 삭제할까요?',
          body: '모든 기기에서 로그아웃되고 닉네임이 해제돼요. 학습 기록은 24시간 뒤 삭제되며 동의 이력은 3년간 보관돼요. 같은 Google 계정으로 다시 로그인하면 새 계정으로 시작해요.',
          action: '삭제하기',
          run: deleteAccount,
        })}>{deleting ? '삭제 중…' : '계정 삭제'}</button>
      </div>
    </div>

    <dialog ref={docsRef} className="fo-dialog fo-docs-dialog" aria-labelledby="docs-title">
      <ConsentDocument docs={requiredConsents.map(({ detail }) => detail)} titleId="docs-title" />
      <div className="fo-dialog-actions single"><button className="fo-button fo-button-ghost" type="button" onClick={() => docsRef.current?.close()}>닫기</button></div>
    </dialog>
    {confirmDialog}
  </>
}

const POLL_MS = 3000
// 해제 뒤 같은 설치로 다시 연결하면 deviceId가 같고 lastUsedAt만 새로 찍혀서, 둘을 함께 비교한다.
const pairingKey = (device: DeviceStatus['extension']) => device ? `${device.deviceId}|${device.lastUsedAt ?? ''}` : null

/** 기기 연결: 이 Mac에 연결된 Chrome 확장 상태 · 새 연결 코드 · 연결 해제. */
export function DevicesPanel({ showToast }: { showToast: ShowToast }) {
  const [view, setView] = useState<Load<DeviceStatus>>({ status: 'loading' })
  const showSkeleton = useSkeletonGate(view.status === 'loading')
  const skeleton = view.status !== 'error' && (view.status === 'loading' || showSkeleton)
  const [code, setCode] = useState<{ value: string; expiresAt: number; pairedBefore: string | null } | null>(null)
  const [issuing, setIssuing] = useState(false)
  const [now, setNow] = useState(0)
  const [copied, setCopied] = useState(false)
  const [confirm, confirmDialog] = useConfirm()

  const load = useCallback(async () => {
    const result = await settingsApi.getDevices()
    setView(result.success ? { status: 'ready', data: result.data } : { status: 'error', code: result.error.code })
    return result
  }, [])
  useEffect(() => { queueMicrotask(() => { void load() }) }, [load])

  // 코드를 보여 주는 동안 3초마다 연결됐는지 확인한다. 연결되면 코드를 닫는다.
  // ponytail: 실시간 알림 채널이 생기면 polling 대신 구독으로 바꾼다.
  useEffect(() => {
    if (!code) return
    // 이 코드에 대한 확인만 반영한다. 코드를 닫거나 새로 받으면 늦게 온 결과는 버리고, 확인 요청은 겹치지 않게 한다.
    let active = true
    let checking = false
    const tick = setInterval(() => {
      const current = Date.now()
      setNow(current)
      if (current >= code.expiresAt) setCode(null)
    }, 1000)
    const poll = setInterval(() => {
      if (checking) return
      checking = true
      void settingsApi.getDevices().then((result) => {
        checking = false
        // 코드를 받을 때 이미 연결돼 있던 기기는 새 연결로 치지 않는다.
        if (!active || !result.success || !result.data.extension || pairingKey(result.data.extension) === code.pairedBefore) return
        setView({ status: 'ready', data: result.data })
        setCode(null)
        showToast({ text: 'Chrome 확장과 연결됐어요' })
        // 해제로 미완료가 됐던 온보딩 상태를 서버 기준으로 다시 맞춘다. 그래야 홈이 동의·연결 화면으로 가지 않는다.
        void onboardingApi.getReadiness()
      })
    }, POLL_MS)
    return () => { active = false; clearInterval(tick); clearInterval(poll) }
  }, [code, showToast])

  async function issue() {
    setIssuing(true)
    // 화면 상태가 낡았을 수 있어 현재 연결을 다시 읽는다. 읽지 못하면 화면 상태로 대신한다(코드 발급은 막지 않는다).
    const [result, current] = await Promise.all([onboardingApi.issuePairingCode(), settingsApi.getDevices()])
    setIssuing(false)
    if (!result.success) return showToast({ error: true, text: failText(result.error.code, '연결 코드를 받지') })
    setNow(Date.now())
    const before = current.success ? current.data.extension : view.status === 'ready' ? view.data.extension : null
    setCode({ value: result.data.code, expiresAt: Date.parse(result.data.expiresAt), pairedBefore: pairingKey(before) })
  }

  async function copyCode(value: string) {
    try {
      // 확장 입력칸은 하이픈이 있어도 받는다. 화면에 보이는 형식 그대로 복사한다(온보딩과 같음).
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      showToast({ text: '복사하지 못했어요. 코드를 보고 직접 입력해 주세요.' })
    }
  }

  async function unlink(deviceId: string) {
    const result = await settingsApi.unlinkExtension(deviceId)
    if (!result.success) return showToast({ error: true, text: failText(result.error.code, '연결을 해제하지') })
    setView({ status: 'ready', data: result.data })
    showToast({ text: 'Chrome 확장 연결을 해제했어요' })
  }

  if (view.status === 'error') return <LoadError poki={false} code={view.code} what="기기 연결을" onRetry={() => { setView({ status: 'loading' }); void load() }} />
  const extension = view.status === 'ready' ? view.data.extension : null
  const left = code ? Math.max(0, Math.ceil((code.expiresAt - now) / 1000)) : 0

  return <>
    <div className="fo-card fo-device-card">
      <div className="fo-device">
        <Image className="fo-device-icon is-app" src="/design/focuson-app-icon.webp" alt="" width={56} height={56} />
        <div className="fo-row-copy">
          <strong>Chrome 확장 프로그램</strong>
          {skeleton ? <SkelPack mixed show={showSkeleton} text="연결 상태를 확인하고 있어요."><Skel w={150} h={21} round /></SkelPack>
            : <span className={`fo-badge ${extension ? 'ok' : 'bad'}`}>{extension ? (extension.lastUsedAt ? `연결됨 · ${checkedText(extension.lastUsedAt)} 확인` : '연결됨') : '연결 안 됨'}</span>}
        </div>
        <button className="fo-button fo-button-primary" type="button" onClick={() => { void issue() }} disabled={issuing || view.status !== 'ready'}>{issuing ? '받는 중…' : code ? '새 코드 받기' : '코드 받기'}</button>
      </div>
      {code && <div className="fo-link-code" role="status">
        {/* 온보딩 연결 코드와 같은 글자 칸(#257). */}
        <div className="fo-code-tiles" aria-label={`연결 코드 ${code.value}`}>
          {[...code.value].map((character, index) => <span key={index} className={character === '-' ? 'dash' : undefined} aria-hidden="true">{character}</span>)}
        </div>
        <div className="fo-code-copy"><span>Chrome 툴바의 FocusOn 아이콘을 눌러 입력해 주세요</span><span>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} 남음 · 한 번만 쓸 수 있어요</span></div>
        <div className="fo-link-actions">
          <button className="fo-small-btn" type="button" onClick={() => { void copyCode(code.value) }} aria-live="polite">{copied ? '복사했어요' : '복사'}</button>
          <button className="fo-small-btn" type="button" onClick={() => setCode(null)}>닫기</button>
        </div>
      </div>}
    </div>
    {extension && <div className="fo-card">
      <div className="fo-row">
        <div className="fo-row-copy"><strong>연결 해제</strong></div>
        <button className="fo-small-btn" type="button" onClick={() => confirm({ title: 'Chrome 확장 연결을 해제할까요?', body: '해제하면 다시 연결할 때까지 새 집중을 시작할 수 없어요. 새 연결 코드로 언제든 다시 연결할 수 있어요.', action: '해제하기', run: () => unlink(extension.deviceId) })}>해제</button>
      </div>
    </div>}
    {confirmDialog}
  </>
}
