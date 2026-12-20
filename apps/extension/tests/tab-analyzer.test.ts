import assert from 'node:assert/strict'
import test from 'node:test'
import type { MatchStatus } from '@focuson/shared-types'
import { DWELL_MS, TabAnalyzer, type Deps, type RunBody, type Target, type Tracking } from '../extension/background/tab-analyzer.ts'
import type { PageInspection } from '../extension/content/inspect-page.ts'

const docs: Target = { tabId: 7, url: 'https://tanstack.com/query/latest?utm=1', title: 'Important Defaults - TanStack Query' }

function setup(options: { relation?: string; relations?: string[]; matchStatus?: MatchStatus | null; page?: PageInspection | null; excluded?: string[] | null; access?: boolean; session?: string | null; failures?: string[]; beforeGuard?: () => void; beforePost?: () => void } = {}) {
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
      return { ok: true, relation: relations.shift() ?? 'RELATED', matchStatus: options.matchStatus === undefined ? 'MATCHED' : options.matchStatus }
    },
    loadTracking: async () => tracking,
    saveTracking: async (value) => { tracking = value },
    loadSequences: async () => sequences,
    saveSequences: async (value) => { sequences = value },
    schedule: (_ms, run) => { timers.push(run) },
  }
  const analyzer = new TabAnalyzer(deps)
  return {
    analyzer, sent, inspected,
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
    const t = setup({ excluded: ['tanstack.com'], [changeAt]: () => t.show({ ...docs, tabId: 8 }) })
    await t.analyzer.onChange()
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
