const assert = require('node:assert/strict')
const test = require('node:test')
const { ReportService } = require('../../dist-electron/main/report-ipc.cjs')
const { parseCalendar, parseDaily, isValidDate, isValidMonth, isValidSessionId, parseSessionSummary, parseSessionPauses, parseLearningSummary } = require('../../dist-electron/shared/report-contract.cjs')

const calendar = { month: '2026-10', studyDayCount: 1, days: [{ date: '2026-10-24', totalActiveMs: 1500000, sessionCount: 1, hasStudyActivity: true }] }
const daily = { date: '2026-10-24', totalActiveMs: 1500000, sessions: [{ sessionId: '7', goalTextSnapshot: '미적분 예제 풀기', startedAt: '2026-10-24T01:00:00Z', endedAt: '2026-10-24T01:25:00Z', accumulatedActiveMs: 1500000 }], interruptions: [], summary: {} }

test('달력 응답은 계약 형식만 통과시키고 다른 달 날짜나 음수 시간은 거부한다', () => {
  assert.deepEqual(parseCalendar(calendar), calendar)
  assert.equal(parseCalendar({ ...calendar, days: [{ ...calendar.days[0], date: '2026-11-01' }] }), null)
  assert.equal(parseCalendar({ ...calendar, days: [{ ...calendar.days[0], totalActiveMs: -1 }] }), null)
  assert.equal(parseCalendar({ ...calendar, studyDayCount: '1' }), null)
})

test('일간 리포트 세션은 목표 snapshot과 누적 시간만 화면 형식으로 바꾼다', () => {
  assert.deepEqual(parseDaily(daily), {
    date: '2026-10-24', totalActiveMs: 1500000,
    sessions: [{ sessionId: '7', goal: '미적분 예제 풀기', startedAt: '2026-10-24T01:00:00Z', endedAt: '2026-10-24T01:25:00Z', activeMs: 1500000 }],
  })
  assert.equal(parseDaily({ ...daily, sessions: [{ ...daily.sessions[0], goalTextSnapshot: undefined }] }), null)
})

test('월·날짜 입력은 실제로 있는 값만 받는다', () => {
  assert.equal(isValidMonth('2026-10'), true)
  assert.equal(isValidMonth('2026-13'), false)
  assert.equal(isValidDate('2026-02-29'), false)
  assert.equal(isValidDate('2028-02-29'), true)
  assert.equal(isValidDate('2026-10-24&x=1'), false)
})

test('리포트 조회는 X-Device-Id를 붙인 GET으로 보낸다', async () => {
  const requests = []
  const service = new ReportService({ authorizedRequest: async (request) => { requests.push(request); return { success: true, data: request.parse(request.path.includes('calendar') ? calendar : daily) } } })
  assert.equal((await service.getCalendar('2026-10')).success, true)
  assert.equal((await service.getDaily('2026-10-24')).success, true)
  assert.deepEqual(requests.map(({ path, method, withDeviceId }) => ({ path, method, withDeviceId })), [
    { path: '/api/v1/reports/calendar?month=2026-10', method: 'GET', withDeviceId: true },
    { path: '/api/v1/reports/daily?date=2026-10-24', method: 'GET', withDeviceId: true },
  ])
})

test('세션 요약은 필수 값만 요구하고 나머지는 없으면 null로 둔다', () => {
  const base = { sessionId: '7', goalSnapshot: '미적분 예제 풀기', targetDurationMs: 1500000, accumulatedActiveMs: 1200000 }
  const parsed = parseSessionSummary({ ...base, status: 'ABANDONED', relatedDurationMs: 600000, unrelatedDurationMs: -1, autoPauseReasons: ['SYSTEM', 3] })
  assert.equal(parsed.goalText, '미적분 예제 풀기')
  assert.equal(parsed.status, 'ABANDONED')
  assert.equal(parsed.relatedDurationMs, 600000)
  assert.equal(parsed.unrelatedDurationMs, null)
  assert.equal(parsed.totalPausedMs, null)
  assert.deepEqual(parsed.autoPauseReasons, ['SYSTEM'])
  assert.equal(parseSessionSummary({ ...base, goalSnapshot: undefined }), null)
  assert.equal(parseSessionSummary({ ...base, accumulatedActiveMs: '1' }), null)
})

test('학습 정리는 정해진 상태만 받고 빈 요약은 null로 둔다', () => {
  assert.deepEqual(parseLearningSummary({ learningSummaryStatus: 'READY', overview: '극한 정의를 정리함' }), { status: 'READY', overview: '극한 정의를 정리함', keyConcepts: [], nextStartPrompt: null })
  assert.deepEqual(parseLearningSummary({ learningSummaryStatus: 'GENERATING', overview: '' }), { status: 'GENERATING', overview: null, keyConcepts: [], nextStartPrompt: null })
  assert.equal(parseLearningSummary({ learningSummaryStatus: 'DONE' }), null)
})

test('핵심 개념은 이름·설명이 있는 것만 최대 5개 받고 다음 시작 지점을 읽는다', () => {
  const concept = (name) => ({ name, briefExplanation: `${name} 설명`, sessionEvidence: '예제로 확인함' })
  const parsed = parseLearningSummary({
    learningSummaryStatus: 'READY', overview: '요약', nextStartPrompt: '예제 5번 풀기',
    keyConcepts: [concept('극한'), { name: '설명 없음' }, { name: '  ', briefExplanation: '  ' }, concept('좌극한'), concept('우극한'), concept('약분'), concept('연속'), concept('여섯째')],
  })
  assert.deepEqual(parsed.keyConcepts.map((item) => item.name), ['극한', '좌극한', '우극한', '약분', '연속'])
  assert.equal(parsed.nextStartPrompt, '예제 5번 풀기')
})

test('세션 ID는 경로에 넣어도 안전한 값만 받는다', () => {
  assert.equal(isValidSessionId('7'), true)
  assert.equal(isValidSessionId('a1-b2_c3'), true)
  assert.equal(isValidSessionId('7/../x'), false)
  assert.equal(isValidSessionId(''), false)
  assert.equal(isValidSessionId(7), false)
})

test('세션 요약·학습 정리는 세션 경로로 GET을 보낸다', async () => {
  const requests = []
  const service = new ReportService({ authorizedRequest: async (request) => { requests.push(request); return { success: true, data: null } } })
  await service.getSessionSummary('7')
  await service.getLearningSummary('7')
  assert.deepEqual(requests.map(({ path, method }) => ({ path, method })), [
    { path: '/api/v1/sessions/7/summary', method: 'GET' },
    { path: '/api/v1/sessions/7/learning-summary', method: 'GET' },
  ])
})

test('노트 목록은 형식이 맞는 노트만 남기고, 다음 쪽은 cursor로 GET /learning-summaries를 부른다', async () => {
  const { parseLearningNoteList, isNoteCursor } = require('../../dist-electron/shared/report-contract.cjs')
  const note = { sessionId: '7', goalSnapshot: '미적분 예제 풀기', studyDate: '2026-10-24', startedAt: '2026-10-24T01:00:00Z', endedAt: '2026-10-24T01:25:00Z', accumulatedActiveMs: 1500000, overview: '요약', keyConcepts: [{ name: '극한', briefExplanation: '다가가는 값' }, { name: '' }] }
  assert.deepEqual(parseLearningNoteList({ items: [note, { ...note, sessionId: '../x' }], nextCursor: 'c1' }), {
    items: [{ sessionId: '7', goalText: '미적분 예제 풀기', studyDate: '2026-10-24', accumulatedActiveMs: 1500000, keyConcepts: [{ name: '극한', briefExplanation: '다가가는 값', sessionEvidence: null }] }], nextCursor: 'c1',
  })
  assert.equal(parseLearningNoteList({ items: 'x', nextCursor: null }), null)
  assert.equal(isNoteCursor(''), false)
  const paths = []
  const service = new ReportService({ authorizedRequest: async (request) => { paths.push(request.path); return { success: true, data: { items: [], nextCursor: null } } } })
  await service.listLearningNotes(null)
  await service.listLearningNotes('a b')
  assert.deepEqual(paths, ['/api/v1/learning-summaries', '/api/v1/learning-summaries?cursor=a%20b'])
})

test('일시정지는 순서와 열린 마지막 구간을 검증하고 본인 세션 경로로 조회한다', async () => {
  const pause = { pausedAt: '2026-10-24T01:05:00Z', resumedAt: '2026-10-24T01:07:00Z', pauseReason: 'USER' }
  const last = { pausedAt: '2026-10-24T01:12:00Z', resumedAt: null, pauseReason: 'REQUIRED_PERMISSION' }
  assert.deepEqual(parseSessionPauses([pause, last]), [pause, last])
  assert.deepEqual(parseSessionPauses([]), [])
  assert.equal(parseSessionPauses([last, pause]), null)
  assert.equal(parseSessionPauses([pause, { ...last, pausedAt: '2026-10-24T01:06:00Z' }]), null)
  assert.equal(parseSessionPauses([{ ...pause, resumedAt: '2026-10-24T01:01:00Z' }]), null)
  assert.equal(parseSessionPauses([{ ...pause, resumedAt: 'invalid' }]), null)
  const service = new ReportService({ authorizedRequest: async ({ path, method, parse }) => {
    assert.equal(path, '/api/v1/sessions/7/pauses')
    assert.equal(method, 'GET')
    return { success: true, data: parse([pause, last]) }
  } })
  assert.deepEqual(await service.getSessionPauses('7'), { success: true, data: [pause, last] })
})

test('목표 진행과 회고는 Desktop 기기 인증을 사용하며 원문 메모를 렌더러에 돌려주지 않는다', async () => {
  const { isRetrospectiveInput, parseFocusProgress } = require('../../dist-electron/shared/report-contract.cjs')
  const date = '2026-11-29'
  const progress = { date, today: { totalActiveMs: 600000, dailyTargetMs: 3600000 }, week: { totalActiveMs: 1200000, weeklyTargetMs: null } }
  assert.deepEqual(parseFocusProgress(progress), progress)
  const streak = { currentDays: 0, longestDays: 12 }
  assert.deepEqual(parseFocusProgress({ ...progress, streak }), { ...progress, streak })
  assert.deepEqual(parseFocusProgress({ ...progress, streak: { currentDays: 4, longestDays: 3 } }), progress)
  assert.deepEqual(parseFocusProgress({ ...progress, streak: { currentDays: -1, longestDays: 12 } }), progress)
  assert.equal(parseFocusProgress({ ...progress, week: { totalActiveMs: 0, weeklyTargetMs: 0 } }), null)
  assert.equal(parseCalendar({ ...calendar, days: [{ ...calendar.days[0], dailyTargetAchieved: true }] }).days[0].dailyTargetAchieved, true)

  const input = { sessionId: '7', rating: 'BAD', reasonCodes: ['SELF_TIRED'], note: '  피곤했어요  ' }
  assert.equal(isRetrospectiveInput(input), true)
  assert.equal(isRetrospectiveInput({ ...input, rating: 'GOOD' }), false)
  assert.equal(isRetrospectiveInput({ ...input, note: '가'.repeat(101) }), false)
  assert.equal(isRetrospectiveInput({ ...input, reasonCodes: ['SELF_TIRED', 'SELF_TIRED'] }), false)

  const requests = []
  const service = new ReportService({ authorizedRequest: async (request) => {
    requests.push(request)
    return { success: true, data: request.parse(request.method === 'GET' ? progress : { sessionId: '7', note: input.note }) }
  } })
  assert.deepEqual(await service.getProgress(date), { success: true, data: progress })
  assert.deepEqual(await service.saveRetrospective(input), { success: true, data: { saved: true } })
  assert.deepEqual(requests.map(({ path, method, withDeviceId, body }) => ({ path, method, withDeviceId, body })), [
    { path: '/api/v1/reports/progress?date=2026-11-29', method: 'GET', withDeviceId: true, body: undefined },
    { path: '/api/v1/sessions/7/retrospective', method: 'PUT', withDeviceId: true, body: { rating: 'BAD', reasonCodes: ['SELF_TIRED'], note: '피곤했어요' } },
  ])
})

test('딴짓 비율은 유효하게 분류된 UNRELATED 기록만 쓰고 기타와 예전 누락 값을 구분한다', async () => {
  const record = (offTaskCategory) => ({ relation: 'UNRELATED', offTaskCategory })
  const data = [
    record('SNS'),
    record('VIDEO'),
    record('VIDEO'),
    record('OTHER'),
    record(null),
    record(undefined),
    record('UNKNOWN_CATEGORY'),
    { relation: 'RELATED', offTaskCategory: 'GAME' },
    { relation: 'UNCERTAIN', offTaskCategory: 'NEWS' },
    null,
  ]
  const service = new ReportService({ authorizedRequest: async ({ path, method, parse }) => {
    assert.equal(path, '/api/v1/sessions/7/analysis-runs')
    assert.equal(method, 'GET')
    assert.deepEqual(parse([record(null), record(undefined)]), { categories: [], consecutive: [] })
    assert.deepEqual(parse([]), { categories: [], consecutive: [] })
    assert.equal(parse({ items: data }), null)
    return { success: true, data: parse(data) }
  } })
  assert.deepEqual(await service.getOffTaskBreakdown('7'), {
    success: true,
    data: {
      categories: [
        { category: 'VIDEO', share: 0.5 },
        { category: 'SNS', share: 0.25 },
        { category: 'OTHER', share: 0.25 },
      ],
      consecutive: [],
    },
  })
})

test('첫 이탈은 서로 다른 시각에 연속해 확정된 기록만 후보에 넣는다', () => {
  const { parseOffTaskBreakdown } = require('../../dist-electron/shared/report-contract.cjs')
  const run = (minute, relation = 'UNRELATED', analysisStatus = 'COMPLETED') => ({ relation, analysisStatus, observedAt: `2026-11-29T01:${minute}:00Z` })
  const report = parseOffTaskBreakdown([
    run('01'), run('01'), run('02', 'UNCERTAIN', 'NEEDS_CONFIRMATION'),
    run('03'), run('04', 'UNRELATED', 'ERROR'),
    run('05'), run('06'), run('07', 'PRIVACY_BLOCKED', 'SKIPPED'), run('08'),
  ])
  assert.deepEqual(report.consecutive, [{ firstAt: run('05').observedAt, secondAt: run('06').observedAt }])
})

test('할 일별 시간은 회차의 사본·확정 활동 시간을 검증하고 기존 요약을 계속 읽는다', () => {
  const { parseSessionSummary } = require('../../dist-electron/shared/report-contract.cjs')
  const summary = { sessionId: '7', goalSnapshot: '기존 목표', targetDurationMs: 600_000, accumulatedActiveMs: 540_000, relatedDurationMs: 360_000 }
  const goalFocusTimes = [
    { goalId: '13', goalTextSnapshot: 'API 응답 조건 확인', matchedActiveMs: 180_000 },
    { goalId: '14', goalTextSnapshot: '교체 후 응답 테스트', matchedActiveMs: 120_000 },
  ]
  assert.deepEqual(parseSessionSummary({ ...summary, goalFocusTimes }).goalFocusTimes, goalFocusTimes)
  assert.equal(parseSessionSummary(summary).goalFocusTimes, undefined)
  assert.equal(parseSessionSummary({ ...summary, relatedDurationMs: null, goalFocusTimes }).goalFocusTimes, undefined)
  assert.equal(parseSessionSummary({ ...summary, relatedDurationMs: 600_000, goalFocusTimes }).goalFocusTimes, undefined)
  for (const invalid of [[goalFocusTimes[0], goalFocusTimes[0]], [{ ...goalFocusTimes[0], matchedActiveMs: -1 }],
    [...goalFocusTimes, { goalId: '15', goalTextSnapshot: '추가 할 일', matchedActiveMs: 61_000 }],
    [{ ...goalFocusTimes[0], goalTextSnapshot: ' ' }]]) {
    const result = parseSessionSummary({ ...summary, goalFocusTimes: invalid })
    assert.equal(result.goalFocusTimes, undefined)
    assert.equal(result.goalText, '기존 목표')
  }
  const zero = [{ ...goalFocusTimes[0], matchedActiveMs: 0 }]
  assert.deepEqual(parseSessionSummary({ ...summary, relatedDurationMs: 0, goalFocusTimes: zero }).goalFocusTimes, zero)
})

test('이탈 경로는 출처가 확인된 모든 확정 딴짓 기록으로만 계산한다', () => {
  const { parseOffTaskBreakdown } = require('../../dist-electron/shared/report-contract.cjs')
  const run = (contentSource, relation = 'UNRELATED', analysisStatus = 'COMPLETED') => ({ contentSource, relation, analysisStatus })
  const records = [
    run('TAB_META'), run('CHROME_DOM'), run('APP_META'),
    run('DESKTOP_APP_OCR', 'RELATED'), run('APP_META', 'UNRELATED', 'ERROR'),
  ]
  assert.deepEqual(parseOffTaskBreakdown(records).routes, { browser: 2 / 3, otherApp: 1 / 3 })
  assert.deepEqual(parseOffTaskBreakdown([run('DESKTOP_APP_OCR')]).routes, { browser: 0, otherApp: 1 })
  assert.equal(parseOffTaskBreakdown([...records, run(undefined)]).routes, undefined)
  assert.equal(parseOffTaskBreakdown([...records, run('UNKNOWN_SOURCE')]).routes, undefined)
  assert.equal(parseOffTaskBreakdown([run('APP_META', 'UNCERTAIN')]).routes, undefined)
})

test('확정 흐름만 읽고, 순서가 다르거나 겹치면 기존 리포트로 돌아간다', () => {
  const { parseSessionSummary } = require('../../dist-electron/shared/report-contract.cjs')
  const t = (min) => new Date(Date.UTC(2026, 10, 29, 1, min)).toISOString()
  const summary = { sessionId: '7', goalSnapshot: '기존 목표', targetDurationMs: 600_000, accumulatedActiveMs: 540_000, relatedDurationMs: 360_000 }
  const activityTimeline = [
    { startedAt: t(0), endedAt: t(2), relation: 'RELATED' },
    { startedAt: t(2), endedAt: t(4), relation: 'UNCERTAIN' },
  ]
  assert.deepEqual(parseSessionSummary({ ...summary, activityTimeline }).activityTimeline, activityTimeline)
  for (const invalid of [[...activityTimeline].reverse(), [activityTimeline[0], activityTimeline[0]],
    [{ ...activityTimeline[0], startedAt: '2026-11-29' }], [{ ...activityTimeline[0], relation: 'UNKNOWN' }]]) {
    const result = parseSessionSummary({ ...summary, activityTimeline: invalid })
    assert.equal(result.activityTimeline, undefined)
    assert.equal(result.relatedDurationMs, 360_000)
  }
})

test('타임라인은 멈춤을 시간축에서 빼고 멈춤·미분석 구간을 최장 집중에 이어 붙이지 않는다', () => {
  const { projectTimeline } = require('../../dist-electron/shared/report-timeline.js')
  const min = 60_000
  const time = (minute) => new Date(Date.UTC(2026, 10, 29, 1, minute)).toISOString()
  const interval = (start, end, relation) => ({ startedAt: time(start), endedAt: time(end), relation })
  const summary = {
    startedAt: time(0), endedAt: time(14), accumulatedActiveMs: 11 * min,
    activityTimeline: [
      interval(0, 2, 'RELATED'), interval(2, 6, 'RELATED'), interval(6, 9, 'UNCERTAIN'),
      interval(10, 12, 'UNRELATED'), interval(12, 14, 'RELATED'),
    ],
  }
  const pauses = [
    { pausedAt: time(3), resumedAt: time(5), pauseReason: 'USER' },
    { pausedAt: time(13), resumedAt: null, pauseReason: 'USER' },
  ]
  const result = projectTimeline(summary, pauses)
  assert.deepEqual(result.segments.map(({ relation, durationMs }) => [relation, durationMs / min]), [
    ['RELATED', 3], ['RELATED', 1], ['UNCERTAIN', 3], ['UNAVAILABLE', 1], ['UNRELATED', 2], ['RELATED', 1],
  ])
  assert.equal(result.longestMs, 3 * min)
  assert.deepEqual(result.totals, { RELATED: 5 * min, UNRELATED: 2 * min, UNCERTAIN: 3 * min, EXCLUDED: 0, UNAVAILABLE: min })
  assert.equal(projectTimeline({ ...summary, activityTimeline: [interval(3, 5, 'RELATED')] }, pauses), null)
  const clipped = projectTimeline({ ...summary, accumulatedActiveMs: 4 * min }, [])
  assert.equal(clipped.longestMs, 4 * min)
  assert.equal(clipped.segments.length, 1)
})

test('연장 대기 시간을 배치할 수 없으면 서버 합계로 활동 흐름을 표시한다', () => {
  const { flowOf, formatFlowDuration, projectTimeline } = require('../../dist-electron/shared/report-timeline.js')
  const time = (second) => new Date(Date.UTC(2026, 10, 30, 0, 0, second)).toISOString()
  const interval = (start, end, relation) => ({ startedAt: time(start), endedAt: time(end), relation })
  const summary = {
    startedAt: time(0), endedAt: time(984), accumulatedActiveMs: 646_000, extensionCount: 1,
    relatedDurationMs: 115_000, unrelatedDurationMs: 328_000, uncertainDurationMs: 3_000, excludedDurationMs: 60_000,
    activityTimeline: [interval(0, 115, 'RELATED'), interval(407, 410, 'UNCERTAIN'), interval(410, 470, 'EXCLUDED'), interval(656, 984, 'UNRELATED')],
  }
  const pauses = [{ pausedAt: time(115), resumedAt: time(407), pauseReason: 'USER' }]
  const timeline = projectTimeline(summary, pauses)
  assert.equal(timeline, null)
  assert.deepEqual(flowOf(summary, timeline), {
    related: 115_000, unrelated: 328_000, uncertain: 3_000, excluded: 60_000, unavailable: 140_000, rate: 26,
  })
  assert.deepEqual([0, 3_000, 115_000, 200_000, 328_000, 3_660_000].map(formatFlowDuration),
    ['0분', '1분 미만', '1분', '3분', '5분', '1시간 1분'])

  const ordinary = {
    ...summary, endedAt: time(120), accumulatedActiveMs: 120_000, extensionCount: 0,
    relatedDurationMs: 115_000, unrelatedDurationMs: 0, uncertainDurationMs: 0, excludedDurationMs: 0,
    activityTimeline: [interval(0, 115, 'RELATED')],
  }
  assert.equal(projectTimeline(ordinary, []).longestMs, 115_000)
  assert.equal(projectTimeline({ ...ordinary, relatedDurationMs: 110_000 }, []), null)
  assert.equal(projectTimeline({ ...ordinary, excludedDurationMs: 5_000 }, []), null)
})

test('전송 확인 이력에서 알림 반응과 화면 복귀를 따로 집계한다', () => {
  const { parseSessionSummary } = require('../../dist-electron/shared/report-contract.cjs')
  const time = (second) => new Date(Date.UTC(2026, 10, 29, 1, 0, second)).toISOString()
  const summary = { sessionId: '7', goalSnapshot: '기존 목표', startedAt: time(0), endedAt: time(400), targetDurationMs: 600_000, accumulatedActiveMs: 400_000, interventionCount: 9 }
  const entry = (interventionId, second, more = {}) => ({ interventionId, type: 'OFF_TASK', status: 'ACKNOWLEDGED', deliveredAt: time(second), ...more })
  const sent = [
    entry('5', 250, { status: 'DISMISSED', returnedAt: time(350), returnedPromptly: false }),
    entry('4', 200, { type: 'BREAK_SUGGESTION', returnedAt: time(220), returnedPromptly: true }),
    entry('3', 150, { status: 'NOT_OFF_TASK', returnedAt: time(160), returnedPromptly: true }),
    entry('2', 120, { returnedAt: null }),
    entry('1', 60, { returnedAt: time(80), returnedPromptly: true, pageTitle: 'discarded' }),
  ]
  const stats = parseSessionSummary({ ...summary, interventionHistory: sent }).interventionStats
  assert.deepEqual(stats.history.map(({ interventionId }) => interventionId), ['1', '2', '3', '4', '5'])
  assert.equal(stats.history[0].pageTitle, undefined)
  assert.deepEqual({ ...stats, history: undefined }, {
    offTaskCount: 4, breakCount: 1, acknowledgedCount: 3, notOffTaskCount: 1,
    promptlyReturnedCount: 1, returnCount: 2, averageReturnMs: 60_000, history: undefined,
  })
  assert.equal(parseSessionSummary(summary).interventionStats, undefined)
  assert.equal(parseSessionSummary({ ...summary, interventionHistory: [...sent, sent[0]] }).interventionStats, undefined)
  assert.equal(parseSessionSummary({ ...summary, interventionHistory: [] }).interventionStats.offTaskCount, 0)
  assert.equal(parseSessionSummary({ ...summary, interventionHistory: [entry('x', 500)] }).interventionStats, undefined)
  const missing = parseSessionSummary({ ...summary, interventionHistory: [entry('x', 200, { returnedAt: time(150) })] }).interventionStats
  assert.equal(missing.promptlyReturnedCount, null)
  assert.equal(missing.averageReturnMs, null)
  const partial = parseSessionSummary({ ...summary, interventionHistory: [entry('x', 100, { returnedAt: time(120) })] }).interventionStats
  assert.equal(partial.promptlyReturnedCount, null)
  assert.equal(partial.averageReturnMs, 20_000)
  // 전달과 같은 밀리초에 돌아온 기록도 복귀로 센다.
  const instant = parseSessionSummary({ ...summary, interventionHistory: [entry('x', 100, { returnedAt: time(100), returnedPromptly: true })] }).interventionStats
  assert.equal(instant.returnCount, 1)
  assert.equal(instant.promptlyReturnedCount, 1)
  assert.equal(instant.averageReturnMs, 0)
})

test('제외 사이트 구간을 읽고 분석 안 됨에서 제외 시간을 뺀다. 구버전 서버는 기존 계산을 유지한다', () => {
  const { parseSessionSummary } = require('../../dist-electron/shared/report-contract.cjs')
  const { projectTimeline, flowOf } = require('../../dist-electron/shared/report-timeline.js')
  const min = 60_000
  const t = (m) => new Date(Date.UTC(2026, 10, 29, 1, m)).toISOString()
  const base = { sessionId: '7', goalSnapshot: '목표', targetDurationMs: 10 * min, accumulatedActiveMs: 10 * min,
    startedAt: t(0), endedAt: t(10), relatedDurationMs: 4 * min, unrelatedDurationMs: 2 * min, uncertainDurationMs: min }
  const activityTimeline = [
    { startedAt: t(0), endedAt: t(4), relation: 'RELATED' },
    { startedAt: t(4), endedAt: t(6), relation: 'UNRELATED' },
    { startedAt: t(6), endedAt: t(7), relation: 'UNCERTAIN' },
    { startedAt: t(7), endedAt: t(9), relation: 'EXCLUDED' },
  ]
  const summary = parseSessionSummary({ ...base, excludedDurationMs: 2 * min, activityTimeline })
  assert.deepEqual(summary.activityTimeline, activityTimeline)
  const timeline = projectTimeline(summary, [])
  assert.deepEqual(timeline.segments.map(({ relation, durationMs }) => [relation, durationMs / min]),
    [['RELATED', 4], ['UNRELATED', 2], ['UNCERTAIN', 1], ['EXCLUDED', 2], ['UNAVAILABLE', 1]])
  assert.deepEqual(flowOf(summary, timeline), { related: 4 * min, unrelated: 2 * min, uncertain: min, excluded: 2 * min, unavailable: min, rate: 67 })
  // 타임라인 없이 요약 값만 있어도 같은 계산을 한다.
  assert.equal(flowOf(parseSessionSummary({ ...base, excludedDurationMs: 2 * min })).unavailable, min)
  const intervalOnly = parseSessionSummary({ ...base, activityTimeline })
  assert.deepEqual(flowOf(intervalOnly, projectTimeline(intervalOnly, [])), flowOf(summary, timeline))
  // 구버전 서버: 필드가 없으면 제외를 따로 세지 않고 분석 안 됨에 포함한다.
  const legacy = flowOf(parseSessionSummary(base))
  assert.equal(legacy.excluded, null)
  assert.equal(legacy.unavailable, 3 * min)
})

const comparisonInput = { sessionId: '9007199254740997', startedAt: '2026-11-29T01:00:00Z' }
const previousSummary = (sessionId, values) => ({
  sessionId, status: 'ENDED', goalSnapshot: '이전 회차', startedAt: '2026-11-29T00:00:00Z',
  endedAt: '2026-11-29T00:10:00Z', targetDurationMs: 600_000, accumulatedActiveMs: 600_000,
  uncertainDurationMs: 180_000, ...values,
})

test('이전 완료 회차만 ID 순으로 조회하고 부족한 표본과 겹치는 회차를 건너뛴다', async () => {
  const paths = []
  const ids = ['9007199254740996', '9007199254740995', '9007199254740994', '9007199254740993', '9007199254740992']
  const values = [
    { endedAt: '2026-11-29T01:10:00Z', relatedDurationMs: 60_000, unrelatedDurationMs: 0 },
    { relatedDurationMs: 30_000, unrelatedDurationMs: 29_999 },
    { relatedDurationMs: 0, unrelatedDurationMs: 60_000 },
  ]
  const service = new ReportService({ authorizedRequest: async ({ path, parse, withDeviceId }) => {
    paths.push(path)
    if (path.includes('?')) {
      assert.equal(withDeviceId, true)
      return { success: true, data: parse({ items: ids.map((sessionId, i) => ({ sessionId, status: i === 0 ? 'ABANDONED' : 'ENDED' })) }) }
    }
    const id = path.split('/')[4]
    return { success: true, data: parse(previousSummary(id, values[ids.indexOf(id) - 1])) }
  } })
  assert.deepEqual(await service.getPreviousFocusRate(comparisonInput), { success: true, data: 0 })
  assert.deepEqual(paths, [
    '/api/v1/sessions?from=2025-11-29&to=2026-11-30&cursor=9007199254740997&limit=10',
    ...ids.slice(1, 4).map((id) => `/api/v1/sessions/${id}/summary`),
  ])
})

test('이전 회차의 타임라인과 일시정지에 현재와 같은 비율 규칙을 적용한다', async () => {
  const id = '42'
  const time = (m) => `2026-11-29T00:0${m}:00Z`
  const service = new ReportService({ authorizedRequest: async ({ path, parse }) => {
    const data = path.includes('?') ? { items: [{ sessionId: id, status: 'ENDED' }] } : path.endsWith('/pauses')
      ? [{ pausedAt: time(0), resumedAt: time(1), pauseReason: 'USER' }]
      : previousSummary(id, { activityTimeline: [
        { startedAt: time(0), endedAt: time(3), relation: 'RELATED' },
        { startedAt: time(3), endedAt: time(4), relation: 'UNRELATED' },
        { startedAt: time(4), endedAt: time(7), relation: 'UNCERTAIN' },
      ] })
    return { success: true, data: parse(data) }
  } })
  assert.deepEqual(await service.getPreviousFocusRate(comparisonInput), { success: true, data: 67 })
})

test('기록 없음과 예전 응답은 비교하지 않고, 잘못된 커서나 조회 실패는 전달한다', async () => {
  const { parseEarlierEndedSessions } = require('../../dist-electron/shared/report-contract.cjs')
  assert.equal(parseEarlierEndedSessions({ items: [{ ...comparisonInput, status: 'ENDED' }] }, comparisonInput.sessionId), null)
  assert.deepEqual(await new ReportService({ authorizedRequest: async ({ parse }) => ({ success: true, data: parse({ items: [] }) }) }).getPreviousFocusRate(comparisonInput), { success: true, data: null })
  const legacy = new ReportService({ authorizedRequest: async ({ path, parse }) => ({
    success: true,
    data: parse(path.includes('?') ? { items: [{ sessionId: '42', status: 'ENDED' }] } : previousSummary('42', {})),
  }) })
  assert.deepEqual(await legacy.getPreviousFocusRate(comparisonInput), { success: true, data: null })
  const failure = { success: false, error: { code: 'SERVICE_UNAVAILABLE', retryable: true } }
  const service = new ReportService({ authorizedRequest: async () => failure })
  assert.deepEqual(await service.getPreviousFocusRate(comparisonInput), failure)
  assert.equal((await service.getPreviousFocusRate({ ...comparisonInput, sessionId: '../42' })).error.code, 'VALIDATION_ERROR')
})

test('일간 분류 시간은 종료 합계 안에서만 채택하고 나머지는 분석 안 됨으로 남긴다', () => {
  const raw = { ...daily, relatedDurationMs: 700000, unrelatedDurationMs: 120000, uncertainDurationMs: 30000 }
  assert.deepEqual(parseDaily(raw).flow, {
    relatedMs: 700000, unrelatedMs: 120000, uncertainMs: 30000, unavailableMs: 650000,
  })
  for (const sample of [
    { ...raw, totalActiveMs: 0 }, { ...raw, relatedDurationMs: 1500000 },
    { ...raw, uncertainDurationMs: -1 }, { ...raw, uncertainDurationMs: undefined },
  ]) {
    assert.equal(parseDaily(sample).flow, undefined)
    assert.equal(parseDaily(sample).sessions.length, 1)
  }
  assert.equal(parseDaily({ ...raw, relatedDurationMs: 0, unrelatedDurationMs: 0, uncertainDurationMs: 0 }).flow.unavailableMs, 1500000)
})

test('여러 할 일의 개수는 선택 필드로 읽고 예전 노트 카드를 보존한다', () => {
  const { parseLearningNoteList } = require('../../dist-electron/shared/report-contract.cjs')
  const note = { sessionId: '7', goalSnapshot: '힙 정리하기', studyDate: '2026-10-24', accumulatedActiveMs: 60000 }
  const counts = [undefined, 1, 3, 0, 4, '2']
  const items = counts.map((goalCount) => ({ ...note, goalCount }))
  const parsed = parseLearningNoteList({ items, nextCursor: null })
  assert.deepEqual(parsed.items.map((item) => item.goalCount), [undefined, 1, 3, undefined, undefined, undefined])
  assert(parsed.items.every((item) => item.goalText === note.goalSnapshot))
})

test('멈춤 기록은 일시정지 목록에서 직접 멈춤 횟수·시간과 자동 멈춤 사유를 센다', () => {
  const { pauseRecord } = require('../../dist-electron/shared/report-timeline.js')
  const pauses = [
    { pausedAt: '2026-11-30T02:21:01Z', resumedAt: '2026-11-30T02:22:14Z', pauseReason: 'USER' },
    { pausedAt: '2026-11-30T02:22:30Z', resumedAt: '2026-11-30T02:22:40Z', pauseReason: 'APP_RESTART' },
    { pausedAt: '2026-11-30T02:23:00Z', resumedAt: null, pauseReason: 'USER' },
  ]
  assert.deepEqual(pauseRecord(pauses, '2026-11-30T02:23:30Z'), { pauseCount: 2, totalPausedMs: 103_000, autoPauseCount: 1, autoReasons: ['APP_RESTART'] })
  assert.deepEqual(pauseRecord([], null), { pauseCount: 0, totalPausedMs: 0, autoPauseCount: 0, autoReasons: [] })
})

test('연장 대기 구간을 빼고 흐름을 시간순으로 배치한다', () => {
  const { projectTimeline, parseWaitingIntervals } = require('../../dist-electron/shared/report-timeline.js')
  const at = (minute) => new Date(Date.UTC(2026, 10, 30, 0, minute)).toISOString()
  const interval = (from, to, relation) => ({ startedAt: at(from), endedAt: at(to), relation })
  // 5분 목표 → 3분 대기 → 연장해 4분 진행. 서버는 대기 구간의 판정을 뺀다.
  const summary = {
    startedAt: at(0), endedAt: at(12), accumulatedActiveMs: 9 * 60_000, extensionCount: 1,
    activityTimeline: [interval(0, 5, 'RELATED'), interval(8, 12, 'UNRELATED')],
    relatedDurationMs: 5 * 60_000, unrelatedDurationMs: 4 * 60_000, uncertainDurationMs: 0, excludedDurationMs: 0,
  }
  assert.equal(projectTimeline(summary, []), null)
  const timeline = projectTimeline({ ...summary, waitingIntervals: [{ startedAt: at(5), endedAt: at(8) }] }, [])
  assert.deepEqual(timeline.segments.map(({ offsetMs, relation, durationMs }) => [offsetMs / 60_000, relation, durationMs / 60_000]),
    [[0, 'RELATED', 5], [5, 'UNRELATED', 4]])
  assert.equal(parseWaitingIntervals(undefined), undefined)
  assert.equal(parseWaitingIntervals([{ startedAt: at(2), endedAt: at(1) }]), undefined)
  assert.deepEqual(parseWaitingIntervals([]), [])
})

test('화면 표시 흐름은 제외 사이트와 분석 안 됨을 분석 제외 하나로 합치고 없으면 범례에서 뺀다', () => {
  const { parseSessionSummary } = require('../../dist-electron/shared/report-contract.cjs')
  const { buildDisplayFlow, flowOf, mergeDisplaySegments, projectTimeline, toDisplayRelation, wholeMinutes } = require('../../dist-electron/shared/report-timeline.js')
  const t = (sec) => new Date(Date.UTC(2026, 11, 17, 5, 0, sec)).toISOString()

  assert.deepEqual(
    ['RELATED', 'UNRELATED', 'UNCERTAIN', 'EXCLUDED', 'UNAVAILABLE'].map(toDisplayRelation),
    ['RELATED', 'UNRELATED', 'UNCERTAIN', 'UNANALYSED', 'UNANALYSED'],
  )

  // (a) 연속 EXCLUDED(30s) + UNAVAILABLE(40s) -> 하나의 분석 제외(70s -> 1분), 역순도 동일
  const mergedSummary = parseSessionSummary({
    sessionId: '644', goalSnapshot: '목표', targetDurationMs: 300_000, accumulatedActiveMs: 250_000,
    startedAt: t(0), endedAt: t(250),
    relatedDurationMs: 120_000, unrelatedDurationMs: 60_000, uncertainDurationMs: 0, excludedDurationMs: 30_000,
    activityTimeline: [
      { startedAt: t(0), endedAt: t(120), relation: 'RELATED' },
      { startedAt: t(120), endedAt: t(180), relation: 'UNRELATED' },
      { startedAt: t(180), endedAt: t(210), relation: 'EXCLUDED' },
    ],
  })
  const timeline = projectTimeline(mergedSummary, [])
  const flow = flowOf(mergedSummary, timeline)
  const display = buildDisplayFlow(flow, timeline)
  assert.equal(display.analysed, true)
  assert.deepEqual(display.segments, [
    { relation: 'RELATED', ms: 120_000, from: 0, to: 120_000 },
    { relation: 'UNRELATED', ms: 60_000, from: 120_000, to: 180_000 },
    { relation: 'UNANALYSED', ms: 70_000, from: 180_000, to: 250_000 },
  ])
  assert.deepEqual(display.legend, [
    ['RELATED', 120_000],
    ['UNRELATED', 60_000],
    ['UNCERTAIN', 0],
    ['UNANALYSED', 70_000],
  ])
  assert.equal(wholeMinutes(display.legend[3][1]), 1)
  assert.deepEqual(mergeDisplaySegments([
    { offsetMs: 0, relation: 'UNAVAILABLE', durationMs: 40_000 },
    { offsetMs: 40_000, relation: 'EXCLUDED', durationMs: 30_000 },
  ]), [{ relation: 'UNANALYSED', ms: 70_000, from: 0, to: 70_000 }])
  // 타임라인 없는 폴백 막대도 합산된 분석 제외 1칸으로 그린다.
  const fallback = buildDisplayFlow(flow, null)
  assert.deepEqual(fallback.segments, [
    { relation: 'RELATED', ms: 120_000, from: 0, to: 0 },
    { relation: 'UNRELATED', ms: 60_000, from: 0, to: 0 },
    { relation: 'UNANALYSED', ms: 70_000, from: 0, to: 0 },
  ])

  // (b) EXCLUDED만 > 0 (UNAVAILABLE === 0)
  const excludedOnlySummary = parseSessionSummary({
    sessionId: '644-b', goalSnapshot: '목표', targetDurationMs: 200_000, accumulatedActiveMs: 200_000,
    startedAt: t(0), endedAt: t(200),
    relatedDurationMs: 140_000, unrelatedDurationMs: 0, uncertainDurationMs: 0, excludedDurationMs: 60_000,
    activityTimeline: [
      { startedAt: t(0), endedAt: t(140), relation: 'RELATED' },
      { startedAt: t(140), endedAt: t(200), relation: 'EXCLUDED' },
    ],
  })
  const excludedOnlyTimeline = projectTimeline(excludedOnlySummary, [])
  const excludedOnly = buildDisplayFlow(flowOf(excludedOnlySummary, excludedOnlyTimeline), excludedOnlyTimeline)
  assert.deepEqual(excludedOnly.legend[3], ['UNANALYSED', 60_000])
  assert.deepEqual(excludedOnly.segments.map((s) => s.relation), ['RELATED', 'UNANALYSED'])

  // (c) UNAVAILABLE만 > 0 (EXCLUDED === 0 및 null)
  const unavailableOnlySummary = parseSessionSummary({
    sessionId: '644-c', goalSnapshot: '목표', targetDurationMs: 200_000, accumulatedActiveMs: 200_000,
    startedAt: t(0), endedAt: t(200),
    relatedDurationMs: 140_000, unrelatedDurationMs: 0, uncertainDurationMs: 0, excludedDurationMs: 0,
    activityTimeline: [{ startedAt: t(0), endedAt: t(140), relation: 'RELATED' }],
  })
  const unavailableOnlyTimeline = projectTimeline(unavailableOnlySummary, [])
  const unavailableOnly = buildDisplayFlow(flowOf(unavailableOnlySummary, unavailableOnlyTimeline), unavailableOnlyTimeline)
  assert.deepEqual(unavailableOnly.legend[3], ['UNANALYSED', 60_000])
  assert.deepEqual(unavailableOnly.segments.map((s) => s.relation), ['RELATED', 'UNANALYSED'])
  const legacyUnavailable = buildDisplayFlow(flowOf(parseSessionSummary({
    sessionId: '644-c2', goalSnapshot: '목표', targetDurationMs: 200_000, accumulatedActiveMs: 200_000,
    relatedDurationMs: 140_000, unrelatedDurationMs: 0, uncertainDurationMs: 0,
  }), null), null)
  assert.deepEqual(legacyUnavailable.legend[3], ['UNANALYSED', 60_000])

  // (d) EXCLUDED === 0 && UNAVAILABLE === 0 -> 범례에서 제외(3항목)
  const noneSummary = parseSessionSummary({
    sessionId: '644-d', goalSnapshot: '목표', targetDurationMs: 180_000, accumulatedActiveMs: 180_000,
    startedAt: t(0), endedAt: t(180),
    relatedDurationMs: 120_000, unrelatedDurationMs: 60_000, uncertainDurationMs: 0, excludedDurationMs: 0,
    activityTimeline: [
      { startedAt: t(0), endedAt: t(120), relation: 'RELATED' },
      { startedAt: t(120), endedAt: t(180), relation: 'UNRELATED' },
    ],
  })
  const noneTimeline = projectTimeline(noneSummary, [])
  const noneDisplay = buildDisplayFlow(flowOf(noneSummary, noneTimeline), noneTimeline)
  assert.deepEqual(noneDisplay.legend.map(([relation]) => relation), ['RELATED', 'UNRELATED', 'UNCERTAIN'])
  assert.deepEqual(noneDisplay.segments.map((s) => s.relation), ['RELATED', 'UNRELATED'])

  // 분석 구간이 전혀 없으면(모두 UNAVAILABLE) analysed=false 유지
  const unanalysed = buildDisplayFlow(flowOf(parseSessionSummary({
    sessionId: '644-e', goalSnapshot: '목표', targetDurationMs: 180_000, accumulatedActiveMs: 180_000,
    relatedDurationMs: 0, unrelatedDurationMs: 0, uncertainDurationMs: 0, excludedDurationMs: 0,
  }), null), null)
  assert.deepEqual(unanalysed, { analysed: false, totals: [], legend: [], segments: [] })
})

test('분 배분: 1분 미만은 0분으로 두고 1분 이상 구간만 합계에 맞춰 나머지 초가 큰 순서로 1분씩 더한다', () => {
  const { apportionFlowMinutes, formatFlowMinutes } = require('../../dist-electron/shared/report-timeline.js')
  const split = (...ms) => [...apportionFlowMinutes(ms.map((v, i) => [`k${i}`, v])).values()]
  assert.deepEqual(split(160_000, 140_000), [3, 2])
  assert.deepEqual(split(105_000, 100_000, 95_000), [2, 2, 1])
  assert.deepEqual(split(460_000, 10_000), [7, 0])
  assert.deepEqual(split(250_000, 50_000), [4, 0])
  assert.deepEqual(split(165_000, 105_000, 30_000), [3, 1, 0])
  assert.deepEqual(split(90_000, 90_000), [2, 1], '동률은 입력 순서로 먼저 올린다')
  assert.deepEqual(split(90_000, 90_000, 90_000, 90_000), [2, 2, 1, 1])
  assert.deepEqual(split(59_999, 0, 30_000), [0, 0, 0])
  assert.deepEqual(split(), [])

  assert.equal(formatFlowMinutes(0, 0), '0분')
  assert.equal(formatFlowMinutes(30_000, 0), '1분 미만')
  assert.equal(formatFlowMinutes(300_000, 5), '5분')
  assert.equal(formatFlowMinutes(3_600_000, 60), '1시간')
  assert.equal(formatFlowMinutes(3_900_000, 65), '1시간 5분')
})
