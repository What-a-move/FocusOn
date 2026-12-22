'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { GoalProfile } from '../../electron/shared/goal-contract.cjs'
import type { SessionGoal } from '../../electron/shared/session-contract.cjs'
import { CONFIRMED_GOAL_KEY, goalApi, MAX_TODO_PICK, readPicked, reconcilePicked, TODO_NEW_KEY, TODO_SAVED_KEY, writePicked, writePickedProfiles } from '../../shared/api/goal-api'
import { useOpenGoals } from '../../shared/api/useOpenGoals'
import { useSkeletonGate } from '../../shared/hooks/useSkeletonGate'
import { pickBlank } from './pick-blank'
import { TodoFinished } from './TodoFinished'
import '../../shared/styles/onboarding-window.css'
import '../../shared/styles/d-flow.css'
import './pick.css'

const UNDO_MS = 5000
// 포키 말: 고른 개수(0~3)에 따라
const LINES = ['오늘은 뭐부터 할까?', '좋아! 더 고를 거야?', '좋아! 하나 더 골라도 돼', '좋아, 이 순서대로 가자']
const short = (text: string) => text.length > 24 ? `${text.slice(0, 24)}…` : text

/** 할 일 고르기 (FocusOn-design/redesign/d-rich.html?s=pick, D안). 최대 3개를 골라 집중 준비로 넘긴다. 범위 확인은 집중 준비에서 한다. */
export function TodoPick() {
  const router = useRouter()
  const { goals, nextCursor, loading, failed, load } = useOpenGoals(true, true)
  const [picked, setPicked] = useState<SessionGoal[] | null>(null)
  const [view, setView] = useState<'pick' | 'finished'>('pick')
  // 지우기: 서버에 되살리기 API가 없어 먼저 숨기고 UNDO_MS 뒤에 DELETE를 보낸다. 그 사이 되돌리기를 누르면 보내지 않는다.
  const [hidden, setHidden] = useState<string[]>([])
  const [saved, setSaved] = useState('')
  const [fresh, setFresh] = useState<string[]>([])
  const [note, setNote] = useState<{ kind: 'deleted' | 'failed' | 'blocked'; text: string } | null>(null)
  const pending = useRef<{ goal: SessionGoal; order: number; timer: ReturnType<typeof setTimeout> } | null>(null)
  const poki = useRef<HTMLImageElement>(null)

  useEffect(() => {
    queueMicrotask(() => {
      setPicked(readPicked())
      // 개발 모드는 effect를 두 번 돌리므로, 읽은 값이 있을 때만 바꾼다.
      try { const text = sessionStorage.getItem(TODO_SAVED_KEY); if (text) { setSaved(text); sessionStorage.removeItem(TODO_SAVED_KEY) } } catch { /* 안내만 빠진다. */ }
      try { const ids = sessionStorage.getItem(TODO_NEW_KEY); if (ids) { setFresh(JSON.parse(ids) as string[]); sessionStorage.removeItem(TODO_NEW_KEY) } } catch { /* 움직임만 빠진다. */ }
    })
    router.prefetch('/goal/') // 할 일이 0개면 곧 이동한다.
    const unsubscribe = window.focusOn?.auth.onSessionChanged((snapshot) => { if (snapshot.status === 'SIGNED_OUT') router.replace('/') })
    return () => unsubscribe?.()
  }, [router])

  const shown = goals.filter((goal) => !hidden.includes(goal.goalId))
  // 목록에 없는(닫힌) 할 일은 고른 것에서 뺀다. 목록을 다 받기 전에는 그대로 둔다.
  const listComplete = !loading && !failed && !nextCursor
  const visible = reconcilePicked(picked ?? [], shown, listComplete)

  // 다른 화면에 갔다 돌아와도 방금 고른 할 일과 실제 선택 수를 복원한다.
  const storedSelection = picked === null ? null : JSON.stringify(visible)
  useEffect(() => {
    if (storedSelection !== null) {
      try { sessionStorage.setItem(CONFIRMED_GOAL_KEY, storedSelection) } catch { /* 이 화면의 선택은 유지된다. */ }
    }
  }, [storedSelection])

  const commit = async () => {
    const job = pending.current
    if (!job) return
    pending.current = null
    clearTimeout(job.timer)
    const result = await goalApi.remove(job.goal.goalId)
    if (result.success || result.error.code === 'GOAL_NOT_FOUND') { setNote((current) => current?.kind === 'deleted' && current.text === job.goal.goalText ? null : current); return }
    setHidden((current) => current.filter((id) => id !== job.goal.goalId))
    setNote({ kind: result.error.code === 'GOAL_UPDATE_BLOCKED' ? 'blocked' : 'failed', text: job.goal.goalText })
  }
  const remove = (goal: SessionGoal) => {
    void commit()
    const order = visible.findIndex(({ goalId }) => goalId === goal.goalId)
    pending.current = { goal: { goalId: goal.goalId, goalText: goal.goalText }, order, timer: setTimeout(() => { void commit() }, UNDO_MS) }
    setHidden((current) => [...current, goal.goalId])
    setPicked((current) => (current ?? []).filter(({ goalId }) => goalId !== goal.goalId))
    setSaved('')
    setNote({ kind: 'deleted', text: goal.goalText })
  }
  const undo = () => {
    const job = pending.current
    if (!job) return
    pending.current = null
    clearTimeout(job.timer)
    setHidden((current) => current.filter((id) => id !== job.goal.goalId))
    if (job.order >= 0) setPicked((current) => {
      const active = reconcilePicked(current ?? [], shown, listComplete)
      return active.length >= MAX_TODO_PICK ? active : [...active.slice(0, job.order), job.goal, ...active.slice(job.order)]
    })
    setNote(null)
  }
  // 화면을 떠나도 지우기로 한 할 일은 지운다.
  useEffect(() => () => { const job = pending.current; if (job) { clearTimeout(job.timer); void goalApi.remove(job.goal.goalId) } }, [])

  const full = visible.length >= MAX_TODO_PICK
  const hop = () => { const image = poki.current; if (!image) return; image.classList.remove('hop'); void image.offsetWidth; image.classList.add('hop') }
  const toggle = (goal: SessionGoal) => {
    setSaved('')
    const chosen = visible.some(({ goalId }) => goalId === goal.goalId)
    if (!chosen && full) return
    if (!chosen) hop()
    setPicked((current) => {
      const active = reconcilePicked(current ?? [], shown, listComplete)
      if (active.some(({ goalId }) => goalId === goal.goalId)) return active.filter(({ goalId }) => goalId !== goal.goalId)
      return active.length >= MAX_TODO_PICK ? active : [...active, { goalId: goal.goalId, goalText: goal.goalText }]
    })
  }
  const toSetup = () => {
    if (!visible.length) return
    writePicked(visible)
    writePickedProfiles(Object.fromEntries(visible.flatMap(({ goalId }) => {
      const profile = goals.find((goal) => goal.goalId === goalId)?.goalProfile
      return profile ? [[goalId, profile] as [string, GoalProfile]] : []
    })))
    router.push('/session-setup/')
  }

  // 조회가 성공했고 서버에 열린 할 일이 정말 0개면 빈 화면 대신 새 할 일 적기로 바로 간다.
  // 삭제로 비워진 경우(goals는 그대로)·실패·더 불러오기·끝낸 할 일 화면은 건드리지 않고, replace라 뒤로가기가 이 화면으로 되돌아오지 않는다.
  const noGoalsOnServer = !loading && !failed && !nextCursor && goals.length === 0
  const redirected = useRef(false)
  useEffect(() => {
    if (!noGoalsOnServer || picked === null || view !== 'pick' || redirected.current) return
    redirected.current = true
    router.replace('/goal/?first')
  }, [noGoalsOnServer, picked, view, router])

  const first = loading && goals.length === 0
  // 첫 조회가 짧으면 이 화면을 한 프레임도 그리지 않는다. 0개로 끝나도 고르기 화면이 번쩍이지 않고 작성 화면으로 곧장 들어간다.
  // 오류 화면에서 다시 시도할 때는 이미 화면이 있으므로 첫 조회에만 적용한다.
  const [settled, setSettled] = useState(false)
  if (!loading && !settled) setSettled(true)
  const showShell = useSkeletonGate(first && !settled)
  const loadFailed = failed && goals.length === 0
  const empty = !loading && !failed && shown.length === 0

  const noteLine = note ? <div className={`note${note.kind === 'deleted' ? '' : ' err'}`} role={note.kind === 'deleted' ? 'status' : 'alert'}>
    {note.kind === 'deleted'
      ? <><span><b>‘{short(note.text)}’</b> 할 일을 지웠어요.</span><button className="btn-text" type="button" onClick={undo}>되돌리기</button></>
      : <><span><b>할 일을 지우지 못했어요.</b> {note.kind === 'blocked' ? '진행 중인 집중에서 쓰는 할 일이에요.' : '잠시 뒤 다시 눌러 주세요.'}</span><button className="btn-text" type="button" onClick={() => setNote(null)}>닫기</button></>}
  </div>
    : saved ? <div className="note" role="status"><b>{saved}</b></div>
    : failed ? <div className="note err" role="alert"><span><b>더 불러오지 못했어요.</b></span><button className="btn-text" type="button" onClick={() => { void load(nextCursor ?? undefined) }}>다시 시도</button></div>
    : <div className="note" role="status">{loading && settled ? '할 일을 불러오고 있어요.' : ''}</div>

  if (pickBlank({ view, first, settled, showShell, noGoalsOnServer })) return <main className="app-window onboarding-window d-flow d-pick" aria-busy="true" />

  return <main className="app-window onboarding-window d-flow d-pick">
    <div className="flowbar">
      {view === 'finished'
        ? <button className="btn-text" type="button" onClick={() => setView('pick')}>← 할 일 고르기</button>
        : <Link className="btn-text" href="/">← 홈</Link>}
      <ol className="steps"><li className="on"><b>1</b>할 일 고르기</li><li className="bar" aria-hidden="true" /><li><b>2</b>집중 준비</li></ol>
      {view === 'pick' ? <button className="btn-text" type="button" onClick={() => setView('finished')}>끝낸 할 일</button> : <span />}
    </div>

    {view === 'finished' ? <TodoFinished onBack={() => setView('pick')} onChanged={() => { void load() }} />
      : loadFailed ? <div className="p1-state" role="alert">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/design/poki-main-planning.webp" alt="" />
        <strong className="err">할 일 목록을 불러오지 못했어요.</strong>
        <span>인터넷 연결을 확인한 뒤 다시 시도해 주세요.</span>
        <button className="btn btn-ghost" type="button" onClick={() => { void load() }}>다시 시도</button>
      </div>
      // 첫 조회가 250ms를 넘기면 셸만 두고, 목록·빈 화면은 0개인지 알기 전까지 그리지 않는다.
      : first && view === 'pick' ? null
      : empty ? <div className="p1-state">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/design/poki-empty-note.webp" alt="" />
        <strong>아직 적어 둔 할 일이 없어요</strong>
        <Link className="btn btn-primary" href="/goal/">할 일 적기</Link>
        {noteLine}
      </div>
      : <>
        <div className="p1">
          <div className="p1-hero">
            <p className="say" key={visible.length}>{LINES[visible.length]}</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img ref={poki} src="/design/poki-main-planning.webp" alt="체크리스트를 든 포키" />
          </div>
          <ul className={`chips${full ? ' full' : ''}`} role="group" aria-label="할 일">
            <>
                {shown.map((goal) => {
                  const order = visible.findIndex(({ goalId }) => goalId === goal.goalId) + 1
                  return <li key={goal.goalId} className={fresh.includes(goal.goalId) ? 'is-new' : undefined}>
                    <button className={`chip${order ? ` c${order}` : ''}`} type="button" role="checkbox" aria-checked={order > 0} aria-disabled={full && !order} title={goal.goalText} onClick={() => toggle(goal)}>
                      <span className={`k${order ? '' : ' k0'}`} aria-hidden="true">{order || ''}</span><span className="txt">{goal.goalText}</span>
                    </button>
                    <button className="rm" type="button" aria-label={`${goal.goalText} 지우기`} onClick={() => remove(goal)}>✕</button>
                  </li>
                })}
                <li><Link className="chip add" href="/goal/">+ 새 할 일</Link></li>
                {!loading && !failed && nextCursor && <li><button className="chip add" type="button" onClick={() => { void load(nextCursor) }}>더 보기</button></li>}
              </>
          </ul>
          {noteLine}
        </div>
        <div className="p-foot"><div className="p-foot-in">
          <ol className="slots" aria-label="고른 할 일" aria-live="polite">
            {[0, 1, 2].map((index) => {
              const goal = visible[index]
              return goal
                ? <li key={goal.goalId}><span className={`k k${index + 1}`} aria-hidden="true">{index + 1}</span><span title={goal.goalText}>{goal.goalText}</span></li>
                : <li className="empty" key={`empty-${index}`}><span className="k" aria-hidden="true">{index + 1}</span><span>{index === 0 ? '할 일을 골라 줘' : '비어 있음'}</span></li>
            })}
          </ol>
          <button className="btn btn-primary" type="button" disabled={!visible.length} onClick={toSetup}>다음 <span aria-hidden="true">→</span></button>
        </div></div>
      </>}
  </main>
}
