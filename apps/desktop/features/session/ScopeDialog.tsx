'use client'

import { useEffect, useRef, useState } from 'react'
import type { GoalProfile } from '../../electron/shared/goal-contract.cjs'
import type { SessionGoal } from '../../electron/shared/session-contract.cjs'
import { goalApi } from '../../shared/api/goal-api'
import { errorText } from '../../shared/lib/error-text'

type ListKey = 'coreTopics' | 'supportingTopics' | 'expectedActivities'
type Notice = { title: string; body: string } | null
const same = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase()

/** 집중 준비 → 이번에 할 일 하나의 공부로 볼 범위. 항목은 ✕로 빼고 + 추가로 적으면 바로 저장한다. 실패하면 화면의 범위는 그대로 둔다(서버도 그대로다). */
export function ScopeDialog({ goal, order, profile, onSaved, onClose }: {
  goal: SessionGoal; order: number; profile?: GoalProfile; onSaved: (next: GoalProfile) => void; onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const [adding, setAdding] = useState<ListKey | null>(null)
  useEffect(() => { const dialog = ref.current; if (dialog && !dialog.open) dialog.showModal() }, [])

  const save = async (run: () => ReturnType<typeof goalApi.regenerateProfile>, regenerate: boolean) => {
    if (busy) return false
    setBusy(true)
    setNotice(null)
    const result = await run()
    setBusy(false)
    if (result.success) {
      const next = result.data.goalProfile
      if (next) onSaved(next)
      else if (regenerate) setNotice({ title: '범위를 다시 만들지 못했어요.', body: '잠시 후 다시 시도해 주세요.' })
      return true
    }
    const code = result.error.code
    setNotice(code === 'GOAL_UPDATE_BLOCKED' ? { title: '이 할 일은 지금 고칠 수 없어요.', body: '다른 기기에서 이 할 일로 집중하고 있어요.' }
      : regenerate ? { title: '범위를 다시 만들지 못했어요.', body: code === 'GOAL_ANALYSIS_TIMEOUT' ? '범위 생성 시간이 초과됐어요. 잠시 후 다시 시도해 주세요.'
        : code === 'GOAL_ANALYSIS_UNAVAILABLE' ? '지금은 범위를 만들 수 없어요. 할 일 이름으로 집중을 시작할 수 있어요.' : errorText(result.error) }
        : { title: '바꾼 범위를 저장하지 못했어요.', body: errorText(result.error) })
    return false
  }
  const list = (key: ListKey) => profile?.[key] ?? []
  const edit = (key: ListKey, items: string[]) => profile ? save(() => goalApi.updateProfile(goal.goalId, { ...profile, [key]: items }), false) : Promise.resolve(false)
  const x = (key: ListKey, index: number, text: string) => <button className="x" type="button" disabled={busy} aria-label={`${text} 빼기`}
    onClick={() => { void edit(key, list(key).filter((_, i) => i !== index)) }}>✕</button>
  const add = (key: ListKey) => adding === key
    ? <AddInput items={list(key)} disabled={busy} onClose={() => setAdding(null)} onAdd={async (text, keepOpen) => {
      const ok = await edit(key, [...list(key), text])
      if (!ok || !keepOpen || list(key).length + 1 >= 5) setAdding(null)
    }} />
    : list(key).length >= 5 ? <p className="add-note">5개까지 넣을 수 있어요.</p>
      : <button className="add-inline" type="button" disabled={busy} onClick={() => setAdding(key)}>+ 추가</button>
  const hasScope = profile && (profile.coreTopics.length || profile.supportingTopics.length || profile.expectedActivities.length)
  const error = notice && <div className="scope-error" role="alert"><strong>{notice.title}</strong><span>{notice.body}</span></div>

  return <dialog className="d-scope" ref={ref} aria-labelledby="scope-title" aria-busy={busy} onClose={onClose}>
    <div className="scope-body">
      <div className="scope-head"><span className={`k k${order}`} aria-hidden="true">{order}</span><h2 id="scope-title">{goal.goalText}</h2></div>
      {hasScope ? error : <div className="missing">
        {error || <div><strong>공부 범위가 아직 없어요.</strong><span>할 일 이름만 보고 판단할게요.</span></div>}
        <button className="btn-text" type="button" disabled={busy} onClick={() => { void save(() => goalApi.regenerateProfile(goal.goalId), true) }}>{busy ? '만드는 중…' : '다시 만들기'}</button>
      </div>}
      {profile && <>
        <p className="label">핵심 주제</p>
        <ul className="core">
          {profile.coreTopics.map((topic, index) => <li key={topic}><span>{topic}</span>{x('coreTopics', index, topic)}</li>)}
          <li className="add-li">{add('coreTopics')}</li>
        </ul>
        <div className="subs">
          {([['supportingTopics', '함께 보는 주제'], ['expectedActivities', '하게 될 활동']] as const).map(([key, title]) => <div key={key}>
            <p className="label">{title}</p>
            {list(key).length > 0 && <ul className="items">{list(key).map((item, index) => <li key={item}><span>{item}</span>{x(key, index, item)}</li>)}</ul>}
            {add(key)}
          </div>)}
        </div>
      </>}
    </div>
    <div className="scope-foot"><button className="btn btn-primary" type="button" onClick={() => ref.current?.close()}>확인</button></div>
  </dialog>
}

/** 범위 항목 적기. Enter는 저장하고 이어서 적고, Esc·빈 칸은 닫는다. 같은 항목은 저장하지 않고 알린다. */
function AddInput({ items, disabled, onAdd, onClose }: { items: string[]; disabled: boolean; onAdd: (text: string, keepOpen: boolean) => Promise<void>; onClose: () => void }) {
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const commit = async (keepOpen: boolean) => {
    if (disabled) return
    const value = text.trim().replace(/\s+/g, ' ')
    if (!value) { onClose(); return }
    if (items.some((item) => same(item, value))) { setNote('같은 항목이 이미 있어요.'); return }
    setText('')
    await onAdd(value, keepOpen)
  }
  return <div>
    <input className="add-input" autoFocus maxLength={100} placeholder="적고 Enter" aria-label="항목 추가" value={text} readOnly={disabled}
      onChange={(event) => { setText(event.target.value); setNote('') }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); if (!event.repeat) void commit(true) }
        // Esc는 입력만 닫고 창은 그대로 둔다.
        if (event.key === 'Escape') { event.preventDefault(); onClose() }
      }}
      onBlur={() => { if (!disabled) void commit(false) }} />
    {note && <p className="add-note" aria-live="polite">{note}</p>}
  </div>
}
