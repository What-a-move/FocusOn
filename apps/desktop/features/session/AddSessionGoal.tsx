import { useRef, useState, type RefObject } from 'react'
import { goalApi, goalLength, goalMaxLength, goalLengthOverText, goalLengthRangeText, isValidGoalText, MAX_GOAL_LENGTH_ENGLISH } from '../../shared/api/goal-api'
import { sessionApi, type SessionSnapshot } from '../../shared/api/session-api'
import { errorText } from '../../shared/lib/error-text'
import { useOpenGoals } from '../../shared/api/useOpenGoals'

// 디자인 원본: FocusOn-design/session.html `#add-dialog`
const norm = (text: string) => text.replace(/\s+/g, '').toLowerCase()
type Failure = { title: string; body?: string }

export function AddSessionGoal({ session, onClose, onAdded, submittingRef }: {
  session: SessionSnapshot; onClose: () => void; onAdded: (replaced: boolean) => void; submittingRef: RefObject<boolean>
}) {
  const { goals: openGoals } = useOpenGoals()
  const [text, setText] = useState('')
  const [replace, setReplace] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  // 할 일은 만들었는데 세션에 붙이지 못했을 때, 다시 시도하면 같은 할 일을 다시 만들지 않는다.
  const saved = useRef<{ goalText: string; goalId: string; key: string } | null>(null)
  const existingGoalId = openGoals.find((goal) => norm(goal.goalText) === norm(text))?.goalId
  const current = session.goals ?? []
  const full = current.length >= 3
  const replaceGoalId = full ? current.find(({ goalId }) => goalId === replace)?.goalId : undefined
  const action = full ? '바꾸기' : '추가'
  const failureTitle = full ? '할 일을 바꾸지 못했어요.' : '할 일을 추가하지 못했어요.'

  const add = async () => {
    const goalVersion = session.goalVersion
    if (submittingRef.current || (full && !replaceGoalId) || session.status !== 'RUNNING' || !goalVersion) return
    const value = text.trim()
    if (goalLength(value) < 2) return setFailure({ title: '2자 이상 적어 주세요.' })
    if (current.some((goal) => norm(goal.goalText) === norm(value))) return setFailure({ title: '이미 고른 할 일이에요.' })

    submittingRef.current = true
    setBusy(true)
    setFailure(null)
    try {
      // 적어 둔 할 일과 같은 글이면 새로 만들지 않고 그 할 일을 붙인다.
      let goalId = existingGoalId
      if (!goalId && !isValidGoalText(value)) {
        let cursor: string | undefined
        do {
          const result = await goalApi.listOpen(cursor)
          if (!result.success) return setFailure({ title: failureTitle, body: errorText(result.error) })
          goalId = result.data.items.find((goal) => norm(goal.goalText) === norm(value))?.goalId
          cursor = result.data.nextCursor ?? undefined
        } while (!goalId && cursor)
        if (!goalId) return setFailure({ title: goalLengthOverText(value) })
      }
      if (!goalId) {
        if (saved.current?.goalText !== value) saved.current = { goalText: value, goalId: '', key: crypto.randomUUID() }
        if (!saved.current.goalId) {
          const created = await goalApi.create({ goalText: value, confirmationSource: 'MANUAL_CONFIRMED', idempotencyKey: saved.current.key })
          if (!created.success) {
            return setFailure(created.error.code === 'GOAL_TEXT_INVALID'
              ? { title: goalLengthRangeText(value) }
              : { title: failureTitle, body: errorText(created.error) })
          }
          saved.current.goalId = created.data.goalId
        }
        goalId = saved.current.goalId
      }
      const result = await sessionApi.addGoal({ sessionId: session.sessionId, goalId, goalVersion, replaceGoalId })
      if (result.success) { onAdded(full); return }
      setFailure({ title: failureTitle, body: result.error.code === 'SESSION_VERSION_CONFLICT'
        ? '할 일 목록이 바뀌었어요. 확인한 뒤 다시 시도해 주세요.'
        : errorText(result.error) })
    } finally {
      setBusy(false)
      submittingRef.current = false
    }
  }

  const invalid = !!failure && !failure.body
  // 길이 상한은 문구에 따라 바뀐다(결정 055: 한국어·한영 혼합 40자, 영어 전용 100자).
  const length = goalLength(text)
  const limit = existingGoalId ? MAX_GOAL_LENGTH_ENGLISH : goalMaxLength(text)
  const over = length > limit
  return <form className="add-goal-form" noValidate onSubmit={(event) => { event.preventDefault(); void add() }}>
    <h2 id="dialog-title">{full ? '어떤 할 일을 바꿀까요?' : '할 일 추가'}</h2>
    <div className="add-field">
      <label className="sr-only" htmlFor="add-input">추가할 할 일</label>
      {/* [주의] maxLength는 고정 100자다. 문구별 상한(40/100)을 넣으면 빈 칸에 영어 문구를 붙여넣을 때 40자에서 잘린다. */}
      <input id="add-input" className="add-input" type="text" maxLength={MAX_GOAL_LENGTH_ENGLISH} autoComplete="off" autoFocus placeholder="예: 자료구조 과제 정리하기"
        value={text} disabled={busy} aria-invalid={invalid || over} aria-describedby={failure ? 'add-error' : undefined}
        onChange={(event) => { setText(event.target.value); setFailure(null) }}
        onKeyDown={(event) => { if (event.key === 'Enter' && (event.repeat || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault() }} />
      {/* 오류는 입력칸 바로 아래 글자 수와 한 줄에 둔다(왼쪽 오류, 오른쪽 글자 수). */}
      <div className="add-meta">
        {failure && <div className="add-error" id="add-error" role="alert"><strong>{failure.title}</strong>{failure.body && <span>{failure.body}</span>}</div>}
        <span className={`add-count${over ? ' is-over' : length === limit ? ' is-full' : ''}`}>{length}/{limit}</span>
      </div>
    </div>
    {full && <fieldset className="add-field replace-field">
      <legend className="replace-head">할 일은 3개까지라 하나를 바꿔요</legend>
      <ul className="replace-list">
        {current.map((goal) => <li key={goal.goalId}><label>
          <input type="radio" name="replace" disabled={busy} value={goal.goalId} checked={replace === goal.goalId} onChange={() => setReplace(goal.goalId)} />
          <span title={goal.goalText}>{goal.goalText}</span>
        </label></li>)}
      </ul>
    </fieldset>}
    <div className="dialog-actions">
      <div className="row"><button className="btn btn-primary" type="submit" disabled={busy || (full && !replaceGoalId) || session.status !== 'RUNNING' || !text.trim()}>
        {busy ? '저장하는 중…' : action}
      </button></div>
      <button className="btn-text" type="button" disabled={busy} onClick={onClose}>취소</button>
    </div>
  </form>
}
