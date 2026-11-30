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
    slots: [{ weekday: 1, slot: 1, rate: 0 }, { weekday: 3, slot: 2, rate: 91 }],
    goalTypes: [{ label: '코딩', rate: 80, judgedMs: 250_000 }],
    firstOffTaskMs: [0, null, 300_000, 600_000],
    firstOffTaskMedianMs: 300_000,
    previousFirstOffTaskMedianMs: 120_000,
    reminder: { enabled: false, nextAtActiveMs: null },
  })
})

test('서버 7개 시간대를 4칸으로 합쳐 30분 기준과 비율을 다시 계산한다', () => {
  const merged = parsePatternReport({ ...valid, timeSlots: [
    { weekday: 5, slot: 5, relatedMs: 600_000, judgedMs: 1_200_000 }, // 금 18–21시 20분
    { weekday: 5, slot: 6, relatedMs: 900_000, judgedMs: 900_000 }, // 금 21–24시 15분
    { weekday: 5, slot: 0, relatedMs: 0, judgedMs: 1_000_000 }, // 금 새벽 17분은 따로 남아 기준 미달
  ] })
  assert.deepEqual(merged.slots, [{ weekday: 5, slot: 3, rate: 71 }])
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
