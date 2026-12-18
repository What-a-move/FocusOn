'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { DOMAIN, MAX_SITES, normalizeDomain } from '../../shared/lib/domain'
import { analysisApi, type ExcludedApp, type InstalledApp } from '../../shared/api/onboarding-api'
import { ListSkeleton, Skel, SkelPack } from './SettingsSkeleton'
import { BodyGate } from '../../shared/ui/BodyGate'
import { useSkeletonGate } from '../../shared/hooks/useSkeletonGate'
import { LoadError, SettingsShell, ToastView, failText, useToast, type Toast } from '../../shared/ui/SettingsShell'
import './settings.css'
import { settingsApi } from '../../shared/api/settings-api'

const MAX_APPS = 50
const SUGGESTED = ['youtube.com', 'instagram.com', 'netflix.com', 'x.com']
const DEFAULT_HINT = { kind: '' as '' | 'error' | 'success', text: '' }
type Kind = 'sites' | 'apps'
type Load<T> = { status: 'loading' } | { status: 'error'; code: string } | { status: 'ready'; data: T }
// icon이 여러 개면 앞에서부터 시도한다. 사이트는 큰 아이콘(180px) → favicon.ico(16~32px) 순서다.
type Item = { id: string; label: string; icon?: string | string[] | null }
type Installed = InstalledApp[] | 'loading' | 'error'

/**
 * 분석 제외 목록 (FocusOn-design/exclusions.html). 사이트는 서버 전체 목록(PUT 전체 교체),
 * 앱은 이 기기 목록(결정 024)에 바꿀 때마다 바로 저장한다. 실패하면 목록을 바꾸지 않는다.
 */
export function Exclusions() {
  const [kind, setKind] = useState<Kind>('sites')
  const [sites, setSites] = useState<Load<string[]>>({ status: 'loading' })
  const [apps, setApps] = useState<Load<ExcludedApp[]>>({ status: 'loading' })
  const [installed, setInstalled] = useState<Installed>('loading')
  const loadingInstalled = useRef(false)
  const [saving, setSaving] = useState(false)
  const [justAdded, setJustAdded] = useState('')
  const [toast, showToast, hideToast] = useToast()
  // 되돌리기는 누르는 시점의 최신 목록에 지운 항목만 다시 넣는다. 그사이 추가한 항목을 지우지 않기 위해서다.
  const latest = useRef({ sites, apps })
  useEffect(() => { latest.current = { sites, apps } }, [sites, apps])

  const loadSites = useCallback(async () => {
    setSites({ status: 'loading' })
    const result = await settingsApi.getExcludedDomains()
    setSites(result.success ? { status: 'ready', data: result.data.domains } : { status: 'error', code: result.error.code })
  }, [])
  const loadApps = useCallback(async () => {
    setApps({ status: 'loading' })
    const result = await analysisApi.getExcludedApps()
    setApps(result.success ? { status: 'ready', data: result.data } : { status: 'error', code: result.error.code })
  }, [])
  useEffect(() => { queueMicrotask(() => { void loadSites(); void loadApps() }) }, [loadSites, loadApps])
  const loadInstalled = useCallback(async () => {
    if (loadingInstalled.current) return
    loadingInstalled.current = true
    setInstalled((current) => current === 'error' ? 'loading' : current)
    const result = await analysisApi.listInstalledApps()
    setInstalled((current) => result.success ? result.data : Array.isArray(current) ? current : 'error')
    loadingInstalled.current = false
  }, [])
  useEffect(() => { if (kind === 'apps') queueMicrotask(() => { void loadInstalled() }) }, [kind, loadInstalled])
  const icons = new Map(Array.isArray(installed) ? installed.map(({ bundleId, icon }) => [bundleId, icon]) : [])


  /** 저장이 성공했을 때만 화면 목록을 바꾼다. 실패 문구를 돌려준다. */
  async function saveSites(next: string[]): Promise<string | null> {
    setSaving(true)
    const result = await settingsApi.saveExcludedDomains(next)
    setSaving(false)
    if (!result.success) return failText(result.error.code)
    setSites({ status: 'ready', data: result.data.domains })
    return null
  }
  async function saveApps(next: ExcludedApp[]): Promise<string | null> {
    setSaving(true)
    const result = await analysisApi.saveExcludedApps(next)
    setSaving(false)
    if (!result.success) return failText(result.error.code)
    setApps({ status: 'ready', data: result.data })
    return null
  }

  async function remove(target: Kind, id: string, label: string) {
    if (target === 'sites' && sites.status === 'ready') {
      const error = await saveSites(sites.data.filter((item) => item !== id))
      showToast(error ? { text: error } : { text: `제외를 풀었어요 · ${label}`, undo: () => {
        const now = latest.current.sites
        if (now.status !== 'ready' || now.data.includes(id)) return
        void saveSites([id, ...now.data]).then((undoError) => { if (undoError) showToast({ text: undoError }) })
      } })
    }
    if (target === 'apps' && apps.status === 'ready') {
      const removed = apps.data.find((item) => item.bundleId === id)
      const error = await saveApps(apps.data.filter((item) => item.bundleId !== id))
      showToast(error ? { text: error } : { text: `제외를 풀었어요 · ${label}`, undo: () => {
        const now = latest.current.apps
        if (!removed || now.status !== 'ready' || now.data.some((item) => item.bundleId === id)) return
        void saveApps([removed, ...now.data]).then((undoError) => { if (undoError) showToast({ text: undoError }) })
      } })
    }
  }

  const count = (view: Load<unknown[]>) => (view.status === 'ready' ? view.data.length : '–')
  return <SettingsShell>
    <div className="fo-settings-page fo-exclusions">
      <Link className="fo-back-link" href="/settings/#analysis">← 설정</Link>
      <h1>분석 제외 목록</h1>
      <UnderlineTabs kind={kind} onChange={setKind} counts={{ sites: count(sites), apps: count(apps) }} />
      <BodyGate label="제외 목록을 불러오고 있어요.">
        {kind === 'sites'
          ? <section className="fo-ex-panel" id="sites-panel" role="tabpanel" aria-labelledby="tab-sites" key="sites">
            <SiteForm sites={sites.status === 'ready' ? sites.data : null} saving={saving}
              onAdd={async (domain) => { const error = await saveSites([domain, ...(sites.status === 'ready' ? sites.data : [])]); if (!error) setJustAdded(domain); return error }} />
            <ExclusionList view={sites} saving={saving} justAdded={justAdded} title="제외한 사이트" sub="하위 도메인 포함" empty="아직 제외한 사이트가 없어요"
              toItems={(data) => data.map((domain) => ({
                id: domain,
                label: domain,
                // shortcut: 표준 경로만 조회하고, 다른 아이콘 경로 지원이 필요해지면 별도로 연결한다.
                icon: DOMAIN.test(domain) ? [`https://${domain}/apple-touch-icon.png`, `https://${domain}/favicon.ico`] : null,
              }))} onRetry={() => { void loadSites() }} onRemove={(item) => remove('sites', item.id, item.label)} />
          </section>
          : <section className="fo-ex-panel" id="apps-panel" role="tabpanel" aria-labelledby="tab-apps" key="apps">
            {apps.status === 'ready' && <AppPicker apps={apps.data} installed={installed} load={loadInstalled} saving={saving} showToast={showToast}
              onAdd={async (app) => { const error = await saveApps([app, ...apps.data]); if (error) showToast({ text: error }); else { setJustAdded(app.bundleId); showToast({ text: `제외했어요 · ${app.name}` }) } }} />}
            <ExclusionList view={apps} saving={saving} justAdded={justAdded} title="제외한 앱" sub="macOS 앱" empty={null}
              toItems={(data) => data.map((app) => ({ id: app.bundleId, label: app.name, icon: icons.get(app.bundleId) }))} onRetry={() => { void loadApps() }} onRemove={(item) => remove('apps', item.id, item.label)} />
          </section>}
      </BodyGate>
    </div>
    <ToastView toast={toast} onHide={hideToast} />
  </SettingsShell>
}

function UnderlineTabs({ kind, onChange, counts }: { kind: Kind; onChange: (kind: Kind) => void; counts: Record<Kind, number | string> }) {
  const refs = useRef<Partial<Record<Kind, HTMLButtonElement | null>>>({})
  const inkRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const move = () => {
      const button = refs.current[kind]
      if (!button || !inkRef.current) return
      inkRef.current.style.width = `${button.offsetWidth}px`
      inkRef.current.style.transform = `translateX(${button.offsetLeft}px)`
    }
    move()
    addEventListener('resize', move)
    return () => removeEventListener('resize', move)
  }, [kind, counts])
  const tabs: { id: Kind; label: string }[] = [{ id: 'sites', label: '사이트' }, { id: 'apps', label: '앱' }]
  return <div className="fo-ex-tabs" role="tablist" aria-label="제외 대상 종류">
    {tabs.map((tab, index) => <button type="button" role="tab" key={tab.id} id={`tab-${tab.id}`} aria-controls={`${tab.id}-panel`}
      aria-selected={kind === tab.id} tabIndex={kind === tab.id ? 0 : -1} ref={(element) => { refs.current[tab.id] = element }}
      onClick={() => onChange(tab.id)}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
        const next = tabs[(index + 1) % tabs.length]
        onChange(next.id)
        refs.current[next.id]?.focus()
      }}>{tab.label}<span className="fo-count">{counts[tab.id]}</span></button>)}
    <span className="fo-ex-ink" ref={inkRef} aria-hidden="true" />
  </div>
}

function SiteForm({ sites, saving, onAdd }: { sites: string[] | null; saving: boolean; onAdd: (domain: string) => Promise<string | null> }) {
  const [input, setInput] = useState('')
  const [hint, setHint] = useState(DEFAULT_HINT)

  async function add(raw: string) {
    if (!sites) return
    const typed = raw.trim().toLowerCase()
    const value = normalizeDomain(typed)
    if (!typed) return setHint({ kind: 'error', text: '추가할 사이트를 입력해 주세요.' })
    if (!DOMAIN.test(value)) return setHint({ kind: 'error', text: '도메인 형식을 확인해 주세요. 예: youtube.com' })
    if (sites.includes(value)) return setHint({ kind: 'error', text: `이미 제외된 사이트예요 · ${value}` })
    if (sites.length >= MAX_SITES) return setHint({ kind: 'error', text: `제외 사이트는 ${MAX_SITES}개까지 추가할 수 있어요.` })
    const error = await onAdd(value)
    if (error) return setHint({ kind: 'error', text: error })
    setInput('')
    setHint({ kind: 'success', text: value !== typed ? `주소에서 도메인만 남겼어요 · ${value}` : `추가했어요 · ${value}` })
  }

  const disabled = saving || !sites
  return <>
    <form className="fo-add-row" noValidate onSubmit={(event: FormEvent) => { event.preventDefault(); void add(input) }}>
      <div className="fo-input-wrap">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" /></svg>
        <input className={`fo-text-input${hint.kind === 'error' ? ' is-error' : ''}`} type="text" inputMode="url" autoComplete="off" spellCheck={false}
          placeholder="youtube.com 또는 주소 붙여 넣기" aria-label="제외할 사이트" aria-describedby="domain-hint" value={input}
          onChange={(event) => { setInput(event.target.value); setHint(DEFAULT_HINT) }} />
      </div>
      <button className="fo-button fo-button-primary" type="submit" disabled={disabled}>{saving ? '저장 중…' : '추가'}</button>
    </form>
    <p className={`fo-hint${hint.kind ? ` is-${hint.kind}` : ''}`} id="domain-hint" aria-live="polite">{hint.text}</p>
    {sites && <div className="fo-suggest"><span>자주 추가해요</span>
      {SUGGESTED.filter((domain) => !sites.includes(domain)).map((domain) => <button type="button" key={domain} disabled={disabled} onClick={() => { void add(domain) }}>{domain}</button>)}
    </div>}
  </>
}

/** 앱 추가: 시안의 예시 목록 대신 이 Mac에 설치된 앱(실행 중인 앱 먼저)을 보여 준다(Issue #54와 같음). */
function AppPicker({ apps, installed, load, saving, showToast, onAdd }: {
  apps: ExcludedApp[]; installed: Installed; load: () => Promise<void>
  saving: boolean; showToast: (toast: Toast) => void; onAdd: (app: ExcludedApp) => Promise<void>
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  // 대화상자가 열려 있을 때만 로딩을 센다. 닫힌 대화상자 일로 바깥 이동 문을 붙잡지 않는다.
  const [open, setOpen] = useState(false)
  const showSkeleton = useSkeletonGate(open && installed === 'loading')

  const empty = apps.length === 0
  const full = apps.length >= MAX_APPS
  return <>
    <div className={`fo-app-add${empty ? ' is-empty' : ''}`}>
      <Image className="fo-app-poki" src="/design/poki-floating-excluded-v2.webp" alt="" width={96} height={96} />
      {empty && <p className="fo-app-empty-copy">아직 제외한 앱이 없어요</p>}
      <button className="fo-button fo-button-primary" type="button" disabled={saving}
        onClick={() => { if (full) return showToast({ text: `제외 앱은 ${MAX_APPS}개까지 추가할 수 있어요.` }); setOpen(true); dialogRef.current?.showModal(); void load() }}>{saving ? '저장 중…' : '앱 추가'}</button>
      {full && <p className="fo-app-limit">제외 앱은 {MAX_APPS}개까지 추가할 수 있어요.</p>}
    </div>
    <dialog ref={dialogRef} className="fo-dialog" aria-labelledby="app-dialog-title" onClose={() => setOpen(false)}>
      <h2 id="app-dialog-title">제외할 앱 고르기</h2>
      {(installed === 'loading' || (showSkeleton && installed !== 'error')) && <div className="fo-app-list"><SkelPack show={showSkeleton} text="설치된 앱을 확인하고 있어요.">{[0, 1, 2, 3].map((key) => <div className="fo-app-option" key={key} aria-hidden="true"><Skel w={32} h={32} /><Skel w={`${46 - key * 6}%`} h={16} /></div>)}</SkelPack></div>}
      {installed === 'error' && <div className="fo-app-error" role="alert">
        <p>설치된 앱을 불러오지 못했어요. 다시 시도해 주세요.</p>
        <button className="fo-small-btn" type="button" onClick={() => { void load() }}>다시 시도</button>
      </div>}
      {Array.isArray(installed) && !showSkeleton && <div className="fo-app-list">
        {installed.map((app) => {
          const added = apps.some((item) => item.bundleId === app.bundleId)
          return <button className="fo-app-option" type="button" key={app.bundleId} disabled={added || saving}
            onClick={() => { dialogRef.current?.close(); void onAdd({ bundleId: app.bundleId, name: app.name }) }}>
            <ItemIcon icon={app.icon} label={app.name} />
            <span className="fo-app-name">{app.name}</span>
            {added ? <small>추가됨</small> : app.running ? <small>실행 중</small> : null}
          </button>
        })}
      </div>}
      <div className="fo-dialog-actions single"><button className="fo-button fo-button-ghost" type="button" onClick={() => dialogRef.current?.close()}>닫기</button></div>
    </dialog>
  </>
}

function ItemIcon({ icon, label }: Pick<Item, 'icon' | 'label'>) {
  const [failed, setFailed] = useState<string[]>([])
  const src = (icon == null ? [] : [icon].flat()).find((url) => !failed.includes(url))
  return <span className="fo-item-icon" aria-hidden="true">
    {/* 작은 favicon.ico는 크게 그리면 흐려서 작게 둔다. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {src ? <img className={src.endsWith('.ico') ? 'is-small' : undefined} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed((list) => [...list, src])} /> : [...label][0]}
  </span>
}

function ExclusionList<T>({ view, saving, justAdded, title, sub, empty, toItems, onRetry, onRemove }: {
  view: Load<T>; saving: boolean; justAdded: string; title: string; sub: string; empty: string | null
  toItems: (data: T) => Item[]; onRetry: () => void; onRemove: (item: Item) => Promise<void>
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [pending, setPending] = useState<Item | null>(null)
  const showSkeleton = useSkeletonGate(view.status === 'loading')

  if (view.status !== 'error' && (view.status === 'loading' || showSkeleton)) return <ListSkeleton text="목록을 불러오고 있어요." show={showSkeleton} />
  if (view.status === 'error') return <LoadError code={view.code} what="제외 목록을" onRetry={onRetry} />

  const items = toItems(view.data)
  if (items.length === 0) return empty ? <div className="fo-ex-empty">
    <Image src="/design/poki-floating-excluded-v2.webp" alt="" width={96} height={96} />{empty}
  </div> : null

  return <>
    <div className="fo-list-head"><strong>{title}</strong></div>
    <ul className="fo-ex-list">
      {items.map((item, index) => <li className={`fo-ex-item${item.id === justAdded ? ' is-new' : ''}`} key={item.id} style={{ animationDelay: `${index * 40}ms` }}>
        <ItemIcon icon={item.icon} label={item.label} />
        <div className="fo-item-copy"><strong>{item.label}</strong><small>{sub}</small></div>
        <button className="fo-remove" type="button" disabled={saving} aria-label={`${item.label} 제외 풀기`}
          onClick={() => { setPending(item); dialogRef.current?.showModal() }}>제외 풀기</button>
      </li>)}
    </ul>
    <dialog ref={dialogRef} className="fo-dialog" aria-labelledby="remove-title" aria-describedby="remove-copy" onClose={() => setPending(null)}>
      <h2 id="remove-title">제외를 풀까요?</h2>
      <p id="remove-copy">다음 확인부터 {pending?.label} 화면도 분석해요.</p>
      <div className="fo-dialog-actions">
        <button className="fo-button fo-button-ghost" type="button" onClick={() => dialogRef.current?.close()}>그대로 두기</button>
        <button className="fo-button fo-button-primary" type="button" onClick={() => { const item = pending; dialogRef.current?.close(); if (item) void onRemove(item) }}>제외 풀기</button>
      </div>
    </dialog>
  </>
}
