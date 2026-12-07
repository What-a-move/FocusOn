'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { CreatedGoal } from '../../electron/shared/goal-contract.cjs'
import { goalApi } from '../../shared/api/goal-api'

const UNDO_MS = 5000
const TICK = <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>

type Note = { kind: 'reopened' | 'deleted'; goal: CreatedGoal; index: number } | { kind: 'failed'; what: string } | null

/** 할 일 고르기 → 끝낸 할 일 보기 (FocusOn-design/todo-goals.html?view=finished). 다시 하기·지우기 모두 되돌릴 수 있다. */
export function TodoFinished({ onBack, onChanged }: { onBack: () => void; onChanged: () => void }) {
  const [items, setItems] = useState<CreatedGoal[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error' | 'more-error'>('loading')
  const [note, setNote] = useState<Note>(null)
  const [busy, setBusy] = useState(false)
  const epoch = useRef(0)
  // 지우기: 할 일 고르기와 같이 먼저 숨기고 UNDO_MS 뒤에 DELETE를 보낸다.
  const pending = useRef<{ goal: CreatedGoal; timer: ReturnType<typeof setTimeout> } | null>(null)

  const load = useCallback(async (next?: string) => {
    const request = ++epoch.current
    setStatus('loading')
    const result = await goalApi.listDone(next)
    if (epoch.current !== request) return
    if (!result.success) { setStatus(next ? 'more-error' : 'error'); return }
    setItems((current) => next ? [...new Map([...current, ...result.data.items].map((goal) => [goal.goalId, goal])).values()] : result.data.items)
    setCursor(result.data.nextCursor)
    setStatus('ready')
  }, [])

  useEffect(() => {
    let active = true
    queueMicrotask(() => { if (active) void load() })
    return () => { active = false; epoch.current += 1 }
  }, [load])

  const commitDelete = async () => {
    const job = pending.current
    if (!job) return
    pending.current = null
    clearTimeout(job.timer)
    const result = await goalApi.remove(job.goal.goalId)
    if (result.success || result.error.code === 'GOAL_NOT_FOUND') { setNote((current) => current?.kind === 'deleted' && current.goal.goalId === job.goal.goalId ? null : current); return }
    setItems((current) => [job.goal, ...current.filter(({ goalId }) => goalId !== job.goal.goalId)])
    setNote({ kind: 'failed', what: '지우지' })
  }
  // 화면을 떠나도 지우기로 한 할 일은 지운다.
  useEffect(() => () => { const job = pending.current; if (job) { clearTimeout(job.timer); void goalApi.remove(job.goal.goalId) } }, [])

  const drop = (goal: CreatedGoal, index: number) => {
    void commitDelete()
    pending.current = { goal, timer: setTimeout(() => { void commitDelete() }, UNDO_MS) }
    setItems((current) => current.filter(({ goalId }) => goalId !== goal.goalId))
    setNote({ kind: 'deleted', goal, index })
  }
  const reopen = async (goal: CreatedGoal, index: number) => {
    if (busy) return
    setBusy(true)
    const result = await goalApi.reopen(goal.goalId)
    setBusy(false)
    if (!result.success) { setNote({ kind: 'failed', what: '다시 할 일로 옮기지' }); return }
    setItems((current) => current.filter(({ goalId }) => goalId !== goal.goalId))
    setNote({ kind: 'reopened', goal, index })
    onChanged()
  }
  const putBack = (goal: CreatedGoal, index: number) => setItems((current) => [...current.slice(0, index), goal, ...current.slice(index)])
  const undo = async () => {
    if (note?.kind === 'deleted') {
      const job = pending.current
      if (!job || job.goal.goalId !== note.goal.goalId) return
      pending.current = null
      clearTimeout(job.timer)
      putBack(note.goal, note.index)
      setNote(null)
      return
    }
    if (note?.kind !== 'reopened' || busy) return
    setBusy(true)
    const result = await goalApi.complete(note.goal.goalId)
    setBusy(false)
    if (!result.success) { setNote({ kind: 'failed', what: '되돌리지' }); return }
    putBack(note.goal, note.index)
    setNote(null)
    onChanged()
  }

  const head = <div className="todo-speaker">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className="poki" src="/design/poki-celebrate.png" alt="축하하는 포키" />
    <h1>끝낸 할 일</h1>
  </div>

  if (status === 'error') return <div className="todo-state" role="alert">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src="/design/poki-celebrate.png" alt="" />
    <strong className="is-error">끝낸 할 일을 불러오지 못했어요.</strong>
    <span>인터넷 연결을 확인한 뒤 다시 시도해 주세요.</span>
    <button className="btn btn-ghost" type="button" onClick={() => { void load() }}>다시 시도</button>
  </div>
  if (status === 'ready' && !items.length && !note) return <div className="todo-state">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src="/design/poki-empty-note.png" alt="" />
    <strong>아직 끝낸 할 일이 없어요</strong>
    <button className="btn btn-ghost" type="button" onClick={onBack}>할 일 고르기로</button>
  </div>

  const first = status === 'loading' && !items.length
  return <div className="todo-wrap finished-wrap" aria-busy={first}>
    {head}
    {note && <div className={`todo-note${note.kind === 'failed' ? ' is-error' : ''}`} role={note.kind === 'failed' ? 'alert' : 'status'}>
      <div>
        <strong>{note.kind === 'failed' ? `할 일을 ${note.what} 못했어요.`
          : note.kind === 'reopened' ? `‘${note.goal.goalText}’을(를) 할 일 목록으로 옮겼어요.` : `‘${note.goal.goalText}’ 할 일을 지웠어요.`}</strong>
        {note.kind === 'failed' && <span>인터넷 연결을 확인한 뒤 다시 시도해 주세요.</span>}
      </div>
      {note.kind === 'failed'
        ? <button className="btn btn-ghost" type="button" onClick={() => setNote(null)}>닫기</button>
        : <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => { void undo() }}>되돌리기</button>}
    </div>}
    <ul className="finished-list" aria-label="끝낸 할 일 목록">
      {first ? [0, 1, 2].map((key) => <li className="finished-row is-skeleton" key={key} aria-hidden="true"><span className="check" /><i /></li>)
        : items.map((goal, index) => <li className="finished-row" key={goal.goalId} style={{ animationDelay: `${Math.min(index, 8) * .04}s` }}>
          <span className="check" aria-hidden="true">{TICK}</span>
          <strong>{goal.goalText}</strong>
          <button className="btn btn-ghost reopen" type="button" disabled={busy} onClick={() => { void reopen(goal, index) }}>다시 하기</button>
          <button className="finished-remove" type="button" aria-label={`${goal.goalText} 지우기`} onClick={() => drop(goal, index)}>✕</button>
        </li>)}
    </ul>
    {status === 'more-error' && <p className="todo-more" role="alert">더 불러오지 못했어요. <button className="todo-retry" type="button" onClick={() => { void load(cursor ?? undefined) }}>다시 시도</button></p>}
    {status === 'loading' && !first && <p className="todo-more" role="status">불러오고 있어요.</p>}
    {status === 'ready' && cursor && <p className="todo-more"><button className="btn btn-ghost" type="button" onClick={() => { void load(cursor) }}>더 보기</button></p>}
  </div>
}
