import type { SessionPause, SessionSummary } from './report-contract.cjs'

export type TimelineRelation = 'RELATED' | 'UNRELATED' | 'UNCERTAIN' | 'EXCLUDED'
export type RawTimelineRelation = TimelineRelation | 'UNAVAILABLE'
export type DisplayRelation = 'RELATED' | 'UNRELATED' | 'UNCERTAIN' | 'UNANALYSED'
export type ActivityInterval = { startedAt: string; endedAt: string; relation: TimelineRelation }
type Segment = { offsetMs: number; relation: RawTimelineRelation; durationMs: number }
export type DisplaySegment = { relation: DisplayRelation; ms: number; from: number; to: number }
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u
type FlowTotals = Pick<SessionSummary, 'relatedDurationMs' | 'unrelatedDurationMs' | 'uncertainDurationMs' | 'excludedDurationMs'>

export const wholeMinutes = (ms: number): number => Math.floor(ms / 60_000)

export function formatFlowDuration(ms: number): string {
  if (ms > 0 && ms < 60_000) return '1분 미만'
  const minutes = wholeMinutes(ms)
  const remainder = minutes % 60
  return minutes < 60 ? `${minutes}분` : `${Math.floor(minutes / 60)}시간${remainder ? ` ${remainder}분` : ''}`
}

/** 1분 미만 구간은 0분으로 두고, 1분 이상 구간의 내림 합이 전체 분보다 모자란 만큼 나머지 초가 큰 순서(동률은 입력 순서)로 1분씩 더한다. */
export function apportionFlowMinutes<K extends string>(entries: ReadonlyArray<readonly [K, number]>): Map<K, number> {
  const result = new Map<K, number>()
  const eligible: Array<{ key: K; rest: number; order: number }> = []
  let eligibleMs = 0
  let floorSum = 0
  entries.forEach(([key, ms], order) => {
    const minutes = ms >= 60_000 ? wholeMinutes(ms) : 0
    result.set(key, minutes)
    if (ms < 60_000) return
    eligible.push({ key, rest: ms % 60_000, order })
    eligibleMs += ms
    floorSum += minutes
  })
  const deficit = wholeMinutes(eligibleMs) - floorSum
  eligible.sort((a, b) => b.rest - a.rest || a.order - b.order)
  for (const { key } of eligible.slice(0, deficit)) result.set(key, (result.get(key) ?? 0) + 1)
  return result
}

export function formatFlowMinutes(ms: number, minutes: number): string {
  if (ms > 0 && ms < 60_000) return '1분 미만'
  return minutes < 60 ? `${minutes}분` : `${Math.floor(minutes / 60)}시간${minutes % 60 ? ` ${minutes % 60}분` : ''}`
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

export type WaitingInterval = { startedAt: string; endedAt: string }

/** 목표 도달 뒤 대기 구간이다. 형식이 다르면 구간이 없는 것처럼 두고, 흐름은 서버 합계로 보여 준다. */
export function parseWaitingIntervals(value: unknown): WaitingInterval[] | undefined {
  if (!Array.isArray(value) || value.length > 100) return undefined
  const intervals: WaitingInterval[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') return undefined
    const { startedAt, endedAt } = item as Record<string, unknown>
    if (typeof startedAt !== 'string' || typeof endedAt !== 'string'
      || !ISO_INSTANT.test(startedAt) || !ISO_INSTANT.test(endedAt)) return undefined
    const start = Date.parse(startedAt)
    const end = Date.parse(endedAt)
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return undefined
    intervals.push({ startedAt, endedAt })
  }
  return intervals
}

/** Confirmed server intervals on the active-time axis. Pauses and target waits break continuity even when their width is removed. */
export function projectTimeline(
  summary: Pick<SessionSummary, 'activityTimeline' | 'startedAt' | 'endedAt' | 'accumulatedActiveMs'>
    & Partial<FlowTotals & Pick<SessionSummary, 'extensionCount' | 'waitingIntervals'>>,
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

  // 일시정지와 목표 도달 뒤 대기는 모두 활동 시간이 아니다. 시작 순서로 함께 뺀다.
  const gaps = [
    ...pauses.map((pause) => ({ from: Date.parse(pause.pausedAt), to: pause.resumedAt ? Date.parse(pause.resumedAt) : end })),
    ...(summary.waitingIntervals ?? []).map((wait) => ({ from: Date.parse(wait.startedAt), to: Date.parse(wait.endedAt) })),
  ].sort((a, b) => a.from - b.from)
  let runningFrom = start
  for (const gap of gaps) {
    addRunning(runningFrom, Math.min(end, gap.from))
    runningFrom = Math.max(runningFrom, Math.min(end, gap.to))
  }
  addRunning(runningFrom, end)

  // 연장 대기 구간이 응답에 없는 회차(구버전 서버·이전 기록)는 위치를 알 수 없어 확정 합계 막대를 쓴다.
  const roundingToleranceMs = intervals.length + gaps.length + 1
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

export type FlowSummary = NonNullable<ReturnType<typeof flowOf>>
export type TimelineProjection = NonNullable<ReturnType<typeof projectTimeline>>
export type DisplayFlow = {
  analysed: boolean
  totals: Array<[DisplayRelation, number]>
  legend: Array<[DisplayRelation, number]>
  segments: DisplaySegment[]
}

/** 화면 표시(띠·범례·팝오버)에서는 제외 사이트(EXCLUDED)와 분석 안 됨(UNAVAILABLE)을 하나의 분석 제외(UNANALYSED)로 합친다. */
export function toDisplayRelation(relation: RawTimelineRelation): DisplayRelation {
  return relation === 'EXCLUDED' || relation === 'UNAVAILABLE' ? 'UNANALYSED' : relation
}

/** 구간 목록을 화면 표시 분류로 바꾼 뒤 연속된 같은 분류를 한 칸으로 잇는다(예: 연속 EXCLUDED + UNAVAILABLE). */
export function mergeDisplaySegments(segments: ReadonlyArray<Pick<Segment, 'offsetMs' | 'relation' | 'durationMs'>>): DisplaySegment[] {
  const merged: DisplaySegment[] = []
  for (const { offsetMs, relation, durationMs } of segments) {
    if (durationMs <= 0) continue
    const displayRelation = toDisplayRelation(relation)
    const last = merged[merged.length - 1]
    if (last?.relation === displayRelation) {
      last.ms += durationMs
      last.to = offsetMs + durationMs
    } else {
      merged.push({ relation: displayRelation, ms: durationMs, from: offsetMs, to: offsetMs + durationMs })
    }
  }
  return merged
}

/** flowOf와 projectTimeline 결과를 4분류(목표·다른·보류·분석 제외) 합계·범례·타임라인 구간으로 정리한다. */
export function buildDisplayFlow(flow: FlowSummary | null, timeline: TimelineProjection | null): DisplayFlow {
  const analysed = flow !== null && flow.related + flow.unrelated + flow.uncertain + (flow.excluded ?? 0) > 0
  if (!analysed) return { analysed: false, totals: [], legend: [], segments: [] }
  const excludedMs = (flow.excluded ?? 0) + flow.unavailable
  const totals: Array<[DisplayRelation, number]> = [
    ['RELATED', flow.related],
    ['UNRELATED', flow.unrelated],
    ['UNCERTAIN', flow.uncertain],
    ['UNANALYSED', excludedMs],
  ]
  const legend = totals.filter(([relation, ms]) => relation !== 'UNANALYSED' || ms > 0)
  const segments = timeline
    ? mergeDisplaySegments(timeline.segments)
    : totals.filter(([, ms]) => ms > 0).map(([relation, ms]) => ({ relation, ms, from: 0, to: 0 }))
  return { analysed: true, totals, legend, segments }
}
