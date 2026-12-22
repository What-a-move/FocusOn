/** 나눈 할 일을 저장하는 동안 보일 머리글과 줄. 줄마다 하나씩 끝나므로 savedCount가 곧 끝난 줄 수다. */
export type GoalWait = { caption: string; items: string[]; done: number }

export function goalWait(caption: string, items: string[], savedCount: number): GoalWait {
  return { caption: items.length > 1 ? `${caption} · ${Math.min(savedCount + 1, items.length)} / ${items.length}` : caption, items, done: savedCount }
}
