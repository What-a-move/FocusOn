import assert from 'node:assert/strict'
import test from 'node:test'
import type { MatchStatus } from '@focuson/shared-types'
import { DWELL_MS, SHORT_FORM_SAMPLE_MS, TabAnalyzer, type Deps, type FeedSamplingState, type RunBody, type Target, type Tracking } from '../extension/background/tab-analyzer.ts'
import type { PageInspection } from '../extension/content/inspect-page.ts'

const docs: Target = { tabId: 7, url: 'https://tanstack.com/query/latest?utm=1', title: 'Important Defaults - TanStack Query' }

function setup(options: { relation?: string; relations?: string[]; matchStatus?: MatchStatus | null; page?: PageInspection | null; excluded?: string[] | null; access?: boolean; session?: string | null; failures?: string[]; beforeGuard?: () => void; beforePost?: () => void; afterSend?: () => Promise<void> } = {}) {
  let clock = 1_000_000
  let ids = 0
  let target: Target | null = docs
  let tracking: Tracking | null = null
  let sequences: Awaited<ReturnType<Deps['loadSequences']>> = null
  let session = options.session === undefined ? 'RUNNING' : options.session
  let excluded = options.excluded
  const sent: RunBody[] = []
  const inspected: number[] = []
  const timers: Array<() => void> = []
  const delays: number[] = []
  let feedState: FeedSamplingState | null = null
  const relations = options.relations ?? [options.relation ?? 'RELATED']
  const deps: Deps = {
    now: () => clock,
    uuid: () => `id-${++ids}`,
    currentTarget: async () => target,
    activeSession: async () => session === 'FAILED' ? undefined : session === null ? null : { sessionId: '901', status: session },
    excludedDomains: async () => {
      options.beforeGuard?.()
      return excluded === undefined ? [] : excluded
    },
    hasSiteAccess: async () => options.access ?? true,
    inspect: async (_tabId, max) => { inspected.push(max); return options.page === undefined ? { sensitive: false, text: 'staleTime 기본값은 0이다' } : options.page },
    post: async (_sessionId, body, stillShowing) => {
      options.beforePost?.()
      if (!(await stillShowing())) return { ok: false, code: 'LOCAL_STALE_OBSERVATION' }
      const failure = options.failures?.shift()
      if (failure) return { ok: false, code: failure }
      sent.push(body)
      await options.afterSend?.()
      return { ok: true, relation: relations.shift() ?? 'RELATED', matchStatus: options.matchStatus === undefined ? 'MATCHED' : options.matchStatus }
    },
    loadTracking: async () => tracking,
    saveTracking: async (value) => { tracking = value },
    loadSequences: async () => sequences,
    saveSequences: async (value) => { sequences = value },
    schedule: (ms, run) => { delays.push(ms); timers.push(run) },
    loadFeedState: async () => feedState,
    saveFeedState: async (value) => { feedState = value },
  }
  const analyzer = new TabAnalyzer(deps)
  return {
    analyzer, sent, inspected, delays,
    feed: () => feedState,
    advance: (ms: number) => { clock += ms },
    show: (next: Target | null) => { target = next },
    setSession: (value: string | null) => { session = value },
    setExcluded: (value: string[]) => { excluded = value },
    fire: async () => { const run = timers.shift(); run?.(); await new Promise((resolve) => setTimeout(resolve, 0)) },
    tracking: () => tracking,
  }
}

test('YouTube 영상 이동 후 DOM이 준비될 때까지 이전 제목으로 분석하지 않는다', async () => {
  const options: { page: PageInspection; relation: string } = { page: { sensitive: false, text: '', pending: true }, relation: 'UNCERTAIN' }
  const t = setup(options)
  t.show({ tabId: 7, url: 'https://www.youtube.com/watch?v=next', title: '이전 탭 제목' })
  await t.analyzer.onChange()
  t.advance(DWELL_MS)
  await t.fire()
  assert.equal(t.sent.length, 0)
  options.page = { sensitive: false, title: '새 영상', text: '새 영상 설명' }
  t.advance(DWELL_MS)
  await t.fire()
  assert.deepEqual(t.sent.map((run) => [run.contentSource, run.guardStatus === null && run.metadata?.pageTitle]), [
    ['TAB_META', '새 영상'], ['CHROME_DOM', '새 영상'],
  ])
})

test('같은 탭을 15초 보면 탭 제목·도메인만 보내고, 할 일까지 매칭되면 본문을 읽지 않는다', async () => {
  const t = setup({ relation: 'RELATED' })
  await t.analyzer.onChange()
  t.advance(DWELL_MS)
  await t.fire()
  assert.equal(t.sent.length, 1)
  assert.deepEqual({ ...t.sent[0], clientRunId: 'x' }, {
    clientRunId: 'x', contentSource: 'TAB_META', observedAt: new Date(1_000_000).toISOString(), sequence: 1, guardStatus: null,
    metadata: { appName: 'Google Chrome', pageTitle: docs.title, urlHost: 'tanstack.com' },
  })
  assert.deepEqual(t.inspected, [0], '민감 입력칸 확인만 하고 본문은 읽지 않음')
})

test('세션 조회 실패 후 같은 탭에서 재시도하고 진행 중이면 관측한다', async () => {
  const t = setup({ session: 'FAILED' })
  await t.analyzer.onChange()
  t.advance(DWELL_MS)
  await t.fire()
  assert.equal(t.sent.length, 0)
  t.setSession('RUNNING')
  t.advance(30_000)
  await t.fire()
  assert.equal(t.sent.length, 1)
})

test('집중 전에 열어 둔 탭도 집중을 시작하면 30초 안에 분석한다', async () => {
  for (const session of [null, 'PAUSED']) {
    const t = setup({ session })
    await t.analyzer.onChange()
    t.advance(DWELL_MS)
    await t.fire()
    assert.equal(t.sent.length, 0, `${session}: 집중 전에는 보내지 않음`)
    assert.equal(t.tracking()?.done, false, `${session}: 끝냄으로 표시하지 않음`)
    t.setSession('RUNNING')
    t.advance(30_000)
    await t.fire()
    assert.ok(t.sent.length >= 1, `${session}: 집중 시작 뒤 분석`)
  }
})

test('제외 사이트에서 빼면 같은 탭도 1분 뒤 다시 분석한다', async () => {
  const t = setup({ excluded: ['tanstack.com'] })
  await t.analyzer.onChange()
  t.advance(DWELL_MS)
  await t.fire()
  assert.deepEqual(t.sent.map((body) => body.guardStatus), ['EXCLUDED'])
  assert.equal(t.tracking()?.done, false, '제외 판단은 끝냄으로 표시하지 않음')
  t.setExcluded([])
  t.advance(60_000)
  await t.fire()
  assert.deepEqual(t.sent.map((body) => body.guardStatus), ['EXCLUDED', null])
  assert.equal(t.sent[0].observedAt, new Date(1_000_000).toISOString(), '처음 판단은 화면을 보기 시작한 시각')
  assert.equal(t.sent[1].observedAt, new Date(1_000_000 + DWELL_MS + 60_000).toISOString(), '제외에서 뺀 뒤에는 다시 확인한 시각부터 센다')
})

test('요청 제한 후 1분이 지나면 같은 탭을 다시 관측한다', async () => {
  const t = setup({ failures: ['TOO_MANY_REQUESTS'] })
  await t.analyzer.onChange()
  t.advance(DWELL_MS)
  await t.fire()
  assert.equal(t.sent.length, 0)
  t.advance(60_000)
  await t.fire()
  assert.equal(t.sent.length, 1)
})

test('관련 없음·판단 보류면 정리한 본문으로 한 번 더 보낸다', async () => {
  for (const relation of ['UNRELATED', 'UNCERTAIN']) {
    const t = setup({ relation })
    await t.analyzer.onChange()
    t.advance(DWELL_MS)
    await t.fire()
    assert.deepEqual(t.sent.map((body) => [body.contentSource, body.sequence]), [['TAB_META', 1], ['CHROME_DOM', 1]], relation)
    assert.deepEqual(t.sent[1].contentPayload, { text: 'staleTime 기본값은 0이다' })
    const body = t.sent[1]
    assert.equal(body.guardStatus, null)
    assert.equal(body.metadata?.urlHost, 'tanstack.com')
  }
})

test('관련 화면이 할 일에 매칭되지 않으면 본문을 보낸다', async () => {
  for (const matchStatus of ['FAR', 'NOT_ENOUGH', null] as const) {
    const t = setup({ relation: 'RELATED', matchStatus })
    await t.analyzer.onChange()
    t.advance(DWELL_MS)
    await t.fire()
    assert.deepEqual(t.sent.map(({ contentSource }) => contentSource), ['TAB_META', 'CHROME_DOM'])
  }
})

test('15초가 안 됐거나 그 사이 다른 탭으로 옮기면 보내지 않는다', async () => {
  const t = setup()
  await t.analyzer.onChange()
  t.advance(DWELL_MS - 1)
  await t.analyzer.resume()
  t.show({ ...docs, url: 'https://youtube.com/watch' })
  t.advance(1)
  await t.fire()
  assert.equal(t.sent.length, 0)
})

test('같은 탭·주소는 다시 세지 않고 한 번만 보낸다', async () => {
  const t = setup()
  await t.analyzer.onChange()
  await t.analyzer.onChange()
  t.advance(DWELL_MS)
  await t.fire()
  await t.fire()
  await t.analyzer.resume()
  assert.equal(t.sent.length, 1)
})

test('Worker가 꺼졌다 깨어나면 저장된 시작 시각으로 이어서 판단한다', async () => {
  const t = setup()
  await t.analyzer.onChange()
  t.advance(DWELL_MS + 10_000)
  await t.analyzer.resume()
  assert.equal(t.sent.length, 1)
})

test('제외·민감·지원하지 않는 페이지는 내용 없이 상태만 보낸다', async () => {
  const cases: Array<[Parameters<typeof setup>[0], Target, string]> = [
    [{ excluded: ['tanstack.com'] }, docs, 'EXCLUDED'],
    [{}, { ...docs, url: 'chrome://newtab/' }, 'PRIVACY_BLOCKED'],
    [{ access: false }, docs, 'PRIVACY_BLOCKED'],
    [{ page: null }, docs, 'PRIVACY_BLOCKED'],
    [{}, { ...docs, url: 'https://mail.google.com/mail/u/0' }, 'PRIVACY_BLOCKED'],
    [{ page: { sensitive: true, text: '' } }, docs, 'PRIVACY_BLOCKED'],
  ]
  for (const [options, target, guard] of cases) {
    const t = setup(options)
    t.show(target)
    await t.analyzer.onChange()
    t.advance(DWELL_MS)
    await t.fire()
    assert.equal(t.sent.length, 1, `${target.url} ${guard}`)
    assert.equal(t.sent[0].guardStatus, guard)
    assert.equal('metadata' in t.sent[0], false)
    assert.equal('contentPayload' in t.sent[0], false)
    assert.equal(t.inspected.some((length) => length > 0), false)
  }
})

test('본문에 민감한 단어가 있으면 본문 대신 민감 화면으로 보낸다', async () => {
  const t = setup({ relation: 'UNRELATED', page: { sensitive: false, text: '새 비밀번호 설정' } })
  await t.analyzer.onChange()
  t.advance(DWELL_MS)
  await t.fire()
  assert.deepEqual(t.sent.map((body) => [body.contentSource, body.guardStatus]), [['TAB_META', null], ['CHROME_DOM', 'PRIVACY_BLOCKED']])
  assert.equal('contentPayload' in t.sent[1], false)
})

test('메신저 호스트는 DOM에 접근하지 않고 고정 ID만 보낸다. 제외 도메인이 우선이다', async () => {
  const cases = [
    ['https://discord.com/channels/private', 'DISCORD', []],
    ['https://app.slack.com/client/private', 'SLACK', []],
    ['https://teams.cloud.microsoft/v2/', 'TEAMS', []],
    ['https://web.telegram.org/a/', 'OTHER', []],
    ['https://discord.com/channels/private', null, ['discord.com']],
  ] as const
  for (const [url, messengerId, excluded] of cases) {
    const t = setup({ excluded: [...excluded] })
    t.show({ ...docs, url, title: '비공개 대화' })
    await t.analyzer.onChange()
    t.advance(DWELL_MS)
    await t.fire()
    assert.deepEqual(t.inspected, [])
    assert.deepEqual(t.sent.map(({ clientRunId, ...body }) => body), [{
      contentSource: 'TAB_META', observedAt: new Date(1_000_000).toISOString(), sequence: 1,
      ...(messengerId ? { guardStatus: 'MESSENGER', metadata: { messengerId } } : { guardStatus: 'EXCLUDED' }),
    }])
  }
})

test('세션이 진행 중이 아니면 보내지 않는다', async () => {
  for (const session of ['PAUSED', null]) {
    const t = setup({ session })
    await t.analyzer.onChange()
    t.advance(DWELL_MS)
    await t.fire()
    assert.equal(t.sent.length, 0)
  }
})

test('Chrome이 뒤로 가면 추적을 멈춘다', async () => {
  const t = setup()
  await t.analyzer.onChange()
  t.show(null)
  await t.analyzer.onChange()
  assert.equal(t.tracking(), null)
  t.advance(DWELL_MS)
  await t.fire()
  assert.equal(t.sent.length, 0)
})


test('제외 목록 확인이나 서버 전경 조회를 기다리는 사이 탭을 바꾸면 지난 탭 상태를 보내지 않는다', async () => {
  for (const changeAt of ['beforeGuard', 'beforePost'] as const) {
    let armed = false
    const t = setup({ excluded: ['tanstack.com'], [changeAt]: () => { if (armed) t.show({ ...docs, tabId: 8 }) } })
    await t.analyzer.onChange()
    armed = true
    t.advance(DWELL_MS)
    await t.fire()
    assert.deepEqual(t.sent, [], changeAt)
  }
})

test('미연결 또는 토큰 폐기(UNLINKED)면 추적을 비우고 30초 재시도를 예약하지 않는다', async () => {
  const timers: number[] = []
  let clock = 1_000_000
  let tracking: Tracking | null = null
  const analyzer = new TabAnalyzer({
    now: () => clock,
    uuid: () => 'id-1',
    currentTarget: async () => docs,
    activeSession: async () => 'UNLINKED',
    excludedDomains: async () => [],
    hasSiteAccess: async () => true,
    inspect: async () => ({ sensitive: false, text: '' }),
    post: async () => ({ ok: true, relation: 'RELATED', matchStatus: 'MATCHED' }),
    loadTracking: async () => tracking,
    saveTracking: async (value) => { tracking = value },
    loadSequences: async () => null,
    saveSequences: async () => {},
    schedule: (ms) => { timers.push(ms) },
    loadFeedState: async () => null,
    saveFeedState: async () => {},
  })
  await analyzer.onChange()
  assert.deepEqual(timers, [DWELL_MS])
  clock += DWELL_MS
  await analyzer.check('id-1')
  assert.equal(tracking, null)
  assert.deepEqual(timers, [DWELL_MS])
})

test('CHROME_DOM 전송이 실패하면 끝냄으로 표시하지 않고 다시 시도해 DOM을 보낸다', async () => {
  const t = setup({ relations: ['UNRELATED', 'UNRELATED'], failures: ['', 'SERVICE_UNAVAILABLE'] })
  await t.analyzer.onChange()
  t.advance(DWELL_MS)
  await t.fire()
  assert.deepEqual(t.sent.map((body) => body.contentSource), ['TAB_META'])
  assert.equal(t.tracking()?.done, false, 'DOM 전송 전에는 끝냄으로 표시하지 않음')
  t.advance(30_000)
  await t.fire()
  assert.deepEqual(t.sent.map((body) => body.contentSource), ['TAB_META', 'TAB_META', 'CHROME_DOM'])
  assert.equal(t.tracking()?.done, true, 'DOM 전송 성공 뒤에만 끝냄')
})

test('제외 목록을 한 번도 받지 못하면 영구 고정하지 않고 아무것도 보내지 않은 채 다시 시도한다', async () => {
  const t = setup({ excluded: null })
  await t.analyzer.onChange()
  t.advance(DWELL_MS)
  await t.fire()
  assert.equal(t.sent.length, 0)
  assert.equal(t.tracking()?.done, false)
  t.setExcluded([])
  t.advance(30_000)
  await t.fire()
  assert.deepEqual(t.sent.map((body) => body.guardStatus), [null])
})

const short = (id: number): Target => ({ tabId: 7, url: `https://www.youtube.com/shorts/${id}`, title: `쇼츠 ${id}` })

async function visit(t: ReturnType<typeof setup>, target: Target, ms = DWELL_MS) {
  t.show(target)
  await t.analyzer.onChange()
  t.advance(ms)
  await t.fire()
}

test('보호·제외·내부 탭은 머무름 시간 없이 바로 상태를 보낸다', async () => {
  const cases: Array<[Parameters<typeof setup>[0], Target]> = [
    [{}, { ...docs, url: 'chrome://newtab/' }],
    [{}, { ...docs, url: 'https://mail.google.com/mail/u/0' }],
    [{}, { ...docs, url: 'https://discord.com/channels/private' }],
    [{ excluded: ['tanstack.com'] }, docs],
    [{ access: false }, docs],
  ]
  for (const [options, target] of cases) {
    const t = setup(options)
    await visit(t, target, 0)
    assert.deepEqual(t.delays.slice(0, 1), [0], target.url)
    assert.deepEqual(t.sent.map((body) => body.contentSource), ['TAB_META'], target.url)
  }
})

test('연속 UNRELATED 쇼츠는 CHROME_DOM만 보내고 10초 간격으로 지금 화면만 다시 본다', async () => {
  const t = setup({ relations: ['UNRELATED', 'UNRELATED', 'UNRELATED'] })
  await visit(t, short(1))
  await visit(t, short(2))
  assert.deepEqual(t.sent.map((body) => body.contentSource), ['CHROME_DOM', 'CHROME_DOM'])
  // 2편 응답 시각부터 10초. 3·4편은 3초 만에 넘긴다.
  for (const id of [3, 4]) {
    t.show(short(id))
    await t.analyzer.onChange()
    t.advance(3_000)
  }
  t.show(short(5))
  await t.analyzer.onChange()
  assert.deepEqual(t.delays.slice(-3), [SHORT_FORM_SAMPLE_MS, 7_000, 4_000])
  await t.fire() // 3편 타이머
  await t.fire() // 4편 타이머
  assert.equal(t.sent.length, 2)
  t.advance(4_000)
  await t.fire()
  assert.deepEqual(t.sent.map((body) => body.contentSource), ['CHROME_DOM', 'CHROME_DOM', 'CHROME_DOM'])
  assert.equal(t.sent[2].guardStatus === null && t.sent[2].metadata?.pageTitle, '쇼츠 5')
  assert.ok(t.sent[2].observedAt > t.sent[1].observedAt)
})

test('RELATED·UNCERTAIN 쇼츠나 일반 탭으로 가면 샘플링을 바로 푼다', async () => {
  for (const last of ['RELATED', 'UNCERTAIN']) {
    const t = setup({ relations: ['UNRELATED', 'UNRELATED', last] })
    await visit(t, short(1))
    await visit(t, short(2))
    await visit(t, short(3), SHORT_FORM_SAMPLE_MS)
    assert.equal(t.feed(), null, last)
    t.show(short(4))
    await t.analyzer.onChange()
    assert.equal(t.delays.at(-1), DWELL_MS, last)
  }
  for (const next of [docs, null]) {
    const t = setup({ relations: ['UNRELATED', 'UNRELATED'] })
    await visit(t, short(1))
    await visit(t, short(2))
    t.show(next)
    await t.analyzer.onChange()
    assert.equal(t.feed(), null)
  }
})

test('응답을 기다리는 사이 다음 쇼츠로 넘기면 세고, 피드를 벗어나면 되살리지 않는다', async () => {
  for (const [next, count] of [[short(2), 1], [docs, undefined]] as const) {
    const options: Parameters<typeof setup>[0] = { relation: 'UNRELATED' }
    const t = setup(options)
    options.afterSend = async () => { t.show(next); await t.analyzer.onChange() }
    await visit(t, short(1))
    assert.equal(t.sent.length, 1)
    assert.equal(t.feed()?.consecutiveUnrelated, count)
  }
})

test('실패 응답은 피드 상태를 바꾸지 않는다', async () => {
  const t = setup({ relations: ['UNRELATED', 'UNRELATED'], failures: ['', '', 'TOO_MANY_REQUESTS'] })
  await visit(t, short(1))
  await visit(t, short(2))
  const before = t.feed()
  await visit(t, short(3), SHORT_FORM_SAMPLE_MS)
  assert.deepEqual(t.feed(), before)
})

test('샘플링으로 늦게 본 쇼츠가 pending이어도 다시 읽어 분석한다', async () => {
  const options: Parameters<typeof setup>[0] = { relations: ['UNRELATED', 'UNRELATED', 'UNRELATED'] }
  const t = setup(options)
  await visit(t, short(1))
  await visit(t, short(2))
  options.page = { sensitive: false, text: '', pending: true }
  await visit(t, short(3), SHORT_FORM_SAMPLE_MS)
  t.advance(DWELL_MS)
  await t.fire()
  assert.equal(t.tracking()?.done, false)
  options.page = { sensitive: false, title: '새 쇼츠', text: '설명' }
  t.advance(DWELL_MS)
  await t.fire()
  assert.equal(t.sent.length, 3)
})

test('확인 중에 다음 쇼츠로 넘겨 sensitive가 나와도 연속 횟수는 유지한다', async () => {
  const options: Parameters<typeof setup>[0] = { relations: ['UNRELATED', 'UNRELATED'] }
  const t = setup(options)
  await visit(t, short(1))
  await visit(t, short(2))
  t.show(short(3))
  await t.analyzer.onChange()
  options.beforeGuard = () => t.show(short(4))
  options.page = { sensitive: true, text: '' }
  t.advance(SHORT_FORM_SAMPLE_MS)
  await t.fire()
  assert.equal(t.feed()?.consecutiveUnrelated, 2)
  assert.equal(t.sent.length, 2)
})

test('본문이 빈 쇼츠는 TAB_META 한 번만 보낸다', async () => {
  const t = setup({ page: { sensitive: false, text: '' } })
  await visit(t, short(1))
  assert.deepEqual(t.sent.map((body) => body.contentSource), ['TAB_META'])
  assert.equal(t.tracking()?.done, true)
})

test('0초 보호 전송은 context 등록 전일 수 있어 머무름 시간 뒤 한 번만 더 보낸다', async () => {
  const t = setup({ relation: 'PRIVACY_BLOCKED' })
  t.show({ ...docs, url: 'chrome://newtab/' })
  await t.analyzer.onChange()
  await t.fire()
  assert.equal(t.sent.length, 1)
  t.advance(DWELL_MS)
  await t.fire()
  assert.deepEqual(t.sent.map((run) => run.guardStatus), ['PRIVACY_BLOCKED', 'PRIVACY_BLOCKED'])
  assert.deepEqual(t.delays, [0, DWELL_MS])
  assert.equal(t.tracking()?.done, true)
})
