'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import Link from 'next/link'
import type { LearningMessenger } from '../../electron/shared/session-contract.cjs'
import { sessionApi } from '../../shared/api/session-api'
import { getInstalledLearningMessengers, MESSENGER_PRIVACY_NOTE, supportedLearningMessengers, type InstalledLearningMessenger } from '../../shared/api/learning-messengers'
import { MessengerEffect } from '../../shared/ui/MessengerEffect'
import { errorText } from '../../shared/lib/error-text'
import { onboardingApi } from '../../shared/api/onboarding-api'
import { Skel, SkelPack } from './SettingsSkeleton'
import { useSkeletonGate } from '../../shared/hooks/useSkeletonGate'
import { failText, type Toast } from '../../shared/ui/SettingsShell'
import { coreFocusSettings, settingsApi, type FocusSettings } from '../../shared/api/settings-api'

type Load<T> = { status: 'loading' } | { status: 'error'; code: string } | { status: 'ready'; data: T }
type ShowToast = (toast: Toast) => void

const CHECK = <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>
const OFF = <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M8 4v5M8 12h.01" /></svg>

/**
 * 필수 권한 상태 (D22). Desktop이 직접 확인할 수 있는 화면 기록·알림만 보여 준다.
 * 알림은 macOS 허용 상태를 읽을 수 없어 시험 알림 + 사용자 확인 기록을 쓴다(결정 018).
 */
export function AnalysisPanel({ showToast }: { showToast: ShowToast }) {
  const [screen, setScreen] = useState<boolean | null>(null)
  const [screenStep, setScreenStep] = useState<'idle' | 'opened'>('idle')
  const [notification, setNotification] = useState<boolean | null>(null)
  const [notificationSent, setNotificationSent] = useState(false)
  const [checked, setChecked] = useState(false)
  // 처음 불러올 때만 쓴다(한 번 true가 되면 되돌리지 않는다). 권한 확인(로컬)·카메라·메신저(서버)가 모두 끝나야 본문이 한 번에 나온다.
  const [cameraSettled, setCameraSettled] = useState(false)
  const [messengerSettled, setMessengerSettled] = useState(false)
  const settleCamera = useCallback(() => setCameraSettled(true), [])
  const settleMessenger = useCallback(() => setMessengerSettled(true), [])
  const settled = checked && cameraSettled && messengerSettled
  const showSkeleton = useSkeletonGate(!settled)
  const skeleton = !settled || showSkeleton

  const check = useCallback(async () => {
    const [screenResult, notificationResult] = await Promise.all([onboardingApi.checkScreenRecording(), sessionApi.getNotificationStatus()])
    setScreen(screenResult.success ? screenResult.data.granted : null)
    setNotification(notificationResult.success ? notificationResult.data.confirmed : null)
    setChecked(true)
    return screenResult.success && screenResult.data.granted
  }, [])
  // 시스템 설정에서 돌아오면 다시 확인한다.
  useEffect(() => {
    queueMicrotask(() => { void check() })
    const onFocus = () => { void check() }
    addEventListener('focus', onFocus)
    return () => removeEventListener('focus', onFocus)
  }, [check])

  async function screenAction() {
    if (screenStep === 'idle') {
      const result = await onboardingApi.openScreenRecordingSettings()
      if (!result.success) return showToast({ text: '시스템 설정을 열지 못했어요. 직접 열어 주세요.' })
      setScreenStep('opened')
      return
    }
    // macOS는 화면 기록을 켜도 앱을 다시 켜야 허용으로 알려 준다. 이미 반영됐으면 다시 켜지 않는다.
    if (await check()) {
      setScreenStep('idle')
      return showToast({ text: '화면 기록 권한을 확인했어요' })
    }
    const result = await onboardingApi.relaunchApp()
    if (!result.success) showToast({ text: '앱을 다시 열지 못했어요. 직접 종료한 뒤 다시 열어 주세요.' })
  }

  async function notificationAction() {
    if (!notificationSent) {
      const result = await sessionApi.sendTestNotification()
      if (!result.success) return showToast({ text: '시험 알림을 보내지 못했어요. 앱을 다시 열어 주세요.' })
      if (!result.data.shown) return showToast({ text: '알림이 꺼져 있어요. 시스템 설정 › 알림에서 FocusOn을 켜 주세요.' })
      setNotificationSent(true)
      return
    }
    const result = await sessionApi.confirmNotification(true)
    if (!result.success) return showToast({ error: true, text: failText(result.error.code) })
    setNotification(result.data.confirmed)
    setNotificationSent(false)
    if (result.data.confirmed) showToast({ text: '알림을 확인했어요' })
  }

  const off = [screen, notification].filter((value) => value === false).length
  const unknown = screen === null || notification === null
  return <SkelPack mixed show={showSkeleton} text="분석 설정을 불러오고 있어요.">
    <div className="fo-group" style={{ '--n': 0 } as CSSProperties}>
      <h2 className="fo-group-title">
        필수 권한
        {!unknown && !skeleton && <span className={`fo-badge ${off ? 'bad' : 'ok'}`}>{off ? `${off}개 꺼져 있음` : '모두 허용됨'}</span>}
      </h2>
      <div className="fo-card">
        <PermissionRow name="화면 기록" granted={screen} loading={skeleton}
          error={screenStep === 'opened' ? '켠 뒤 ‘다시 열기’를 눌러 주세요.' : null}
          action={screen === false ? { label: screenStep === 'idle' ? '시스템 설정 열기' : '다시 열기', run: screenAction } : null} />
        <PermissionRow name="알림" granted={notification} loading={skeleton}
          error={notificationSent ? '알림이 보였다면 ‘보였어요’를 눌러 주세요.' : null}
          action={notification === false ? { label: notificationSent ? '보였어요' : '시험 알림 보내기', run: notificationAction } : null} />
      </div>
      {off > 0 && <p className="fo-perm-alert" role="alert">필수 권한을 켜야 집중을 시작할 수 있어요.</p>}
    </div>
    <div className="fo-card" style={{ '--n': 1 } as CSSProperties}>
      <CameraRow showToast={showToast} skeleton={skeleton} onSettled={settleCamera} />
      {/* 다른 화면으로 가는 줄은 줄 전체가 링크이고 화살표로 표시한다(버튼과 구분). */}
      <Link className="fo-row is-link" href="/settings/exclusions/">
        <span className="fo-row-copy"><strong>분석 제외 목록</strong></span>
        <span className="fo-chev" aria-hidden="true">›</span>
      </Link>
    </div>
    <LearningMessengerSettings showToast={showToast} skeleton={skeleton} onSettled={settleMessenger} />
  </SkelPack>
}

function LearningMessengerSettings({ showToast, skeleton, onSettled }: { showToast: ShowToast; skeleton: boolean; onSettled: () => void }) {
  const [view, setView] = useState<Load<{ selected: LearningMessenger[]; installed: InstalledLearningMessenger[] }>>({ status: 'loading' })
  const [saving, setSaving] = useState(false)
  const pending = useRef(false)

  const [retrying, setRetrying] = useState(false)

  const load = useCallback(async () => {
    const [settings, apps] = await Promise.all([sessionApi.getFocusSettings(), getInstalledLearningMessengers()])
    if (!settings.success) { setView({ status: 'error', code: settings.error.code }); return }
    if (!apps.success) { setView({ status: 'error', code: apps.error.code }); return }
    setView({ status: 'ready', data: { selected: supportedLearningMessengers(settings.data.learningMessengers), installed: apps.data } })
  }, [])
  useEffect(() => { queueMicrotask(() => { void load() }) }, [load])
  useEffect(() => { if (view.status !== 'loading') onSettled() }, [view.status, onSettled])

  async function toggle(messenger: InstalledLearningMessenger['id']) {
    if (pending.current) return
    pending.current = true
    setSaving(true)
    try {
      const latest = await sessionApi.getFocusSettings()
      if (!latest.success) { showToast({ error: true, text: failText(latest.error.code) }); return }
      const selected = supportedLearningMessengers(latest.data.learningMessengers)
      const changed = selected.includes(messenger) ? selected.filter((item) => item !== messenger) : [...selected, messenger]
      const other = latest.data.learningMessengers?.filter((id) => id === 'OTHER') ?? []
      const learningMessengers = [...changed, ...other]
      const result = await settingsApi.saveFocusSettings({ ...coreFocusSettings(latest.data), learningMessengers })
      if (!result.success) { showToast({ error: true, text: failText(result.error.code) }); return }
      setView((current) => current.status === 'ready'
        ? { status: 'ready', data: { ...current.data, selected: supportedLearningMessengers(result.data.learningMessengers) } } : current)
      showToast({ text: '저장했어요' })
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return <div className="fo-group" style={{ '--n': 2 } as CSSProperties}>
    <h2 className="fo-group-title">
      <span id="learning-messenger-title">학습용 메신저</span>
      <span className="fo-group-aside">{MESSENGER_PRIVACY_NOTE}</span>
    </h2>
    {view.status === 'error' ? <div className="fo-card">
      {/* 오류는 한 줄 행으로 둔다. 권한 안내와 겹쳐도 창 높이를 넘지 않는다. */}
      <div className="fo-row" role="alert">
        <div className="fo-row-copy"><strong>학습용 메신저를 불러오지 못했어요.</strong><span className="fo-error-line">{errorText({ code: view.code })}</span></div>
        <button className="fo-small-btn" type="button" disabled={retrying} onClick={() => { setRetrying(true); void load().finally(() => setRetrying(false)) }}>{retrying ? '불러오는 중…' : '다시 시도'}</button>
      </div>
    </div>
      : view.status === 'loading' || skeleton ? <div className="fo-chips" aria-hidden="true">{[80, 96, 88].map((w) => <Skel key={w} w={w} h={46} round />)}</div>
      : view.data.installed.length === 0 ? <p className="fo-settings-status">이 Mac에서 지원하는 메신저 앱을 찾지 못했어요.</p>
      : <>
        <div className="fo-chips" role="group" aria-labelledby="learning-messenger-title">
          {view.data.installed.map(({ id: messenger, label }) => <button className="fo-chip" type="button" role="checkbox"
            key={messenger} disabled={saving} aria-checked={view.data.selected.includes(messenger)} onClick={() => { void toggle(messenger) }}>
            {label}
          </button>)}
        </div>
        <MessengerEffect labels={view.data.installed.filter(({ id }) => view.data.selected.includes(id)).map(({ label }) => label)} />
      </>}
  </div>
}

// 카메라 오류는 macOS가 확실히 알려 주는 두 가지만 한 줄로 보여 준다(사용자 결정 2026-11-13). 시스템 안내라 존댓말이다.
const CAMERA_PROBLEM = {
  denied: { error: '카메라 권한이 꺼져 있어요', action: '시스템 설정 열기' },
  missing: { error: '카메라를 찾을 수 없어요', action: '다시 시도' },
} as const
type CameraProblem = keyof typeof CAMERA_PROBLEM

/**
 * 카메라 분석 스위치 (선택, Notion 카메라 분석 2·7, #228). 켜면 macOS 권한 → 카메라 동의 → focus-settings 순서로 맞추고,
 * 끄면 focus-settings를 끈 뒤 카메라 동의도 철회한다. 실패 사유는 macOS 권한이나 집중 중 Main이 본 마지막 사유로 보여 준다.
 */
function CameraRow({ showToast, skeleton, onSettled }: { showToast: ShowToast; skeleton: boolean; onSettled: () => void }) {
  const [settings, setSettings] = useState<FocusSettings | null>(null)
  const [problem, setProblem] = useState<CameraProblem | null>(null)
  const [busy, setBusy] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  // [주의] 창 복귀로 시작한 조회가 스위치 저장보다 늦게 끝나면 예전 값으로 덮는다. 스위치를 누르면 진행 중인 조회 결과를 버린다.
  const generation = useRef(0)

  const check = useCallback(async () => {
    const mine = ++generation.current
    const [focus, status, issue] = await Promise.all([sessionApi.getFocusSettings(), onboardingApi.cameraStatus(), onboardingApi.cameraIssue()])
    if (mine !== generation.current) return
    // 읽지 못하면 기본값을 넣지 않고 오류와 다시 시도를 보여 준다.
    setLoadFailed(!focus.success)
    if (focus.success) setSettings(focus.data)
    const denied = status.success && (status.data.status === 'denied' || status.data.status === 'restricted')
    // 권한이 꺼져 있으면 켜 둔 경우에만 알린다. 다른 사유는 집중 중 실제로 겪은 것이라 그대로 보여 준다.
    setProblem(denied && focus.success && focus.data.cameraAnalysisEnabled ? 'denied' : issue.success && issue.data.issue === 'missing' ? 'missing' : null)
  }, [])
  useEffect(() => { if (settings || loadFailed) onSettled() }, [settings, loadFailed, onSettled])
  useEffect(() => {
    queueMicrotask(() => { void check() })
    const onFocus = () => { void check() }
    addEventListener('focus', onFocus)
    return () => removeEventListener('focus', onFocus)
  }, [check])

  async function toggle() {
    if (!settings || busy) return
    const on = !settings.cameraAnalysisEnabled
    generation.current += 1
    setBusy(true)
    try {
      if (on) {
        // 처음이면 macOS 허용 창을 띄우고, 이미 거부했으면 다시 묻지 않고 안내만 한다.
        const permission = await onboardingApi.requestCamera()
        if (!permission.success) return showToast({ error: true, text: failText(permission.error.code) })
        if (!permission.data.granted) { setProblem('denied'); return }
        const consent = await settingsApi.setCameraConsent(true)
        if (!consent.success) return showToast({ error: true, text: failText(consent.error.code) })
      }
      const latest = await sessionApi.getFocusSettings()
      if (!latest.success) return showToast({ error: true, text: failText(latest.error.code) })
      const saved = await settingsApi.saveFocusSettings({ ...coreFocusSettings(latest.data), cameraAnalysisEnabled: on })
      if (!saved.success) return showToast({ error: true, text: failText(saved.error.code) })
      setSettings(saved.data)
      // 끄면 동의도 철회한다. 설정은 이미 꺼졌으니 철회만 실패하면 안내만 한다.
      if (!on) {
        const withdrawn = await settingsApi.setCameraConsent(false)
        if (!withdrawn.success) { setProblem(null); return showToast({ text: '카메라 분석은 껐지만 동의를 철회하지 못했어요. 다시 시도해 주세요.' }) }
      }
      setProblem(null)
      showToast({ text: on ? '카메라 분석을 켰어요' : '카메라 분석을 껐어요' })
    } finally {
      setBusy(false)
    }
  }

  async function act() {
    if (problem === 'denied') {
      const opened = await onboardingApi.openCameraSettings()
      return showToast({ text: opened.success ? '시스템 설정을 열었어요' : '시스템 설정을 열지 못했어요. 직접 열어 주세요.' })
    }
    await onboardingApi.clearCameraIssue()
    setProblem(null)
    showToast({ text: '카메라를 다시 확인하고 있어요' })
  }

  const copy = problem ? CAMERA_PROBLEM[problem] : null
  return <div className="fo-row">
    <div className="fo-row-copy">
      <strong id="camera-title">카메라 분석<span className="fo-tag">선택</span></strong>
      {copy && <span className="fo-error-line" role="alert">{copy.error}</span>}
      {!copy && loadFailed && <span className="fo-error-line" role="alert">설정을 불러오지 못했어요</span>}
    </div>
    <div className="fo-row-control">
      {copy && <button className="fo-small-btn" type="button" onClick={() => { void act() }}>{copy.action}</button>}
      {!copy && loadFailed && <button className="fo-small-btn" type="button" onClick={() => { void check() }}>다시 시도</button>}
      {!loadFailed && (!settings || skeleton) ? <Skel w={54} h={32} round />
        : <button className="fo-switch" type="button" role="switch" aria-labelledby="camera-title" aria-checked={settings?.cameraAnalysisEnabled ?? false}
          disabled={!settings || busy} onClick={() => { void toggle() }} />}
    </div>
  </div>
}

function PermissionRow({ name, granted, loading, error, action }: {
  name: string; granted: boolean | null; loading: boolean; error: string | null; action: { label: string; run: () => Promise<void> } | null
}) {
  const [busy, setBusy] = useState(false)
  // 허용됐으면 이름만 둔다. 꺼졌거나 확인하지 못했을 때, 또는 다음 할 일이 있을 때만 아래 한 줄을 보여 준다.
  const state = granted === null ? '확인하지 못했어요' : granted ? null : '꺼져 있어요'
  // 처음 확인이 끝나기 전에는 허용 표시를 먼저 보이지 않는다.
  if (loading) return <div className="fo-row fo-perm">
    <Skel w={26} h={26} round /><div className="fo-row-copy"><Skel w={name.length * 17} h={18} /></div>
  </div>
  return <div className={`fo-row fo-perm${granted === false ? ' is-off' : ''}`}>
    <span className="fo-perm-icon">{granted === false ? OFF : CHECK}</span>
    <div className="fo-row-copy" aria-label={`${name}, ${granted === null ? '확인하지 못함' : granted ? '허용됨' : '꺼져 있음'}`}>
      <strong>{name}</strong>
      {(error ?? state) && <small className={error ? 'fo-note-line' : undefined}>{error ?? state}</small>}
    </div>
    {action && <button className="fo-small-btn" type="button" disabled={busy} onClick={async () => { setBusy(true); await action.run(); setBusy(false) }}>{action.label}</button>}
  </div>
}
