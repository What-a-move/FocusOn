'use client'

import { useRef, useState } from 'react'
import type { RetrospectiveInput } from '../../electron/shared/report-contract.cjs'
import type { SessionGoal } from '../../electron/shared/session-contract.cjs'
import { goalApi } from '../../shared/api/goal-api'
import { sessionResultApi } from '../../shared/api/session-result-api'
import { errorText } from '../../shared/lib/error-text'

const RATINGS = { GOOD: '😊 좋았어', OKAY: '😐 그럭저럭', BAD: '😞 별로였어' } as const
const REASONS = {
  '내 문제': [['SELF_TIRED', '피곤했어'], ['SELF_NOISE', '시끄러웠어'], ['SELF_TOO_MANY_GOALS', '할 일이 너무 많았어']],
  '앱 문제': [['APP_FALSE_ALERT', '알림이 잘못 떴어'], ['APP_TOO_FREQUENT', '알림이 잦았어'], ['APP_LATE_ALERT', '알림이 늦었어'], ['APP_BLUR_ANNOYING', '흐림이 불편했어']],
} as const
type Rating = RetrospectiveInput['rating']
type Reason = NonNullable<RetrospectiveInput['reasonCodes']>[number]
type SaveState = 'idle' | 'saving' | 'saved'
const NO_FAILURE = { message: '', sensitive: false }
const CHECK = <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
const SENSITIVE_TEXT = '전화번호·이메일 같은 개인정보는 적을 수 없어요. 그 부분만 지워 주세요.'

/** 리포트 안에서 끝낸 할 일을 체크하고 한 줄 회고를 남긴다. 실패해도 리포트 이동은 막지 않는다. */
export function PostSessionWrapUp({ sessionId, showRetro, goals, completedGoalIds, onGoalStatus }: {
  sessionId: string; showRetro: boolean; goals: SessionGoal[]; completedGoalIds: string[]
  onGoalStatus: (goalId: string, completed: boolean) => void
}) {
  const [dismissed, setDismissed] = useState(false)
  const [doneIds, setDoneIds] = useState<ReadonlySet<string>>(() => new Set(completedGoalIds))
  const [busyGoalIds, setBusyGoalIds] = useState<ReadonlySet<string>>(new Set())
  const [goalErrors, setGoalErrors] = useState<Record<string, string>>({})
  const [rating, setRating] = useState<Rating | null>(null)
  const [reasons, setReasons] = useState<Reason[]>([])
  const [note, setNote] = useState('')
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [failure, setFailure] = useState(NO_FAILURE)
  const [badFailure, setBadFailure] = useState(NO_FAILURE)
  const [badOpen, setBadOpen] = useState(false)
  const saveInFlight = useRef(false)
  const savedBad = useRef<{ reasons: Reason[]; note: string }>({ reasons: [], note: '' })
  const savedOnce = useRef(false)
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const badButtonRef = useRef<HTMLButtonElement | null>(null)
  const saving = saveState === 'saving'

  if (dismissed || (!showRetro && goals.length === 0)) return null

  const setBusy = (goalId: string, busy: boolean) => setBusyGoalIds((current) => {
    const next = new Set(current)
    if (busy) next.add(goalId); else next.delete(goalId)
    return next
  })

  async function toggleGoal(goalId: string) {
    if (busyGoalIds.has(goalId)) return
    const wasDone = doneIds.has(goalId)
    setBusy(goalId, true)
    setGoalErrors(({ [goalId]: _removed, ...rest }) => rest)
    const result = wasDone ? await goalApi.reopen(goalId) : await goalApi.complete(goalId)
    setBusy(goalId, false)
    // 이미 지운 할 일(GOAL_NOT_FOUND)은 다시 시도해도 소용없으니 완료로 본다.
    const ok = result.success || (!wasDone && result.error.code === 'GOAL_NOT_FOUND')
    if (!ok) {
      setGoalErrors((current) => ({ ...current, [goalId]: wasDone ? '완료 취소를 저장하지 못했어요.' : '‘다 했어요’를 저장하지 못했어요.' }))
      return
    }
    onGoalStatus(goalId, !wasDone)
    setDoneIds((current) => {
      const next = new Set(current)
      if (wasDone) next.delete(goalId); else next.add(goalId)
      return next
    })
  }

  async function save(nextRating: Rating) {
    if (saveInFlight.current) return
    saveInFlight.current = true
    const isBad = nextRating === 'BAD'
    const report = isBad ? setBadFailure : setFailure
    setSaveState('saving')
    report(NO_FAILURE)
    try {
      const result = await sessionResultApi.saveRetrospective({
        sessionId, rating: nextRating, ...(nextRating === 'BAD' ? { reasonCodes: reasons, note: note.trim() } : {}),
      })
      if (result.success) {
        setFailure(NO_FAILURE)
        setRating(nextRating)
        setSaveState('saved')
        savedOnce.current = true
        if (isBad) { savedBad.current = { reasons, note: note.trim() }; dialogRef.current?.close() }
        return
      }
      setSaveState(isBad && savedOnce.current ? 'saved' : 'idle')
      const sensitive = result.error.code === 'RETROSPECTIVE_NOTE_SENSITIVE'
      report({ sensitive, message: sensitive ? SENSITIVE_TEXT : errorText(result.error) })
    } finally {
      saveInFlight.current = false
    }
  }

  function pickRating(value: Rating) {
    if (saveInFlight.current) return
    if (value === 'BAD') {
      setBadFailure(NO_FAILURE)
      setBadOpen(true)
      return
    }
    setRating(value)
    void save(value)
  }

  const retry = () => { if (rating) void save(rating) }
  const both = goals.length > 0 && showRetro

  return <section className="fo-wrapup" aria-labelledby="wrapup-title">
    <div className="fo-wrapup-head">
      <h2 id="wrapup-title">이번 집중 마무리</h2>
      <button type="button" className="fo-text-button" onClick={() => setDismissed(true)}>닫기</button>
    </div>
    <div className={`fo-wrapup-grid${both ? ' is-two' : ''}`}>
      {goals.length > 0 && <div className="fo-wrapup-card">
        <div className="fo-wrapup-card-head"><h3>끝낸 할 일이 있나요?</h3></div>
        <ul className="fo-wrapup-goals">
          {goals.slice(0, 3).map((goal) => {
            const isDone = doneIds.has(goal.goalId)
            const error = goalErrors[goal.goalId]
            return <li key={goal.goalId}>
              <div className={`fo-wrapup-goal-row${isDone ? ' is-done' : ''}`}>
                <span title={goal.goalText}>{goal.goalText}</span>
                <button type="button" className="fo-wrapup-toggle" aria-pressed={isDone} disabled={busyGoalIds.has(goal.goalId)} onClick={() => void toggleGoal(goal.goalId)}>
                  {isDone
                    ? <>{CHECK}완료됨</>
                    : '다 했어요'}
                </button>
              </div>
              {error && <p className="fo-wrapup-error" role="alert">{error}<button type="button" className="fo-text-button" onClick={() => void toggleGoal(goal.goalId)}>다시 시도</button></p>}
            </li>
          })}
        </ul>
      </div>}
      {showRetro && <div className="fo-wrapup-card">
        <div className="fo-wrapup-card-head">
          <h3>이번 집중은 어땠어?</h3>
          <span className="fo-wrapup-status" role="status">{saveState === 'saving' ? '저장하는 중…' : saveState === 'saved' ? '저장했어요' : ''}</span>
        </div>
        <div className="fo-wrapup-ratings" role="group" aria-label="이번 집중 평가">
          {(Object.keys(RATINGS) as Rating[]).map((value) =>
            <button key={value} ref={value === 'BAD' ? badButtonRef : undefined} type="button" aria-pressed={rating === value} aria-haspopup={value === 'BAD' ? 'dialog' : undefined}
              disabled={saving} onClick={() => pickRating(value)}>{rating === value && CHECK}{RATINGS[value]}</button>)}
        </div>
        {badOpen && <dialog ref={(el) => { dialogRef.current = el; if (el && !el.open) el.showModal() }} className="fo-wrapup-dialog" aria-labelledby="wrapup-bad-title"
          onCancel={(event) => { if (saveInFlight.current) event.preventDefault() }}
          onClose={() => {
            // 저장하지 않고 닫으면 마지막으로 저장한 내용으로 되돌려 카드 표시와 맞춘다.
            setReasons(savedBad.current.reasons); setNote(savedBad.current.note); setBadFailure(NO_FAILURE); setBadOpen(false)
            requestAnimationFrame(() => badButtonRef.current?.focus())
          }}>
          <form className="fo-wrapup-reasons" onSubmit={(event) => { event.preventDefault(); void save('BAD') }}>
            <h3 id="wrapup-bad-title">어떤 점이 아쉬웠어?</h3>
            <div className="fo-wrapup-chips">
              {Object.entries(REASONS).map(([group, choices]) => <fieldset key={group} disabled={saving}>
                <legend>{group}</legend>
                {choices.map(([code, label]) => <label key={code}>
                  <input type="checkbox" checked={reasons.includes(code)} onChange={(event) => {
                    if (saveInFlight.current) return
                    const checked = event.target.checked
                    setReasons((current) => checked ? [...current, code] : current.filter((reason) => reason !== code))
                  }} /><span>{label}</span>
                </label>)}
              </fieldset>)}
            </div>
            <div className="fo-wrapup-note">
              <label htmlFor="wrapup-note">더 남길 말</label>
              <textarea id="wrapup-note" maxLength={100} rows={3} value={note} placeholder="더 남길 말이 있으면 적어 줘 (선택)"
                disabled={saving} aria-invalid={badFailure.sensitive} aria-describedby={badFailure.sensitive ? 'wrapup-error' : undefined}
                onChange={(event) => {
                  if (saveInFlight.current) return
                  setNote(event.target.value)
                  setBadFailure(NO_FAILURE)
                }} />
              <small>{note.length}/100</small>
            </div>
            {badFailure.message && <p id="wrapup-error" className="fo-wrapup-error" role="alert">{badFailure.message}</p>}
            <div className="fo-wrapup-dialog-actions">
              <button type="button" className="fo-text-button" disabled={saving} onClick={() => dialogRef.current?.close()}>취소</button>
              <button type="submit" className="fo-wrapup-toggle is-strong" disabled={saving}>{saving ? '저장하는 중…' : badFailure.message && !badFailure.sensitive ? '다시 저장' : '회고 저장'}</button>
            </div>
          </form>
        </dialog>}
        {failure.message && <p id="wrapup-error" className="fo-wrapup-error" role="alert">{failure.message}
          {!failure.sensitive && <button type="button" className="fo-text-button" onClick={retry}>다시 시도</button>}
        </p>}
      </div>}
    </div>
  </section>
}
