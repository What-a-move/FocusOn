import type { ClarifyInput, GoalDecision, PreviousAnswer } from '../../electron/shared/goal-contract.cjs'

/** 서버는 첫 턴(답 0개)에 세션 ID가 오면 거부한다. 남은 ID가 새 대화에 새지 않게 여기서 막는다. */
export const buildClarifyRequest = (goalText: string, previousAnswers: PreviousAnswer[], clarificationSessionId: string | null): ClarifyInput => ({
  goalText: goalText.trim(),
  conversationTurn: previousAnswers.length,
  previousAnswers,
  ...(previousAnswers.length > 0 && clarificationSessionId ? { clarificationSessionId } : {}),
})

/** INVALID 응답의 세션은 이어 쓰지 않는다. 그 외에는 응답 값, 없으면 지금 값을 유지한다. */
export const nextClarificationSessionId = (decision: GoalDecision, responseSessionId: string | null, currentSessionId: string | null): string | null =>
  decision === 'INVALID' ? null : responseSessionId ?? currentSessionId
