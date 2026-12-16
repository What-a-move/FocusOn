'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent } from 'react'
import { AccountPanel, DevicesPanel } from './AccountPanels'
import { FocusPanel } from './FocusSettingsPanel'
import { AnalysisPanel } from './AnalysisSettingsPanel'
import { SettingsShell, LoadError, ToastView, failText, useToast, type Toast } from '../../shared/ui/SettingsShell'
import { Skel, SkelPack } from './SettingsSkeleton'
import { BodyGate } from '../../shared/ui/BodyGate'
import { useSkeletonGate } from '../../shared/hooks/useSkeletonGate'
import './settings.css'
import { settingsApi, type ThemeSource } from '../../shared/api/settings-api'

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
      {/* 탭 막대는 그대로 두고 아래 본문만 새 이동으로 센다. */}
      <BodyGate key={tab} label="설정을 불러오고 있어요.">
        <section className="fo-settings-panel" id={tab} role="tabpanel" aria-labelledby={`tab-${tab}`}>
          {tab === 'account' && <AccountPanel showToast={showToast} />}
          {tab === 'focus' && <FocusPanel showToast={showToast} />}
          {tab === 'goals' && <FocusPanel showToast={showToast} targets />}
          {tab === 'analysis' && <AnalysisPanel showToast={showToast} />}
          {tab === 'devices' && <DevicesPanel showToast={showToast} />}
          {tab === 'general' && <GeneralPanel showToast={showToast} />}
        </section>
      </BodyGate>
    </div>
    <ToastView toast={toast} onHide={hideToast} />
  </SettingsShell>
}

type ShowToast = (toast: Toast) => void

/** 화면 모드 (D20). Main이 nativeTheme에 적용하고 이 기기에 저장한다. 언어는 한국어만 있다. */
function GeneralPanel({ showToast }: { showToast: ShowToast }) {
  const [view, setView] = useState<Load<ThemeSource>>({ status: 'loading' })
  const load = useCallback(async () => {
    setView({ status: 'loading' })
    const result = await settingsApi.getTheme()
    setView(result.success ? { status: 'ready', data: result.data.theme } : { status: 'error', code: result.error.code })
  }, [])
  useEffect(() => { queueMicrotask(() => { void load() }) }, [load])
  const theme = view.status === 'ready' ? view.data : null
  const showSkeleton = useSkeletonGate(view.status === 'loading')

  async function choose(value: ThemeSource) {
    if (view.status !== 'ready' || value === theme) return
    const result = await settingsApi.setTheme(value)
    if (!result.success) return showToast({ error: true, text: failText(result.error.code) })
    setView({ status: 'ready', data: result.data.theme })
    showToast({ text: '저장했어요' })
  }

  const shot = (mode: 'light' | 'dark') => <span className={`fo-shot-half ${mode}`}><i className="side" /><i className="bar1" /><i className="bar2" /><i className="btn-mini" /></span>
  if (view.status === 'error') return <LoadError poki={false} code={view.code} what="화면 모드를" onRetry={() => { void load() }} />
  return <div className="fo-group" style={{ '--n': 0 } as CSSProperties}>
    <h2 className="fo-group-title" id="theme-title">화면 모드</h2>
    {view.status === 'loading' || showSkeleton ? <SkelPack show={showSkeleton} text="화면 모드를 불러오고 있어요.">
      <div className="fo-theme-tiles" aria-hidden="true">
        {THEMES.map(({ value }) => <div className="fo-theme-tile" key={value}><Skel w="100%" h="clamp(110px, 18vh, 160px)" /><Skel w={72} h={20} /></div>)}
      </div>
    </SkelPack> : <div className="fo-theme-tiles" role="radiogroup" aria-labelledby="theme-title">
      {THEMES.map(({ value, label }) => <button className="fo-theme-tile" type="button" role="radio" key={value} aria-checked={theme === value} onClick={() => { void choose(value) }}>
        <span className={`fo-shot ${value}`}>{value === 'system' ? <>{shot('light')}{shot('dark')}</> : shot(value)}</span>
        {label}
      </button>)}
    </div>}
  </div>
}
