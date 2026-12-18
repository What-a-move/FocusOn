const assert = require('node:assert/strict')
const test = require('node:test')
const { isPatternRange, parsePatternReport } = require('../../dist-electron/shared/report-patterns.cjs')
const { ReportService } = require('../../dist-electron/main/report-ipc.cjs')

const valid = {
  sessionCount: 4,
  timeSlots: [
    { weekday: 1, slot: 2, relatedMs: 0, judgedMs: 1_800_000 },
    { weekday: 2, slot: 2, relatedMs: 1_500_000, judgedMs: 1_799_999 },
    { weekday: 3, slot: 4, relatedMs: 1_817_000, judgedMs: 2_000_000 },
  ],
  goalTypes: [{ label: '코딩', relatedMs: 200_000, judgedMs: 250_000 }],
  firstOffTaskMs: [0, null, 300_000, 600_000],
  previousFirstOffTaskMs: [60_000, 180_000],
  reminder: { enabled: false, nextAtActiveMs: 120_000 },
}

test('요일 칸은 30분 이상 표시하고 0%와 첫 이탈 0초를 실제 기록으로 유지한다', () => {
  assert.deepEqual(parsePatternReport(valid), {
    sessionCount: 4,
    slots: [{ weekday: 1, slot: 2, rate: 0 }, { weekday: 3, slot: 4, rate: 91 }],
    goalTypes: [{ label: '코딩', rate: 80, judgedMs: 250_000 }],
    firstOffTaskMs: [0, null, 300_000, 600_000],
    firstOffTaskMedianMs: 300_000,
    previousFirstOffTaskMedianMs: 120_000,
    reminder: { enabled: false, nextAtActiveMs: null },
  })
})

test('서버 7개 시간대를 합치지 않고 칸마다 30분 기준을 적용해 요일·시간 순으로 둔다', () => {
  const { slots } = parsePatternReport({ ...valid, timeSlots: [
    { weekday: 5, slot: 6, relatedMs: 1_800_000, judgedMs: 1_800_000 },
    { weekday: 5, slot: 5, relatedMs: 600_000, judgedMs: 1_200_000 }, // 20분: 옆 칸과 더하지 않는다
    { weekday: 5, slot: 0, relatedMs: 900_000, judgedMs: 1_800_000 },
  ] })
  assert.deepEqual(slots, [{ weekday: 5, slot: 0, rate: 50 }, { weekday: 5, slot: 6, rate: 100 }])
})

test('표본 없음과 미연동 알림을 보존하고 범위·비율·중복 칸 검증을 적용한다', () => {
  assert.equal(parsePatternReport({ ...valid, firstOffTaskMs: [null], reminder: undefined }).firstOffTaskMedianMs, null)
  assert.equal(parsePatternReport({ ...valid, reminder: undefined }).reminder, null)
  assert.equal(parsePatternReport({ ...valid, timeSlots: [valid.timeSlots[0], valid.timeSlots[0]] }), null)
  assert.equal(parsePatternReport({ ...valid, timeSlots: [{ ...valid.timeSlots[0], slot: 7 }] }), null)
  assert.equal(parsePatternReport({ ...valid, goalTypes: [{ ...valid.goalTypes[0], relatedMs: 300_000 }] }), null)
  assert.equal(parsePatternReport({ ...valid, firstOffTaskMs: [-1] }), null)
  assert.equal(isPatternRange(7), true)
  assert.equal(isPatternRange('7'), false)
  assert.equal(isPatternRange(8), false)
})

test('기간과 기기 시간대를 붙인 인증 GET으로 집계를 조회한다', async () => {
  const service = new ReportService({ authorizedRequest: async (request) => {
    const url = new URL(request.path, 'http://localhost')
    assert.equal(url.pathname, '/api/v1/reports/patterns')
    assert.equal(url.searchParams.get('days'), '30')
    assert.equal(url.searchParams.get('timeZone'), Intl.DateTimeFormat().resolvedOptions().timeZone)
    assert.equal(request.method, 'GET')
    assert.equal(request.withDeviceId, true)
    return { success: true, data: request.parse(valid) }
  } })
  assert.deepEqual(await service.getPatterns(30), { success: true, data: parsePatternReport(valid) })
})

test('선택 기간의 전체 분포는 최근 10회 표본과 별도로 읽고 0분과 빈 배열을 유지한다', () => {
  const firstOffTaskHistogram = [{ minute: 0, count: 11 }, { minute: 45, count: 1 }]
  const result = parsePatternReport({ ...valid, sessionCount: 12, firstOffTaskHistogram })
  assert.deepEqual(result.firstOffTaskHistogram, firstOffTaskHistogram)
  assert.deepEqual(result.firstOffTaskMs, valid.firstOffTaskMs)
  assert.deepEqual(parsePatternReport({ ...valid, firstOffTaskHistogram: [] }).firstOffTaskHistogram, [])
})

test('잘못된 첫 이탈 분포만 버리고 기존 패턴·표본을 그대로 반환한다', () => {
  const fallback = parsePatternReport(valid)
  for (const firstOffTaskHistogram of [
    null, {}, [null], [{ minute: -1, count: 1 }], [{ minute: 1.5, count: 1 }], [{ minute: 0, count: 0 }],
    [{ minute: 0, count: 5 }], [{ minute: 0, count: 3 }, { minute: 1, count: 2 }],
    [{ minute: 1, count: 1 }, { minute: 1, count: 1 }], [{ minute: 2, count: 1 }, { minute: 1, count: 1 }],
  ]) assert.deepEqual(parsePatternReport({ ...valid, firstOffTaskHistogram }), fallback)
})
