'use client'

import { useEffect, useRef, useState } from 'react'
import type { GoalProfile } from '../../electron/shared/goal-contract.cjs'
import type { SessionGoal } from '../../electron/shared/session-contract.cjs'
import { goalApi } from '../../shared/api/goal-api'
import { errorText } from '../../shared/lib/error-text'
import { addOp, MAX_SCOPE_ITEMS, removeOp, type ScopeEdits, sameItem, type ScopeListKey as ListKey } from './scope-edit-queue'

type Notice = { title: string; body: string } | null
type Failure = { code: string }
const editFailure = (error: Failure): NonNullable<Notice> => error.code === 'GOAL_UPDATE_BLOCKED'
  ? { title: '이 할 일은 지금 고칠 수 없어요.', body: '다른 기기에서 이 할 일로 집중하고 있어요.' }
  : { title: '바꾼 범위를 저장하지 못했어요.', body: errorText(error) }

/** 집중 준비 → 이번에 할 일 하나의 공부로 볼 범위. ✕로 빼고 + 추가로 적으면 화면에 바로 반영하고 뒤에서 저장한다. 실패한 변경만 화면에서 되돌린다.
 *  저장 줄은 SessionSetup의 edits가 갖는다. 창을 닫아도 저장은 이어지고, 집중 시작은 끝나길 기다린다. */
export function ScopeDialog({ goal, order, profile, edits, onClose }: {
  goal: SessionGoal; order: number; profile?: GoalProfile; edits: ScopeEdits; onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(() => edits.failure ? editFailure(edits.failure) : null)
  const [adding, setAdding] = useState<ListKey | null>(null)
  useEffect(() => { const dialog = ref.current; if (dialog && !dialog.open) dialog.showModal() }, [])
  useEffect(() => {
    edits.watchWith((error) => setNotice(editFailure(error)))
    return () => edits.watchWith(null)
  }, [edits])

  const queue = () => profile ? edits.queueFor(goal.goalId, profile, (next) => goalApi.updateProfile(goal.goalId, next)) : null

  const regenerate = async () => {
    if (busy || edits.busy) return
    setBusy(true)
    setNotice(null)
    edits.clearFailure()
    const result = await edits.track(goalApi.regenerateProfile(goal.goalId))
    setBusy(false)
    if (result.success) {
      if (result.data.goalProfile) edits.commit(goal.goalId, result.data.goalProfile)
      else setNotice({ title: '범위를 다시 만들지 못했어요.', body: '잠시 후 다시 시도해 주세요.' })
      return
    }
    const code = result.error.code
    setNotice(code === 'GOAL_UPDATE_BLOCKED' ? editFailure(result.error) : { title: '범위를 다시 만들지 못했어요.', body: code === 'GOAL_ANALYSIS_TIMEOUT' ? '범위 생성 시간이 초과됐어요. 잠시 후 다시 시도해 주세요.'
      : code === 'GOAL_ANALYSIS_UNAVAILABLE' ? '지금은 범위를 만들 수 없어요. 할 일 이름으로 집중을 시작할 수 있어요.' : errorText(result.error) })
  }
  const list = (key: ListKey) => profile?.[key] ?? []
  const change = (op: ReturnType<typeof addOp>) => { if (busy || edits.regenerating) return false; setNotice(null); edits.clearFailure(); return queue()?.enqueue(op) ?? false }
  const x = (key: ListKey, text: string) => <button className="x" type="button" aria-label={`${text} 빼기`}
    onClick={() => { change(removeOp(key, text)) }}>✕</button>
  const add = (key: ListKey) => adding === key
    ? <AddInput items={list(key)} disabled={busy} onClose={() => setAdding(null)} onAdd={(text, keepOpen) => {
      const ok = change(addOp(key, text))
      if (!ok || !keepOpen || (queue()?.view()[key].length ?? 0) >= MAX_SCOPE_ITEMS) setAdding(null)
      return ok
    }} />
    : list(key).length >= MAX_SCOPE_ITEMS ? <p className="add-note">5개까지 넣을 수 있어요.</p>
      : <button className="add-inline" type="button" disabled={busy} onClick={() => setAdding(key)}>+ 추가</button>
  const hasScope = profile && (profile.coreTopics.length || profile.supportingTopics.length || profile.expectedActivities.length)
  const error = notice && <div className="scope-error" role="alert"><strong>{notice.title}</strong><span>{notice.body}</span></div>

  return <dialog className="d-scope" ref={ref} aria-labelledby="scope-title" aria-busy={busy} onClose={onClose}>
    <div className="scope-body">
      <div className="scope-head"><span className={`k k${order}`} aria-hidden="true">{order}</span><h2 id="scope-title">{goal.goalText}</h2></div>
      {hasScope ? error : <div className="missing">
        {error || <div><strong>공부 범위가 아직 없어요.</strong><span>할 일 이름만 보고 판단할게요.</span></div>}
        <button className="btn-text" type="button" disabled={busy || edits.busy} onClick={() => { void regenerate() }}>{busy ? '만드는 중…' : '다시 만들기'}</button>
      </div>}
      {profile && <>
        <p className="label">핵심 주제</p>
        <ul className="core">
          {profile.coreTopics.map((topic) => <li key={topic}><span>{topic}</span>{x('coreTopics', topic)}</li>)}
          <li className="add-li">{add('coreTopics')}</li>
        </ul>
        <div className="subs">
          {([['supportingTopics', '함께 보는 주제'], ['expectedActivities', '하게 될 활동']] as const).map(([key, title]) => <div key={key}>
            <p className="label">{title}</p>
            {list(key).length > 0 && <ul className="items">{list(key).map((item) => <li key={item}><span>{item}</span>{x(key, item)}</li>)}</ul>}
            {add(key)}
          </div>)}
        </div>
      </>}
    </div>
    <div className="scope-foot"><button className="btn btn-primary" type="button" onClick={() => ref.current?.close()}>확인</button></div>
  </dialog>
}

/** 범위 항목 적기. Enter는 저장하고 이어서 적고, Esc·빈 칸은 닫는다. 같은 항목은 저장하지 않고 알린다. */
function AddInput({ items, disabled, onAdd, onClose }: { items: string[]; disabled: boolean; onAdd: (text: string, keepOpen: boolean) => boolean; onClose: () => void }) {
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const commit = (keepOpen: boolean) => {
    if (disabled) return
    const value = text.trim().replace(/\s+/g, ' ')
    if (!value) { onClose(); return }
    if (items.some((item) => sameItem(item, value))) { setNote('같은 항목이 이미 있어요.'); return }
    setText('')
    onAdd(value, keepOpen)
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
