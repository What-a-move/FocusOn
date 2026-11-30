export type PatternRange = 7 | 30

export type PatternReport = {
  sessionCount: number
  slots: { weekday: number; slot: number; rate: number }[]
  goalTypes: { label: string; rate: number; judgedMs: number }[]
  firstOffTaskMs: (number | null)[]
  firstOffTaskMedianMs: number | null
  previousFirstOffTaskMedianMs: number | null
  reminder: { enabled: boolean; nextAtActiveMs: number | null } | null
}

// 서버 slot 0~6(0–6·6–9·9–12·12–15·15–18·18–21·21–24시) → 화면 4칸(새벽·오전·오후·저녁)
const BAND_OF_SLOT = [0, 1, 1, 2, 2, 3, 3]
const BANDS = 4

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

export function isPatternRange(value: unknown): value is PatternRange {
  return value === 7 || value === 30
}

export function patternMedian(values: readonly (number | null)[]): number | null {
  const sorted = values.filter((value): value is number => value !== null).sort((a, b) => a - b)
  if (sorted.length === 0) return null
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? Math.round((sorted[mid - 1] + sorted[mid]) / 2) : sorted[mid]
}

function parseRate(row: Record<string, unknown>) {
  const { relatedMs, judgedMs } = row
  return isCount(relatedMs) && isCount(judgedMs) && relatedMs <= judgedMs
    ? { rate: judgedMs === 0 ? 0 : Math.round(100 * relatedMs / judgedMs), judgedMs }
    : null
}

function isSample(value: unknown): value is (number | null)[] {
  return Array.isArray(value) && value.length <= 10 && value.every((item) => item === null || isCount(item))
}

/** Proposed aggregate-only report. Input rows never carry individual session IDs or screen/goal text. */
export function parsePatternReport(value: unknown): PatternReport | null {
  if (!isRecord(value)) return null
  const { sessionCount, timeSlots, goalTypes, firstOffTaskMs, previousFirstOffTaskMs } = value
  if (!isCount(sessionCount) || !Array.isArray(timeSlots) || timeSlots.length > 49
    || !Array.isArray(goalTypes) || goalTypes.length > 40 || !isSample(firstOffTaskMs)
    || firstOffTaskMs.length > sessionCount || !isSample(previousFirstOffTaskMs)) return null

  // 서버의 7개 시간대를 새벽·오전·오후·저녁 4칸으로 합쳐 칸 수를 줄이고 칸마다 표본을 늘린다.
  const sums = new Map<number, { relatedMs: number; judgedMs: number }>()
  const slotKeys = new Set<number>()
  for (const row of timeSlots) {
    if (!isRecord(row)) return null
    const { weekday, slot } = row
    const entry = parseRate(row)
    if (!entry || !isCount(weekday) || weekday < 1 || weekday > 7 || !isCount(slot) || slot > 6) return null
    const key = (weekday - 1) * 7 + slot
    if (slotKeys.has(key)) return null
    slotKeys.add(key)
    const bandKey = (weekday - 1) * BANDS + BAND_OF_SLOT[slot]
    const sum = sums.get(bandKey) ?? { relatedMs: 0, judgedMs: 0 }
    sums.set(bandKey, { relatedMs: sum.relatedMs + (row.relatedMs as number), judgedMs: sum.judgedMs + entry.judgedMs })
  }
  const slots: PatternReport['slots'] = [...sums].sort(([a], [b]) => a - b)
    .filter(([, sum]) => sum.judgedMs >= 30 * 60_000)
    .map(([key, sum]) => ({ weekday: Math.floor(key / BANDS) + 1, slot: key % BANDS, rate: Math.round(100 * sum.relatedMs / sum.judgedMs) }))

  const types: PatternReport['goalTypes'] = []
  const labels = new Set<string>()
  for (const row of goalTypes) {
    if (!isRecord(row) || typeof row.label !== 'string' || row.label.length > 40) return null
    const label = row.label.trim()
    const entry = parseRate(row)
    if (!label || !entry || labels.has(label)) return null
    labels.add(label)
    if (entry.judgedMs >= 60_000) types.push({ label, ...entry })
  }

  const reminder = value.reminder
  return {
    sessionCount, slots, goalTypes: types.sort((a, b) => b.rate - a.rate || b.judgedMs - a.judgedMs),
    firstOffTaskMs, firstOffTaskMedianMs: patternMedian(firstOffTaskMs), previousFirstOffTaskMedianMs: patternMedian(previousFirstOffTaskMs),
    reminder: isRecord(reminder) && typeof reminder.enabled === 'boolean'
      ? { enabled: reminder.enabled, nextAtActiveMs: reminder.enabled && isCount(reminder.nextAtActiveMs) ? reminder.nextAtActiveMs : null }
      : null,
  }
}
