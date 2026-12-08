'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent } from 'react'
import Image from 'next/image'
import Link from 'next/link'
// Pretendard 웹 글꼴(@font-face)이 여기 있다. 예전엔 온보딩·집중 준비 코드를 거쳐 함께 불려 왔다(#183).
import '../../shared/styles/onboarding-window.css'
import { CHANNELS, LEVELS, PREVIEW } from '../../shared/lib/intervention-options'
import type { LearningMessenger } from '../../electron/shared/session-contract.cjs'
import { sessionApi, type InterventionLevel, type NotificationChannel } from '../../shared/api/session-api'
import { getInstalledLearningMessengers, MESSENGER_PRIVACY_NOTE, supportedLearningMessengers, type InstalledLearningMessenger } from '../../shared/api/learning-messengers'
import { MessengerEffect } from '../../shared/ui/MessengerEffect'
import { errorText } from '../../shared/lib/error-text'
import { sessionResultApi, type ReminderEstimate } from '../../shared/api/session-result-api'
import { onboardingApi } from '../../shared/api/onboarding-api'
import { dashboardApi, dayKey } from '../../shared/api/dashboard-api'
import { AccountPanel, DevicesPanel } from './AccountPanels'
import { LoadError, SettingsShell, ToastView, failText, useToast, type Toast } from '../../shared/ui/SettingsShell'
import './settings.css'
import { coreFocusSettings, settingsApi, type FocusSettings, type ThemeSource } from '../../shared/api/settings-api'

const TABS = [
  { id: 'account', label: '계정' },
  { id: 'focus', label: '집중' },
  { id: 'goals', label: '목표·기록' },
  { id: 'analysis', label: '분석·권한' },
  { id: 'devices', label: '기기 연결' },
  { id: 'general', label: '화면' },
] as const
type TabId = (typeof TABS)[number]['id']
const THEMES: { value: ThemeSource; label: string }[] = [{ value: 'light', label: '라이트' }, { value: 'dark', label: '다크' }, { value: 'system', label: 'macOS 설정 따르기' }]

// 고른 탭은 주소 #account·#focus·#analysis·#devices·#general로 남긴다. 주소가 없으면(정적 화면 포함) 집중 탭이다.
const subscribeHash = (callback: () => void) => { addEventListener('hashchange', callback); return () => removeEventListener('hashchange', callback) }
const readTab = (): TabId => TABS.find((tab) => `#${tab.id}` === location.hash)?.id ?? 'focus'
function openTab(id: TabId) {
  history.replaceState(null, '', `#${id}`)
  dispatchEvent(new HashChangeEvent('hashchange'))
}

type Load<T> = { status: 'loading' } | { status: 'error'; code: string } | { status: 'ready'; data: T }

export function Settings() {
  const tab = useSyncExternalStore(subscribeHash, readTab, () => 'focus' as const)
  const [toast, showToast, hideToast] = useToast()
  const tabRefs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({})

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const step = ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, number>)[event.key]
    if (!step) return
    const next = TABS[(index + step + TABS.length) % TABS.length]
    openTab(next.id)
    tabRefs.current[next.id]?.focus()
  }

  return <SettingsShell>
    {/* 디자인 원본: FocusOn-design/settings.html. 제목·포키 없이 탭으로 바로 시작하고, 내용은 남은 높이 가운데에 둔다. */}
    <div className="fo-settings-page is-tabbed">
      <div className="fo-settings-tabs" role="tablist" aria-label="설정 묶음">
        {TABS.map((item, index) => <button
          type="button" role="tab" key={item.id} id={`tab-${item.id}`} aria-controls={item.id}
          aria-selected={item.id === tab} tabIndex={item.id === tab ? 0 : -1}
          ref={(element) => { tabRefs.current[item.id] = element }}
          onClick={() => openTab(item.id)} onKeyDown={(event) => onTabKey(event, index)}
        >{item.label}</button>)}
      </div>
      <section className="fo-settings-panel" id={tab} role="tabpanel" aria-labelledby={`tab-${tab}`} key={tab}>
        {tab === 'account' && <AccountPanel showToast={showToast} />}
        {tab === 'focus' && <FocusPanel showToast={showToast} />}
        {tab === 'goals' && <FocusPanel showToast={showToast} targets />}
        {tab === 'analysis' && <AnalysisPanel showToast={showToast} />}
        {tab === 'devices' && <DevicesPanel showToast={showToast} />}
        {tab === 'general' && <GeneralPanel showToast={showToast} />}
      </section>
    </div>
    <ToastView toast={toast} onHide={hideToast} />
  </SettingsShell>
}

type ShowToast = (toast: Toast) => void

// 알려주는 정도 타일 두 번째 줄. 기준 시간은 PREVIEW.meta[1]을 쓰고, 여기는 나타나는 모습만 짧게 둔다.
const LEVEL_SCENE: Record<InterventionLevel, string> = { GENTLE: '구석에서 팻말만', NORMAL: '팻말 들고 고개 내밀기', ACTIVE: '화면을 흐리고 크게' }

/** 집중 기본값 (focus-settings). 바꿀 때마다 전체 객체를 저장하고, 실패하면 이전 값으로 되돌린다. */
function FocusPanel({ showToast, targets = false }: { showToast: ShowToast; targets?: boolean }) {
  // 서버는 그날 첫 세션의 하루 목표로 오늘을 고정한다. 바꾼 값이 오늘과 다르면 내일부터 적용된다.
  const [todayTargetMs, setTodayTargetMs] = useState<number | null>(null)
  useEffect(() => {
    if (!targets) return
    let cancelled = false
    void dashboardApi.getProgress(dayKey(new Date())).then((result) => {
      if (!cancelled && result.success) setTodayTargetMs(result.data.today.dailyTargetMs)
    })
    return () => { cancelled = true }
  }, [targets])
  const [view, setView] = useState<Load<FocusSettings>>({ status: 'loading' })
  const [saving, setSaving] = useState(false)
  const [reminderEstimate, setReminderEstimate] = useState<ReminderEstimate | null>(null)

  useEffect(() => {
    if (!targets) return
    let current = true
    void sessionResultApi.getReminderEstimate().then((result) => {
      if (current && result.success) setReminderEstimate(result.data)
    })
    return () => { current = false }
  }, [targets])
  // 목표 저장은 겹칠 수 있다(누른 뒤 0.6초 묶음). 늦게 온 이전 응답이 최신 값을 덮지 않게 마지막 저장만 반영한다.
  const saveSeq = useRef(0)

  const load = useCallback(async () => {
    setView({ status: 'loading' })
    const result = await sessionApi.getFocusSettings()
    setView(result.success ? { status: 'ready', data: result.data } : { status: 'error', code: result.error.code })
  }, [])
  useEffect(() => { queueMicrotask(() => { void load() }) }, [load])

  if (view.status === 'loading') return <p className="fo-settings-status" role="status">집중 설정을 불러오고 있어요.</p>
  // [주의] 읽지 못했을 때 기본값을 보여 주거나 저장하지 않는다. 서버 값을 덮어쓸 수 있다.
  if (view.status === 'error') return <LoadError poki={false} code={view.code} what="집중 설정을" onRetry={() => { void load() }} />

  const settings = view.data
  async function save(next: FocusSettings) {
    setView({ status: 'ready', data: next })
    setSaving(true)
    const seq = ++saveSeq.current
    const result = await settingsApi.saveFocusSettings({
      ...coreFocusSettings(next),
      ...(next.dailyTargetMs === settings.dailyTargetMs ? {} : { dailyTargetMs: next.dailyTargetMs }),
      ...(next.weeklyTargetMs === settings.weeklyTargetMs ? {} : { weeklyTargetMs: next.weeklyTargetMs }),
      ...(next.preDistractionReminderEnabled === settings.preDistractionReminderEnabled ? {} : { preDistractionReminderEnabled: next.preDistractionReminderEnabled }),
      ...(next.retrospectiveEnabled === settings.retrospectiveEnabled ? {} : { retrospectiveEnabled: next.retrospectiveEnabled }),
    })
    if (seq !== saveSeq.current) return
    setSaving(false)
    if (result.success) {
      setView({ status: 'ready', data: result.data })
      showToast({ text: '저장했어요' })
    } else {
      setView({ status: 'ready', data: settings })
      showToast({ error: true, text: failText(result.error.code) })
    }
  }

  if (targets) {
    const daily = (settings.dailyTargetMs ?? 3_600_000) / 60_000
    const weekly = settings.weeklyTargetMs == null ? null : settings.weeklyTargetMs / 60_000
    const insufficient = reminderEstimate?.status === 'insufficient'
    return <>
      <div className="fo-goal-cards" style={{ '--n': 0 } as CSSProperties}>
        <div className="fo-card fo-goal">
          <TargetStepper key={`d${daily}`} label="하루 목표" value={daily} min={10} max={600} step={10}
            onChange={(value) => { void save({ ...settings, dailyTargetMs: value * 60_000 }) }} />
          {todayTargetMs !== null && todayTargetMs !== daily * 60_000 && <p className="fo-target-note" role="status">오늘 {todayTargetMs / 60_000}분 · 내일부터 {daily}분</p>}
        </div>
        <div className="fo-card fo-goal">
          {weekly !== null
            ? <TargetStepper key={`w${weekly}`} label="주간 목표" value={weekly} min={60} max={4200} step={60}
              onChange={(value) => { void save({ ...settings, weeklyTargetMs: value * 60_000 }) }} />
            : <><strong className="fo-goal-title">주간 목표</strong><div className="fo-dial is-off"><span>정하지 않음</span></div></>}
          <div className="fo-segmented is-mini" role="group" aria-label="주간 목표">
            <button type="button" aria-pressed={weekly === null} disabled={saving} onClick={() => { if (weekly !== null) void save({ ...settings, weeklyTargetMs: null }) }}>정하지 않음</button>
            <button type="button" aria-pressed={weekly !== null} disabled={saving} onClick={() => { if (weekly === null) void save({ ...settings, weeklyTargetMs: 18_000_000 }) }}>정하기</button>
          </div>
        </div>
      </div>
      <div className="fo-card" style={{ '--n': 1 } as CSSProperties}>
        <div className="fo-row">
          <div className="fo-row-copy"><strong id="retrospective-title">집중 뒤 회고</strong></div>
          <button className="fo-switch" type="button" role="switch" aria-labelledby="retrospective-title"
            aria-checked={settings.retrospectiveEnabled ?? true} disabled={saving}
            onClick={() => { void save({ ...settings, retrospectiveEnabled: !(settings.retrospectiveEnabled ?? true) }) }} />
        </div>
        <div className="fo-row">
          <div className="fo-row-copy">
            <strong id="pre-reminder-title">흐트러지기 3분 전 미리 알림</strong>
            {insufficient && <small id="pre-reminder-description" role="status">몇 번 더 집중하면 알려 드릴게요</small>}
          </div>
          <button className="fo-switch" type="button" role="switch" aria-labelledby="pre-reminder-title"
            aria-describedby={insufficient ? 'pre-reminder-description' : undefined} aria-checked={settings.preDistractionReminderEnabled ?? true} disabled={saving}
            onClick={() => { void save({ ...settings, preDistractionReminderEnabled: !(settings.preDistractionReminderEnabled ?? true) }) }} />
        </div>
      </div>
    </>
  }

  function toggleChannel(key: NotificationChannel) {
    const on = settings.notificationChannels.includes(key)
    if (on && settings.notificationChannels.length === 1) return showToast({ text: '알림 방식은 하나 이상 필요해요' })
    const next = CHANNELS.map((item) => item.key).filter((item) => (item === key ? !on : settings.notificationChannels.includes(item)))
    void save({ ...settings, notificationChannels: next })
  }

  return <>
    <div className="fo-group" style={{ '--n': 0 } as CSSProperties}>
      <h2 className="fo-group-title" id="level-title">포키가 알려주는 정도</h2>
      <div className="fo-level-tiles" role="radiogroup" aria-labelledby="level-title">
        {LEVELS.map(({ key, label }) => <button className="fo-level-tile" type="button" role="radio" key={key} aria-checked={settings.interventionLevel === key} disabled={saving}
          onClick={() => { if (settings.interventionLevel !== key) void save({ ...settings, interventionLevel: key }) }}>
          <Image src={PREVIEW[key].poki} alt="" width={240} height={240} />
          <b>{label}</b>
          <span>{PREVIEW[key].meta[1]} 딴짓하면<br />{LEVEL_SCENE[key]}</span>
        </button>)}
      </div>
    </div>
    <div className="fo-group" style={{ '--n': 1 } as CSSProperties}>
      <h2 className="fo-group-title" id="channel-title">알림 방식</h2>
      <div className="fo-chips" role="group" aria-labelledby="channel-title">
        {CHANNELS.map(({ key, label }) => <button className="fo-chip" type="button" role="checkbox" key={key} disabled={saving}
          aria-checked={settings.notificationChannels.includes(key)} onClick={() => toggleChannel(key)}>{label}</button>)}
      </div>
    </div>
    <div className="fo-card" style={{ '--n': 2 } as CSSProperties}>
      <div className="fo-row">
        <div className="fo-row-copy"><strong id="break-title">딴짓이 반복되면 휴식 제안</strong></div>
        <button className="fo-switch" type="button" role="switch" aria-labelledby="break-title" aria-checked={settings.breakSuggestionEnabled} disabled={saving}
          onClick={() => { void save({ ...settings, breakSuggestionEnabled: !settings.breakSuggestionEnabled }) }} />
      </div>
    </div>
  </>
}

/**
 * 숫자는 바로 바꾸고, 마지막으로 누른 뒤 0.6초가 지나면 한 번만 저장한다. 누를 때마다 저장하면 서버 한도(60회/분)를 넘긴다.
 * 저장된 값이 바뀌면 부모가 key로 다시 만들어 draft를 맞춘다. 화면을 떠나면 남은 저장을 바로 보낸다.
 */
function TargetStepper({ label, value, min, max, step, onChange }: {
  label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void
}) {
  const [draft, setDraft] = useState(value)
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; flush: () => void } | null>(null)
  useEffect(() => () => { if (pending.current) { clearTimeout(pending.current.timer); pending.current.flush() } }, [])
  function bump(next: number) {
    setDraft(next)
    if (pending.current) clearTimeout(pending.current.timer)
    const flush = () => { pending.current = null; if (next !== value) onChange(next) }
    pending.current = { timer: setTimeout(flush, 600), flush }
  }
  return <fieldset className="fo-target-stepper">
    <legend className="fo-goal-title">{label}</legend>
    <div className="fo-dial">
      <button className="fo-step" type="button" aria-label={`${label} 줄이기`} disabled={draft <= min} onClick={() => bump(Math.max(min, draft - step))}>−</button>
      <output aria-live="polite">{draft}분</output>
      <button className="fo-step" type="button" aria-label={`${label} 늘리기`} disabled={draft >= max} onClick={() => bump(Math.min(max, draft + step))}>+</button>
    </div>
  </fieldset>
}

const CHECK = <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>
const OFF = <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M8 4v5M8 12h.01" /></svg>

/**
 * 필수 권한 상태 (D22). Desktop이 직접 확인할 수 있는 화면 기록·알림만 보여 준다.
 * 알림은 macOS 허용 상태를 읽을 수 없어 시험 알림 + 사용자 확인 기록을 쓴다(결정 018).
 */
function AnalysisPanel({ showToast }: { showToast: ShowToast }) {
  const [screen, setScreen] = useState<boolean | null>(null)
  const [screenStep, setScreenStep] = useState<'idle' | 'opened'>('idle')
  const [notification, setNotification] = useState<boolean | null>(null)
  const [notificationSent, setNotificationSent] = useState(false)

  const check = useCallback(async () => {
    const [screenResult, notificationResult] = await Promise.all([onboardingApi.checkScreenRecording(), sessionApi.getNotificationStatus()])
    setScreen(screenResult.success ? screenResult.data.granted : null)
    setNotification(notificationResult.success ? notificationResult.data.confirmed : null)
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
  return <>
    <div className="fo-group" style={{ '--n': 0 } as CSSProperties}>
      <h2 className="fo-group-title">
        필수 권한
        {!unknown && <span className={`fo-badge ${off ? 'bad' : 'ok'}`}>{off ? `${off}개 꺼져 있음` : '모두 허용됨'}</span>}
      </h2>
      <div className="fo-card">
        <PermissionRow name="화면 기록" granted={screen}
          error={screenStep === 'opened' ? '켠 뒤 ‘다시 열기’를 눌러 주세요.' : null}
          action={screen === false ? { label: screenStep === 'idle' ? '시스템 설정 열기' : '다시 열기', run: screenAction } : null} />
        <PermissionRow name="알림" granted={notification}
          error={notificationSent ? '알림이 보였다면 ‘보였어요’를 눌러 주세요.' : null}
          action={notification === false ? { label: notificationSent ? '보였어요' : '시험 알림 보내기', run: notificationAction } : null} />
      </div>
      {off > 0 && <p className="fo-perm-alert" role="alert">필수 권한을 켜야 집중을 시작할 수 있어요.</p>}
    </div>
    <div className="fo-card" style={{ '--n': 1 } as CSSProperties}>
      <CameraRow showToast={showToast} />
      {/* 다른 화면으로 가는 줄은 줄 전체가 링크이고 화살표로 표시한다(버튼과 구분). */}
      <Link className="fo-row is-link" href="/settings/exclusions/">
        <span className="fo-row-copy"><strong>분석 제외 목록</strong></span>
        <span className="fo-chev" aria-hidden="true">›</span>
      </Link>
    </div>
    <LearningMessengerSettings showToast={showToast} />
  </>
}

function LearningMessengerSettings({ showToast }: { showToast: ShowToast }) {
  const [view, setView] = useState<Load<{ selected: LearningMessenger[]; installed: InstalledLearningMessenger[] }>>({ status: 'loading' })
  const [saving, setSaving] = useState(false)
  const pending = useRef(false)

  const load = useCallback(async () => {
    setView({ status: 'loading' })
    const [settings, apps] = await Promise.all([sessionApi.getFocusSettings(), getInstalledLearningMessengers()])
    if (!settings.success) { setView({ status: 'error', code: settings.error.code }); return }
    if (!apps.success) { setView({ status: 'error', code: apps.error.code }); return }
    setView({ status: 'ready', data: { selected: supportedLearningMessengers(settings.data.learningMessengers), installed: apps.data } })
  }, [])
  useEffect(() => { queueMicrotask(() => { void load() }) }, [load])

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
        <button className="fo-small-btn" type="button" onClick={() => { void load() }}>다시 시도</button>
      </div>
    </div>
      : view.status === 'loading' ? <p className="fo-settings-status" role="status">학습용 메신저를 불러오고 있어요.</p>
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
function CameraRow({ showToast }: { showToast: ShowToast }) {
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
      <button className="fo-switch" type="button" role="switch" aria-labelledby="camera-title" aria-checked={settings?.cameraAnalysisEnabled ?? false}
        disabled={!settings || busy} onClick={() => { void toggle() }} />
    </div>
  </div>
}

function PermissionRow({ name, granted, error, action }: {
  name: string; granted: boolean | null; error: string | null; action: { label: string; run: () => Promise<void> } | null
}) {
  const [busy, setBusy] = useState(false)
  // 허용됐으면 이름만 둔다. 꺼졌거나 확인하지 못했을 때, 또는 다음 할 일이 있을 때만 아래 한 줄을 보여 준다.
  const state = granted === null ? '확인하지 못했어요' : granted ? null : '꺼져 있어요'
  return <div className={`fo-row fo-perm${granted === false ? ' is-off' : ''}`}>
    <span className="fo-perm-icon">{granted === false ? OFF : CHECK}</span>
    <div className="fo-row-copy" aria-label={`${name}, ${granted === null ? '확인하지 못함' : granted ? '허용됨' : '꺼져 있음'}`}>
      <strong>{name}</strong>
      {(error ?? state) && <small className={error ? 'fo-note-line' : undefined}>{error ?? state}</small>}
    </div>
    {action && <button className="fo-small-btn" type="button" disabled={busy} onClick={async () => { setBusy(true); await action.run(); setBusy(false) }}>{action.label}</button>}
  </div>
}

/** 화면 모드 (D20). Main이 nativeTheme에 적용하고 이 기기에 저장한다. 언어는 한국어만 있다. */
function GeneralPanel({ showToast }: { showToast: ShowToast }) {
  const [theme, setTheme] = useState<ThemeSource | null>(null)
  useEffect(() => {
    void settingsApi.getTheme().then((result) => { if (result.success) setTheme(result.data.theme) })
  }, [])

  async function choose(value: ThemeSource) {
    if (value === theme) return
    const result = await settingsApi.setTheme(value)
    if (!result.success) return showToast({ error: true, text: failText(result.error.code) })
    setTheme(result.data.theme)
    showToast({ text: '저장했어요' })
  }

  const shot = (mode: 'light' | 'dark') => <span className={`fo-shot-half ${mode}`}><i className="side" /><i className="bar1" /><i className="bar2" /><i className="btn-mini" /></span>
  return <div className="fo-group" style={{ '--n': 0 } as CSSProperties}>
    <h2 className="fo-group-title" id="theme-title">화면 모드</h2>
    <div className="fo-theme-tiles" role="radiogroup" aria-labelledby="theme-title">
      {THEMES.map(({ value, label }) => <button className="fo-theme-tile" type="button" role="radio" key={value} aria-checked={theme === value} onClick={() => { void choose(value) }}>
        <span className={`fo-shot ${value}`}>{value === 'system' ? <>{shot('light')}{shot('dark')}</> : shot(value)}</span>
        {label}
      </button>)}
    </div>
  </div>
}
