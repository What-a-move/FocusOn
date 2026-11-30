import type { SessionPause, SessionSummary } from './report-contract.cjs'

export type TimelineRelation = 'RELATED' | 'UNRELATED' | 'UNCERTAIN' | 'EXCLUDED'
export type ActivityInterval = { startedAt: string; endedAt: string; relation: TimelineRelation }
type Segment = { offsetMs: number; relation: TimelineRelation | 'UNAVAILABLE'; durationMs: number }
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u
type FlowTotals = Pick<SessionSummary, 'relatedDurationMs' | 'unrelatedDurationMs' | 'uncertainDurationMs' | 'excludedDurationMs'>

export function formatFlowDuration(ms: number): string {
  if (ms > 0 && ms < 60_000) return '1분 미만'
  const minutes = Math.floor(ms / 60_000)
  const remainder = minutes % 60
  return minutes < 60 ? `${minutes}분` : `${Math.floor(minutes / 60)}시간${remainder ? ` ${remainder}분` : ''}`
}

export function parseActivityTimeline(value: unknown): ActivityInterval[] | undefined {
  if (!Array.isArray(value)) return undefined
  const intervals: ActivityInterval[] = []
  let previousEnd = -Infinity
  for (const item of value) {
    if (!item || typeof item.startedAt !== 'string' || typeof item.endedAt !== 'string') return undefined
    const { startedAt, endedAt, relation } = item
    if (!ISO_INSTANT.test(startedAt) || !ISO_INSTANT.test(endedAt)) return undefined
    const start = Date.parse(startedAt)
    const end = Date.parse(endedAt)
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < previousEnd || start >= end
      || (relation !== 'RELATED' && relation !== 'UNRELATED' && relation !== 'UNCERTAIN' && relation !== 'EXCLUDED')) return undefined
    intervals.push({ startedAt, endedAt, relation })
    previousEnd = end
  }
  return intervals
}

/** Confirmed server intervals on the active-time axis. Pauses break continuity even when their width is removed. */
export function projectTimeline(
  summary: Pick<SessionSummary, 'activityTimeline' | 'startedAt' | 'endedAt' | 'accumulatedActiveMs'>
    & Partial<FlowTotals & Pick<SessionSummary, 'extensionCount'>>,
  pauses: SessionPause[],
) {
  const { activityTimeline, startedAt, endedAt, accumulatedActiveMs, extensionCount } = summary
  if (!activityTimeline?.length || !startedAt || !endedAt || accumulatedActiveMs <= 0) return null
  const start = Date.parse(startedAt)
  const end = Date.parse(endedAt)
  if (end <= start) return null

  const intervals = activityTimeline.map((interval) => ({
    start: Date.parse(interval.startedAt), end: Date.parse(interval.endedAt), relation: interval.relation,
  }))
  const segments: Segment[] = []
  const totals = { RELATED: 0, UNRELATED: 0, UNCERTAIN: 0, EXCLUDED: 0, UNAVAILABLE: 0 }
  let elapsed = 0
  let runningMs = 0
  let intervalIndex = 0
  let longestMs = 0

  function addRunning(from: number, until: number) {
    runningMs += Math.max(0, until - from)
    const activeEnd = Math.min(until, from + accumulatedActiveMs - elapsed)
    let current = from
    let previous: Segment | undefined
    function add(stop: number, relation: Segment['relation']) {
      const durationMs = stop - current
      if (durationMs <= 0) return
      if (previous?.relation === relation) previous.durationMs += durationMs
      else {
        previous = { offsetMs: elapsed, relation, durationMs }
        segments.push(previous)
      }
      if (relation === 'RELATED') longestMs = Math.max(longestMs, previous.durationMs)
      totals[relation] += durationMs
      elapsed += durationMs
      current = stop
    }

    while (current < activeEnd && intervalIndex < intervals.length) {
      const interval = intervals[intervalIndex]
      if (interval.start >= activeEnd) break
      if (interval.end <= current) { intervalIndex += 1; continue }
      add(interval.start, 'UNAVAILABLE')
      add(Math.min(interval.end, activeEnd), interval.relation)
    }
    add(activeEnd, 'UNAVAILABLE')
  }

  let runningFrom = start
  for (const pause of pauses) {
    const pausedAt = Math.min(end, Date.parse(pause.pausedAt))
    const resumedAt = pause.resumedAt ? Math.min(end, Date.parse(pause.resumedAt)) : end
    addRunning(runningFrom, pausedAt)
    runningFrom = Math.max(runningFrom, resumedAt)
  }
  addRunning(runningFrom, end)

  // shortcut: 연장 대기 위치가 응답에 없으면 확정 합계 막대를 쓴다. 서버가 실행 구간을 제공하면 시간순으로 그린다.
  const roundingToleranceMs = intervals.length + pauses.length + 1
  if (extensionCount && runningMs - accumulatedActiveMs > roundingToleranceMs) return null
  const confirmed = {
    RELATED: summary.relatedDurationMs,
    UNRELATED: summary.unrelatedDurationMs,
    UNCERTAIN: summary.uncertainDurationMs,
    EXCLUDED: summary.excludedDurationMs,
  } as const
  if ((Object.keys(confirmed) as TimelineRelation[]).some((relation) => {
    const serverMs = confirmed[relation]
    return serverMs != null && Math.abs(totals[relation] - serverMs) > roundingToleranceMs
  })) return null
  if (totals.RELATED + totals.UNRELATED + totals.UNCERTAIN + totals.EXCLUDED === 0) return null
  const unplacedMs = accumulatedActiveMs - elapsed
  if (unplacedMs > 0) {
    segments.push({ offsetMs: elapsed, relation: 'UNAVAILABLE', durationMs: unplacedMs })
    totals.UNAVAILABLE += unplacedMs
  }
  return { segments, totals, longestMs }
}

/** 판단 보류·제외 사이트·분석 안 됨을 제외하고, 비교할 때도 화면에 표시되는 정수 비율을 쓴다.
 * 서버 합계를 우선 사용하고, 합계가 없더라도 확인된 제외 구간은 분석 안 됨에서 뺀다. */
export function flowOf(summary: SessionSummary, timeline: ReturnType<typeof projectTimeline> = null) {
  const related = summary.relatedDurationMs ?? timeline?.totals.RELATED ?? null
  const unrelated = summary.unrelatedDurationMs ?? timeline?.totals.UNRELATED ?? null
  const uncertain = summary.uncertainDurationMs ?? timeline?.totals.UNCERTAIN ?? null
  if (related === null || unrelated === null || uncertain === null) return null
  const excluded = summary.excludedDurationMs ?? (timeline?.totals.EXCLUDED || null)
  const judged = related + unrelated
  const unavailable = Math.max(0, summary.accumulatedActiveMs - judged - uncertain - (excluded ?? 0))
  const rate = judged >= 60_000 ? Math.round((related / judged) * 100) : null
  return { related, unrelated, uncertain, excluded, unavailable, rate }
}

/**
 * 회차 요약은 멈춤 횟수·시간을 주지 않으므로 일시정지 목록으로 센다. 직접 멈춘 것(USER)의 횟수·시간과 자동 멈춤 사유를 나누고,
 * 재개 없이 끝난 멈춤은 종료 시각까지로 본다.
 */
export function pauseRecord(pauses: SessionPause[], endedAt: string | null) {
  const end = endedAt ? Date.parse(endedAt) : NaN
  let pauseCount = 0
  let totalPausedMs = 0
  const autoReasons: string[] = []
  for (const { pausedAt, resumedAt, pauseReason } of pauses) {
    if (pauseReason !== 'USER') { autoReasons.push(pauseReason); continue }
    const to = resumedAt ? Date.parse(resumedAt) : end
    pauseCount += 1
    if (Number.isFinite(to)) totalPausedMs += Math.max(0, to - Date.parse(pausedAt))
  }
  return { pauseCount, totalPausedMs, autoPauseCount: autoReasons.length, autoReasons }
}
