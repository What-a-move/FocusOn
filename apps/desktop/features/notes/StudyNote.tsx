'use client'

import { useCallback, useEffect, useState } from 'react'
import Image from 'next/image'
import { SkelPack } from '../../shared/ui/Skeleton'
import { useSkeletonGate } from '../../shared/hooks/useSkeletonGate'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { sessionResultApi, type LearningNote, type LearningSummary, type SessionSummary } from '../../shared/api/session-result-api'
import { LoadError, SettingsShell } from '../../shared/ui/SettingsShell'
import { BodyGate } from '../../shared/ui/BodyGate'
import { wholeMinutes } from '../../shared/lib/minutes'
import './notes.css'

// 디자인 원본: FocusOn-design/redesign/d-rich.html의 notes, note.
const POLL_MS = 5000
type View =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'none' }
  | { kind: 'error'; code: string }
  | { kind: 'ready'; summary: SessionSummary; learning: LearningSummary }

// 정리 전·실패 상태. 시스템 안내라 존댓말이며, 정리 실패는 요청 오류가 아니므로 빨간색을 쓰지 않는다(결정 031).
const STATUS = {
  QUEUED: { title: '학습 정리를 준비하고 있어요', poki: 'poki-writing.webp', waiting: true },
  GENERATING: { title: '학습 내용을 정리하고 있어요', poki: 'poki-writing.webp', waiting: true },
  INSUFFICIENT_DATA: { title: '정리할 학습 내용이 부족했어요', hint: '목표와 이어진 활동이 확인돼야 정리할 수 있어요. 집중 기록에서 활동 흐름을 확인해 보세요.', poki: 'poki-empty-note.webp', waiting: false },
  FAILED: { title: '학습 정리를 만들지 못했어요', poki: 'poki-worried.webp', waiting: false },
} as const

const dateFormat = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric' })
const timeFormat = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' })

function metaOf(summary: SessionSummary): string {
  const minutes = noteMinutes(summary.accumulatedActiveMs)
  if (!summary.startedAt) return minutes
  const start = new Date(summary.startedAt)
  const range = summary.endedAt ? ` · ${timeFormat.format(start)} – ${timeFormat.format(new Date(summary.endedAt))}` : ''
  return `${dateFormat.format(start)}${range} · ${minutes}`
}

export function StudyNote() {
  const params = useSearchParams()
  const sessionId = params.get('session')

  return <SettingsShell active="notes">
    <div className="fo-note-page">
      <BodyGate key={sessionId ?? 'shelf'} label="학습 노트를 불러오고 있어요.">
        {sessionId ? <NoteDetail sessionId={sessionId} fromList={params.get('from') === 'notes'} /> : <NoteShelf />}
      </BodyGate>
    </div>
  </SettingsShell>
}

function NoteDetail({ sessionId, fromList }: { sessionId: string; fromList: boolean }) {
  const [view, setView] = useState<View>({ kind: 'loading' })
  const showSkeleton = useSkeletonGate(view.kind === 'loading')
  // 모양이 켜졌으면 데이터가 와도 잠깐 유지한다. 오류 등 그 밖의 결과는 바로 보인다.
  const noteLoading = view.kind === 'loading' || (showSkeleton && (view.kind === 'ready' || view.kind === 'none' || view.kind === 'missing'))

  const load = useCallback(async () => {
    const [summary, learning] = await Promise.all([sessionResultApi.getSummary(sessionId), sessionResultApi.getLearningSummary(sessionId)])
    if (!summary.success) { setView(summary.error.code === 'SESSION_NOT_FOUND' ? { kind: 'missing' } : { kind: 'error', code: summary.error.code }); return }
    if (!learning.success) { setView(learning.error.code === 'SESSION_NOT_FOUND' ? { kind: 'missing' } : learning.error.code === 'NOT_FOUND' ? { kind: 'none' } : { kind: 'error', code: learning.error.code }); return }
    setView({ kind: 'ready', summary: summary.data, learning: learning.data })
  }, [sessionId])

  useEffect(() => {
    let active = true
    queueMicrotask(() => { if (active) void load() })
    return () => { active = false }
  }, [load])

  // 정리 중이면 5초마다 다시 묻는다. 완료·근거 부족·실패가 되면 멈춘다(리포트 설계서 2.1).
  const waiting = view.kind === 'ready' && (view.learning.status === 'QUEUED' || view.learning.status === 'GENERATING')
  // 요청은 하나씩만 보내고, 화면을 떠난 뒤 온 응답은 버린다. 다시 해도 안 되는 실패(기록 없음 등)면 멈추고 알린다.
  useEffect(() => {
    if (!waiting) return
    let active = true
    let checking = false
    const timer = setInterval(() => {
      if (checking) return
      checking = true
      void sessionResultApi.getLearningSummary(sessionId).then((result) => {
        checking = false
        if (!active) return
        if (result.success) setView((current) => current.kind === 'ready' ? { ...current, learning: result.data } : current)
        else if (!result.error.retryable) setView(result.error.code === 'SESSION_NOT_FOUND' ? { kind: 'missing' } : { kind: 'error', code: result.error.code })
      })
    }, POLL_MS)
    return () => { active = false; clearInterval(timer) }
  }, [waiting, sessionId])

  const back = fromList ? '/notes/' : `/session-result/?session=${encodeURIComponent(sessionId)}`
  return <>
    <Link className="fo-back-link" href={back}>← {fromList ? '학습 노트' : '집중 리포트'}</Link>
    {noteLoading && <NoteSkeleton detail show={showSkeleton} />}
    {view.kind === 'error' && <LoadError code={view.code} what="학습 노트를" onRetry={() => { setView({ kind: 'loading' }); void load() }} />}
    {!noteLoading && view.kind === 'missing' && <section className="fo-notebook fo-note-status">
      <Image src="/design/poki-looking.webp" alt="두리번거리는 포키" width={240} height={240} />
      <h2>노트를 찾을 수 없어요</h2>
      <p>집중 기록에서 회차를 다시 열어 주세요.</p>
      <Link className="fo-text-button" href="/records/">집중 기록으로</Link>
    </section>}
    {!noteLoading && view.kind === 'none' && <section className="fo-notebook fo-note-status">
      <Image src="/design/poki-empty-note.webp" alt="" width={240} height={240} />
      <h2>이번 회차는 학습 정리가 없어요</h2>
    </section>}
    {!noteLoading && view.kind === 'ready' && (view.learning.status === 'READY'
      ? <Notebook summary={view.summary} learning={view.learning} />
      : <section className="fo-notebook fo-note-status" aria-live="polite">
        <Image src={`/design/${STATUS[view.learning.status].poki}`} alt="" width={240} height={240} />
        <h2>{STATUS[view.learning.status].title}</h2>
        {'hint' in STATUS[view.learning.status] && <p>{(STATUS[view.learning.status] as { hint: string }).hint}</p>}
        {STATUS[view.learning.status].waiting && <span className="fo-dots" aria-hidden="true"><i /><i /><i /></span>}
      </section>)}
  </>
}

function Notebook({ summary, learning }: { summary: SessionSummary; learning: LearningSummary }) {
  const { overview, keyConcepts: concepts } = learning
  const nextStartPrompt = learning.nextStartPrompt?.trim()
  const active = summary.accumulatedActiveMs
  const duration = summary.startedAt && summary.endedAt
    ? Math.max(active, Date.parse(summary.endedAt) - Date.parse(summary.startedAt))
    : null

  return <article className="fo-notebook">
    <header className="fo-nb-head">
      <div><p className="fo-nb-meta">{metaOf(summary)}</p><h1>{summary.goalText}</h1></div>
      <div className="fo-note-hero">
        <Image src="/design/poki-writing.webp" alt="" width={112} height={112} />
        {concepts.length > 0 && <p className="fo-note-bubble">개념 {concepts.length}개 정리했어!</p>}
      </div>
    </header>
    {(overview || nextStartPrompt || (duration && duration > 0)) ? <section className="fo-nb-summary">
      {duration && duration > 0 ? <figure className="fo-nb-ring" aria-label={`${noteMinutes(duration)} 중 ${noteMinutes(active)} 집중`} role="img">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="42" /><circle cx="50" cy="50" r="42" pathLength="100" strokeDasharray={`${100 * active / duration} 100`} />
        </svg>
        <figcaption aria-hidden="true"><b>{noteMinutes(active)}</b><small>{noteMinutes(duration)} 중</small></figcaption>
      </figure> : null}
      {(overview || nextStartPrompt) && <div className="fo-nb-copy">
        {overview && <div className="fo-nb-overview" tabIndex={0} role="region" aria-label="한눈에 보기"><h2>한눈에 보기</h2><p>{overview}</p></div>}
        {nextStartPrompt && <div className="fo-nb-next">
          <h2 id="fo-nb-next-heading">다음에 할 일</h2>
          <p tabIndex={0} role="region" aria-labelledby="fo-nb-next-heading">{nextStartPrompt}</p>
        </div>}
      </div>}
    </section> : null}
    {concepts.length > 0 && <section className="fo-nb-topics">
      <h2>핵심 개념 <small>{concepts.length}</small></h2>
      <ol className="fo-nb-concepts" tabIndex={0} aria-label="핵심 개념">{concepts.map((item, index) => <li key={`${index}/${item.name}`}>
        <b><span className="fo-num-badge" aria-hidden="true">{index + 1}</span>{item.name}</b>
        <p>{item.briefExplanation}</p>
        {item.sessionEvidence && <small><strong>세션에서 확인</strong> {item.sessionEvidence}</small>}
      </li>)}</ol>
    </section>}
  </article>
}

/** 250ms 넘게 비어 있을 때만 show가 켜진다(useSkeletonGate). 그 전에는 같은 높이의 빈 자리만 둔다. */
function NoteSkeleton({ detail = false, show }: { detail?: boolean; show: boolean }) {
  return <SkelPack show={show} text="학습 노트를 불러오고 있어요.">
    <div className={`fo-note-loading ${detail ? 'is-detail' : ''}`}>
      <div aria-hidden="true"><i className="fo-skel" /><i className="fo-skel" /></div>
      <ul className="fo-shelf" aria-hidden="true">{Array.from({ length: detail ? 4 : 6 }, (_, index) => <li className="fo-sheet" key={index}><i className="fo-skel" /><i className="fo-skel" /><i className="fo-skel" /></li>)}</ul>
    </div>
  </SkelPack>
}

const noteMinutes = (ms: number) => `${wholeMinutes(ms)}분`

const noteDate = (key: string) => { const [, m, d] = key.split('-').map(Number); return `${m}월 ${d}일` }

function NoteShelf() {
  const [notes, setNotes] = useState<LearningNote[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'more' | { error: string }>('loading')
  const showSkeleton = useSkeletonGate(state === 'loading')
  const showMore = useSkeletonGate(state === 'more')
  const load = useCallback(async (cursor: string | null) => {
    setState(cursor ? 'more' : 'loading')
    const result = await sessionResultApi.listLearningNotes(cursor)
    if (!result.success) { setState({ error: result.error.code }); return }
    setNotes((current) => cursor ? [...current, ...result.data.items.filter((item) => !current.some((note) => note.sessionId === item.sessionId))] : result.data.items)
    setNext(result.data.nextCursor)
    setState('ready')
  }, [])
  useEffect(() => {
    let active = true
    queueMicrotask(() => { if (active) void load(null) })
    return () => { active = false }
  }, [load])

  if (state === 'loading' || (showSkeleton && typeof state !== 'object')) return <NoteSkeleton show={showSkeleton} />
  if (typeof state === 'object' && !notes.length) return <LoadError code={state.error} what="학습 노트를" onRetry={() => { void load(null) }} />
  if (!notes.length) return <section className="fo-note-status">
    <Image src="/design/poki-floating-sleepy-v7.webp" alt="" width={240} height={240} />
    <h2>아직 학습 노트가 없어요</h2>
    <Link className="fo-button fo-button-primary" href="/todo/">집중 시작하기</Link>
  </section>
  return <>
    <header className="fo-note-hero">
      <Image src="/design/poki-writing.webp" alt="" width={128} height={128} />
      <div>
        <p className="fo-note-bubble">핵심 개념 {notes.reduce((total, note) => total + note.keyConcepts.length, 0)}개 모았어!</p>
        <p className="fo-nb-meta">{next ? '불러온 ' : ''}노트 {notes.length}개</p>
      </div>
    </header>
    <ul className="fo-shelf" aria-label="학습 노트">
      {notes.map((note) => <li key={note.sessionId}>
        <Link className="fo-sheet" href={`/notes/?session=${encodeURIComponent(note.sessionId)}&from=notes`}>
          <span className="fo-sheet-date">{noteDate(note.studyDate)} · {noteMinutes(note.accumulatedActiveMs)}</span>
          <p className="fo-sheet-goal" title={note.goalText}>{note.goalText}</p>
          {note.keyConcepts.length > 0 && <ul className="fo-sheet-concepts">
            {note.keyConcepts.slice(0, 3).map((concept, index) => <li title={concept.name} key={`${index}/${concept.name}`}>{concept.name}</li>)}
            {note.keyConcepts.length > 3 && <li className="fo-sheet-extra" aria-label={`개념 ${note.keyConcepts.length - 3}개 더 있음`}>+{note.keyConcepts.length - 3}</li>}
          </ul>}
        </Link>
      </li>)}
    </ul>
    {typeof state === 'object' && <p className="fo-shelf-more"><span role="alert">더 불러오지 못했어요.</span> <button className="fo-text-button" type="button" onClick={() => { void load(next) }}>다시 시도</button></p>}
    {typeof state !== 'object' && next && <p className="fo-shelf-more"><button className="fo-text-button" type="button" disabled={state === 'more'} onClick={() => { void load(next) }}>노트 더 보기</button></p>}
    {showMore && state === 'more' && <p className="fo-shelf-more" role="status">노트를 불러오고 있어요.</p>}
  </>
}
