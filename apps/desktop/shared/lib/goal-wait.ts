/** 오래 걸리는 확인·저장 동안 진행 카드에 보일 줄과 머리글. 저장은 줄마다 하나씩 끝나므로 savedCount가 곧 끝난 줄 수다. */
export type GoalWait = { caption: string; items: string[]; done: number }

export function goalWait(kind: 'clarify' | 'save', draft: string, review: { goal: string; caption: string; candidates?: string[] } | null, savedCount: number): GoalWait {
  if (kind === 'clarify' || !review) return { caption: '적은 할 일', items: [draft.trim()], done: 0 }
  const items = review.candidates ?? [review.goal]
  const caption = items.length > 1 ? `${review.caption} · ${Math.min(savedCount + 1, items.length)} / ${items.length}` : review.caption
  return { caption, items, done: savedCount }
}
