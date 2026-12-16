'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { CreatedGoal } from '../../electron/shared/goal-contract.cjs'
import { goalApi } from '../../shared/api/goal-api'

const UNDO_MS = 5000
const TICK = <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>

type Note = { kind: 'reopened' | 'deleted'; goal: CreatedGoal; index: number } | { kind: 'failed'; what: string } | null

/** 할 일 고르기 → 끝낸 할 일 (D안 할 일 고르기 위쪽 줄 오른쪽 '끝낸 할 일'에서 연다). 다시 하기·지우기 모두 되돌릴 수 있다. */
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

  const state = (image: string, title: React.ReactNode, body: React.ReactNode, action: React.ReactNode, alert = false) => <div className="p1-state" role={alert ? 'alert' : undefined}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={image} alt="" />
    {title}{body}{action}
  </div>
  if (status === 'error') return state('/design/poki-celebrate.webp', <strong className="err">끝낸 할 일을 불러오지 못했어요.</strong>,
    <span>인터넷 연결을 확인한 뒤 다시 시도해 주세요.</span>, <button className="btn btn-ghost" type="button" onClick={() => { void load() }}>다시 시도</button>, true)
  if (status === 'ready' && !items.length && !note) return state('/design/poki-empty-note.webp', <strong>아직 끝낸 할 일이 없어요</strong>,
    null, <button className="btn btn-ghost" type="button" onClick={onBack}>할 일 고르기로</button>)

  const first = status === 'loading' && !items.length
  const short = (text: string) => text.length > 24 ? `${text.slice(0, 24)}…` : text
  return <div className="p1 p1-done" aria-busy={first}>
    <div className="p1-hero">
      <p className="say">{first ? '끝낸 할 일 찾는 중이야' : '다 끝낸 할 일이야'}</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/design/poki-celebrate.webp" alt="축하하는 포키" />
    </div>
    {/* 안내 줄은 목록 아래 빈 자리에 띄워, 있든 없든 목록·포키 위치가 변하지 않고 위아래 여백이 같게 한다. */}
    <div className="done-group">
    <ul className="done-list" aria-label="끝낸 할 일 목록">
      {first ? [0, 1, 2].map((key) => <li className="sk" key={key} aria-hidden="true" />)
        : items.map((goal, index) => <li key={goal.goalId}>
          <span className="tick" aria-hidden="true">{TICK}</span>
          <strong title={goal.goalText}>{goal.goalText}</strong>
          <button className="btn-text" type="button" disabled={busy} onClick={() => { void reopen(goal, index) }}>다시 하기</button>
          <button className="rm" type="button" aria-label={`${goal.goalText} 지우기`} onClick={() => drop(goal, index)}>✕</button>
        </li>)}
      {status === 'ready' && cursor && <li className="more"><button className="btn-text" type="button" onClick={() => { void load(cursor) }}>더 보기</button></li>}
    </ul>
    {note ? <div className={`note${note.kind === 'failed' ? ' err' : ''}`} role={note.kind === 'failed' ? 'alert' : 'status'}>
      {note.kind === 'failed'
        ? <><span><b>할 일을 {note.what} 못했어요.</b> 잠시 뒤 다시 눌러 주세요.</span><button className="btn-text" type="button" onClick={() => setNote(null)}>닫기</button></>
        : <><span><b>‘{short(note.goal.goalText)}’</b> {note.kind === 'reopened' ? '할 일을 다시 꺼냈어요.' : '할 일을 지웠어요.'}</span><button className="btn-text" type="button" disabled={busy} onClick={() => { void undo() }}>되돌리기</button></>}
    </div>
      : status === 'more-error' ? <div className="note err" role="alert"><span><b>더 불러오지 못했어요.</b></span><button className="btn-text" type="button" onClick={() => { void load(cursor ?? undefined) }}>다시 시도</button></div>
      : <div className="note" role="status">{status === 'loading' && !first ? '불러오고 있어요.' : ''}</div>}
    </div>
  </div>
}
