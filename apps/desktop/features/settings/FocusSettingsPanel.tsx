'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import Image from 'next/image'
import { CHANNELS, LEVELS, PREVIEW } from '../../shared/lib/intervention-options'
import { sessionApi, type InterventionLevel, type NotificationChannel } from '../../shared/api/session-api'
import { sessionResultApi, type ReminderEstimate } from '../../shared/api/session-result-api'
import { dashboardApi, dayKey } from '../../shared/api/dashboard-api'
import { failText, LoadError, type Toast } from '../../shared/ui/SettingsShell'
import { FocusSkeleton } from './SettingsSkeleton'
import { useSkeletonGate } from '../../shared/hooks/useSkeletonGate'
import { coreFocusSettings, settingsApi, type FocusSettings } from '../../shared/api/settings-api'

type Load<T> = { status: 'loading' } | { status: 'error'; code: string } | { status: 'ready'; data: T }
type ShowToast = (toast: Toast) => void

// 알려주는 정도 타일 두 번째 줄. 기준 시간은 PREVIEW.meta[1]을 쓰고, 여기는 나타나는 모습만 짧게 둔다.
const LEVEL_SCENE: Record<InterventionLevel, string> = { GENTLE: '구석에서 팻말만', NORMAL: '팻말 들고 고개 내밀기', ACTIVE: '화면을 흐리고 크게' }

/** 집중 기본값 (focus-settings). 바꿀 때마다 전체 객체를 저장하고, 실패하면 이전 값으로 되돌린다. */
export function FocusPanel({ showToast, targets = false }: { showToast: ShowToast; targets?: boolean }) {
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
  const showSkeleton = useSkeletonGate(view.status === 'loading')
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

  // 오류는 기다리지 않고 바로 보인다. 모양이 켜졌으면 데이터가 와도 잠깐 유지한다(useSkeletonGate).
  if (view.status !== 'error' && (view.status === 'loading' || showSkeleton)) return <FocusSkeleton targets={targets} show={showSkeleton} />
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
