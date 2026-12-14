// node --test --experimental-strip-types tests/renderer/recent-sessions.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadRecentSessions } from '../../shared/api/dashboard-api.ts'

const calendar = (counts: Record<string, number>) => ({ month: '2026-12', studyDayCount: 0, days: Object.entries(counts).map(([date, sessionCount]) => ({ date, sessionCount, hasStudyActivity: true, totalActiveMs: 0 })) }) as never
const daily = (date: string, n: number) => ({ success: true as const, data: { date, totalActiveMs: 0, sessions: Array.from({ length: n }, (_, i) => ({ sessionId: `${date}#${i}`, startedAt: `${date}T0${i}:00:00Z`, endedAt: `${date}T0${i}:30:00Z` })) } as never })
// 날짜별 응답을 각자 늦게 풀 수 있는 가짜 API. 호출 순서와 동시에 떠 있는 수를 기록한다.
function fake(actual: Record<string, number>, fail: string[] = [], delay: Record<string, number> = {}) {
  const calls: string[] = []; let open = 0; let peak = 0
  const get = async (date: string) => {
    calls.push(date); peak = Math.max(peak, ++open)
    await new Promise((r) => setTimeout(r, delay[date] ?? 1)); open--
    return fail.includes(date) ? { success: false as const, error: { code: 'X', retryable: true } } : daily(date, actual[date] ?? 0)
  }
  return { get, calls, peak: () => peak }
}
const ids = (r: Awaited<ReturnType<typeof loadRecentSessions>>) => r.success ? r.data.map((s) => s.sessionId) : r.error.code

test('흩어진 날짜는 한꺼번에 요청하고 날짜 최신순으로 잇는다(응답 순서 역전 포함)', async () => {
  const f = fake({ '2026-12-10': 1, '2026-12-05': 1, '2026-12-01': 1 }, [], { '2026-12-10': 30, '2026-12-01': 1 })
  const r = await loadRecentSessions(calendar({ '2026-12-01': 1, '2026-12-05': 1, '2026-12-10': 1 }), '2026-12-14', 3, f.get)
  assert.deepEqual(ids(r), ['2026-12-10#0', '2026-12-05#0', '2026-12-01#0'])
  assert.equal(f.peak(), 3); assert.equal(f.calls.length, 3)
})
test('한 날짜에 3건 이상이면 그 날짜만 1회 요청한다', async () => {
  const f = fake({ '2026-12-10': 4 })
  const r = await loadRecentSessions(calendar({ '2026-12-10': 4, '2026-12-05': 1 }), '2026-12-14', 3, f.get)
  assert.deepEqual(f.calls, ['2026-12-10']); assert.deepEqual(ids(r), ['2026-12-10#3', '2026-12-10#2', '2026-12-10#1'])
})
test('기록 없음·오늘 이후 날짜는 요청하지 않는다', async () => {
  const f = fake({})
  assert.deepEqual(ids(await loadRecentSessions(calendar({ '2026-12-01': 0, '2026-12-20': 2 }), '2026-12-14', 3, f.get)), [])
  assert.equal(f.calls.length, 0)
})
test('달력 건수가 실제보다 많으면 남은 날짜를 이어서 요청한다', async () => {
  const f = fake({ '2026-12-10': 1, '2026-12-08': 0, '2026-12-05': 1, '2026-12-01': 1 })
  const r = await loadRecentSessions(calendar({ '2026-12-10': 2, '2026-12-08': 1, '2026-12-05': 1, '2026-12-01': 1 }), '2026-12-14', 3, f.get)
  assert.deepEqual(ids(r), ['2026-12-10#0', '2026-12-05#0', '2026-12-01#0'])
  assert.deepEqual(f.calls, ['2026-12-10', '2026-12-08', '2026-12-05', '2026-12-01'])
})
test('실패는 날짜 순서에서 먼저 닿은 것을 돌려주고, 이미 3건을 채운 뒤의 실패는 무시한다', async () => {
  const a = fake({ '2026-12-10': 1, '2026-12-05': 1 }, ['2026-12-05', '2026-12-01'], { '2026-12-01': 1, '2026-12-05': 20 })
  assert.equal(ids(await loadRecentSessions(calendar({ '2026-12-10': 1, '2026-12-05': 1, '2026-12-01': 1 }), '2026-12-14', 3, a.get)), 'X')
  const b = fake({ '2026-12-10': 3 }, ['2026-12-05'])
  assert.equal(ids(await loadRecentSessions(calendar({ '2026-12-10': 1, '2026-12-05': 1, '2026-12-01': 1 }), '2026-12-14', 3, b.get)).length, 3)
})
