// Chrome 탭 분석 흐름 (화면 분석 3단계, 결정 013·014). Chrome API는 Deps로 받아 테스트할 수 있게 한다.
// [주의] 이 파일은 node --test로도 실행하므로 상대 import는 확장자(.ts)를 붙인다.
import type { AnalysisObservationData, AnalysisRunRequest, ContentSource, MatchStatus } from '@focuson/shared-types'
import { cleanPageText, hostOf, isExcludedHost, isPrivateHost, isWebPage, MAX_TEXT_LENGTH, messengerIdForHost, shortFormFeedOf, type ShortFormFeed } from '../shared/page-rules.ts'
import type { PageInspection } from '../content/inspect-page.ts'

// 포키 알림 기준 시간(적극 30초)은 화면을 보기 시작한 순간부터 센다. 탭을 스쳐 지나가는 것만 거르려고 2초만 기다린다.
export const DWELL_MS = 2_000
// ponytail: 서버 요청 제한이 분 단위라 429면 1분 쉰다.
const RATE_LIMIT_PAUSE_MS = 60_000
const RETRY_MS = 30_000
// 제외 사이트는 사용자가 목록에서 빼면 바로 분석돼야 한다. 같은 탭이라도 1분마다 목록을 다시 확인한다(목록 캐시도 1분).
export const EXCLUDED_RECHECK_MS = 60_000
// 관련 없는 숏폼을 연달아 넘기면 AI 호출을 이 간격으로 줄인다(429 방어).
export const SHORT_FORM_SAMPLE_MS = 10_000
const SHORT_FORM_STREAK_THRESHOLD = 2

export type Target = { tabId: number; url: string; title: string }
// seenAt: 이 화면을 보기 시작한 시각. 서버 observedAt으로 보내 딴짓 시간을 여기서부터 세게 한다.
export type Tracking = { key: string; navigationId: string; startedAt: number; done: boolean; seenAt?: number; dwellMs?: number; pendingUntil?: number }
export type FeedSamplingState = { feed: ShortFormFeed; consecutiveUnrelated: number; lastAnalyzedAt: number }
type Source = Extract<ContentSource, 'TAB_META' | 'CHROME_DOM'>
// 서버 계약 타입은 Desktop과 함께 shared-types에서 가져온다(타입만, 결정 015).
export type RunBody = AnalysisRunRequest
export type RunResult = { ok: true; relation: string; matchStatus?: MatchStatus | null } | { ok: false; code: string }
type Sequences = { sessionId: string; TAB_META: number; CHROME_DOM: number }

export type Deps = {
  now(): number
  uuid(): string
  /** 지금 Chrome 창이 맨 앞이고 시크릿이 아닐 때의 활성 탭. 아니면 null. */
  currentTarget(): Promise<Target | null>
  /** 서버 활성 세션. 확인할 수 없으면 null. */
  /** 진행 중인 세션이 없으면 null, 조회에 실패하면 undefined, 미연결·폐기면 'UNLINKED'다. */
  activeSession(): Promise<{ sessionId: string; status: string } | null | undefined | 'UNLINKED'>
  /** 서버 제외 도메인(캐시 포함). 한 번도 받지 못했으면 null. */
  excludedDomains(): Promise<string[] | null>
  hasSiteAccess(url: string): Promise<boolean>
  /** 페이지 안에서 민감 입력칸 확인·본문 읽기. 읽을 수 없으면 null. */
  inspect(tabId: number, maxLength: number, expectedUrl: string): Promise<PageInspection | null>
  post(sessionId: string, body: RunBody, stillShowing: () => Promise<boolean>): Promise<RunResult>
  loadTracking(): Promise<Tracking | null>
  saveTracking(tracking: Tracking | null): Promise<void>
  loadSequences(): Promise<Sequences | null>
  saveSequences(value: Sequences): Promise<void>
  loadFeedState(): Promise<FeedSamplingState | null>
  saveFeedState(value: FeedSamplingState | null): Promise<void>
  /** 머무름 시간 뒤 다시 확인. Worker가 꺼지면 사라질 수 있어 깨어날 때 resume()으로 이어 간다. */
  schedule(ms: number, run: () => void): void
}

const keyOf = (target: Target) => `${target.tabId}\n${target.url.split('#')[0]}`

/**
 * 1) 탭·주소가 바뀌면 머무름 시간을 새로 센다. 2) 그 뒤 같은 화면·세션 RUNNING이면 판정해 보낸다.
 * 3) 관련 있고 할 일까지 연결됐으면 종료한다. 본문을 보낼 때 탭 전환 여부를 다시 확인한다.
 */
export class TabAnalyzer {
  private pausedUntil = 0
  // 초기화할 때마다 올린다. 초기화 전에 보낸 요청의 늦은 응답이 연속 횟수를 되살리지 않게 한다.
  private feedEpoch = 0
  private readonly checking = new Set<string>()
  private readonly deps: Deps

  // [주의] node --test의 TypeScript 실행은 생성자 매개변수 속성(private readonly deps)을 지원하지 않는다.
  constructor(deps: Deps) {
    this.deps = deps
  }

  /** 탭 전환·이동·창 포커스 변경 때 부른다. */
  async onChange(): Promise<void> {
    const target = await this.deps.currentTarget()
    const tracking = await this.deps.loadTracking()
    if (!target) { if (tracking) await this.deps.saveTracking(null); await this.resetFeed(); return }
    if (tracking?.key === keyOf(target)) return
    const next: Tracking = { key: keyOf(target), navigationId: this.deps.uuid(), startedAt: this.deps.now(), done: false, seenAt: this.deps.now() }
    await this.deps.saveTracking(next)
    const feed = shortFormFeedOf(target.url)
    const state = await this.deps.loadFeedState()
    if (!feed || (state && state.feed !== feed)) await this.resetFeed()
    let dwellMs = DWELL_MS
    if (feed && state?.feed === feed && state.consecutiveUnrelated >= SHORT_FORM_STREAK_THRESHOLD) {
      dwellMs = Math.max(DWELL_MS, state.lastAnalyzedAt + SHORT_FORM_SAMPLE_MS - this.deps.now())
    }
    if (await this.guardsAtOnce(target)) dwellMs = 0
    // 위에서 기다리는 사이 화면이 또 바뀌었으면 새 추적을 덮어쓰지 않는다.
    if ((await this.deps.loadTracking())?.navigationId !== next.navigationId) return
    if (dwellMs !== DWELL_MS) await this.deps.saveTracking({ ...next, dwellMs })
    this.deps.schedule(Math.max(0, next.startedAt + dwellMs - this.deps.now()), () => { void this.check(next.navigationId) })
  }

  /** 보호·제외 화면은 머무름 시간 없이 바로 상태를 보낸다. 제외 목록을 모르면 기존 재시도 경로를 탄다. */
  private async guardsAtOnce(target: Target): Promise<boolean> {
    const host = hostOf(target.url)
    if (!isWebPage(target.url) || !host || isPrivateHost(host)) return true
    const domains = await this.deps.excludedDomains()
    return !!domains && (isExcludedHost(host, domains) || !(await this.deps.hasSiteAccess(target.url)))
  }

  private async resetFeed(): Promise<void> {
    this.feedEpoch += 1
    await this.deps.saveFeedState(null)
  }

  /** 성공 응답만 반영한다. 그 사이 다음 영상으로 넘겼어도 같은 피드 흐름이면 센다. */
  private async recordFeed(feed: ShortFormFeed, epoch: number, relation: string): Promise<void> {
    if (epoch !== this.feedEpoch) return
    if (relation !== 'UNRELATED') { await this.resetFeed(); return }
    const state = await this.deps.loadFeedState()
    await this.deps.saveFeedState({ feed, consecutiveUnrelated: (state?.feed === feed ? state.consecutiveUnrelated : 0) + 1, lastAnalyzedAt: this.deps.now() })
  }

  /** Worker가 다시 깨어났을 때(시작·알람) 저장된 머무름 시간을 이어 간다. */
  async resume(): Promise<void> {
    const tracking = await this.deps.loadTracking()
    if (!tracking || tracking.done) return
    const left = tracking.startedAt + (tracking.dwellMs ?? DWELL_MS) - this.deps.now()
    if (left > 0) this.deps.schedule(left, () => { void this.check(tracking.navigationId) })
    else await this.check(tracking.navigationId)
  }

  async check(navigationId: string): Promise<void> {
    if (this.checking.has(navigationId)) return
    this.checking.add(navigationId)
    try {
      await this.checkOnce(navigationId)
    } finally {
      this.checking.delete(navigationId)
    }
  }

  private async checkOnce(navigationId: string): Promise<void> {
    const tracking = await this.deps.loadTracking()
    if (!tracking || tracking.done || tracking.navigationId !== navigationId) return
    if (this.deps.now() - tracking.startedAt < (tracking.dwellMs ?? DWELL_MS)) return
    const target = await this.deps.currentTarget()
    if (!target || keyOf(target) !== tracking.key) return
    const session = await this.deps.activeSession()
    if (session === 'UNLINKED') { await this.deps.saveTracking(null); await this.resetFeed(); return }
    // 조회 실패·한도로 쉬는 중이거나 집중 중이 아니면 30초 뒤 다시 본다. 열어 둔 탭에서 집중을 시작해도 이 탭을 분석하게 한다.
    if (session === undefined || this.deps.now() < this.pausedUntil || session?.status !== 'RUNNING') { await this.retry(tracking); return }

    const { guard, title, pending, unavailable } = await this.pageState(target)
    // 제외 목록을 한 번도 받지 못했으면 영구 차단으로 고정하지 않고 나중에 다시 시도한다(내용은 보내지 않는다).
    if (unavailable) { await this.retry(tracking); return }
    if (pending) { await this.retryPendingPage(tracking); return }
    if (guard) {
      // 그 사이 이동한 화면도 inspect가 sensitive로 돌려주므로 아직 같은 화면일 때만 초기화한다.
      if (await this.stillShowing(tracking)) await this.resetFeed()
      const result = await this.send(tracking, session.sessionId, 'TAB_META', guard)
      if (!result.ok) await this.retry(tracking)
      // 다른 앱에서 막 넘어왔으면 Desktop이 context를 등록하기 전이라 연결 없이 갔을 수 있다. 머무름 시간 뒤 한 번 더 보낸다.
      else if (tracking.dwellMs === 0) await this.retry({ ...tracking, seenAt: guard.guardStatus === 'EXCLUDED' ? undefined : tracking.seenAt }, DWELL_MS)
      // 제외에서 빼면 그때부터 딴짓 시간을 센다(제외였던 시간까지 몰아 세지 않게).
      else if (guard.guardStatus === 'EXCLUDED') await this.retry({ ...tracking, seenAt: undefined }, EXCLUDED_RECHECK_MS)
      else await this.finish(tracking)
      return
    }
    const metadata = { appName: 'Google Chrome' as const, pageTitle: title ?? target.title, urlHost: hostOf(target.url) ?? '' }
    // 숏폼은 제목만으로는 부족해 TAB_META 없이 본문 1회만 보낸다.
    const feed = shortFormFeedOf(target.url)
    if (!feed) {
      const meta = await this.send(tracking, session.sessionId, 'TAB_META', { guardStatus: null, metadata })
      if (!meta.ok) { await this.retry(tracking); return }
      if (!['RELATED', 'UNRELATED', 'UNCERTAIN'].includes(meta.relation)) { await this.finish(tracking); return }
      if (meta.relation === 'RELATED' && meta.matchStatus === 'MATCHED') { await this.finish(tracking); return }
    }
    if (!(await this.stillShowing(tracking))) return
    const page = await this.deps.inspect(target.tabId, MAX_TEXT_LENGTH, target.url)
    if (!page || !(await this.stillShowing(tracking))) return
    if (page.pending) { await this.retryPendingPage(tracking); return }
    const cleaned = cleanPageText(page.text)
    // [주의] done은 CHROME_DOM 전송이 성공한 뒤에만 켠다. 그 전에 켜면 Worker 휴면·일시 오류(429/네트워크)로 DOM 분석이 영구히 사라진다.
    if (page.sensitive || cleaned.sensitive) {
      await this.resetFeed()
      await this.sendDom(tracking, session.sessionId, { guardStatus: 'PRIVACY_BLOCKED' })
      return
    }
    const pageMetadata = { ...metadata, pageTitle: page.title ?? metadata.pageTitle }
    if (cleaned.text) await this.sendDom(tracking, session.sessionId, { guardStatus: null, metadata: pageMetadata, contentPayload: { text: cleaned.text } }, feed)
    else if (feed) {
      const epoch = this.feedEpoch
      const meta = await this.send(tracking, session.sessionId, 'TAB_META', { guardStatus: null, metadata: pageMetadata })
      if (!meta.ok) { await this.retry(tracking); return }
      if (meta.relation !== 'UNRELATED') await this.recordFeed(feed, epoch, meta.relation)
      await this.finish(tracking)
    } else await this.finish(tracking)
  }

  private async sendDom(tracking: Tracking, sessionId: string, data: AnalysisObservationData, feed: ShortFormFeed | null = null): Promise<void> {
    const epoch = this.feedEpoch
    const result = await this.send(tracking, sessionId, 'CHROME_DOM', data)
    if (feed && result.ok) await this.recordFeed(feed, epoch, result.relation)
    if (result.ok) await this.finish(tracking)
    else if (result.code !== 'LOCAL_STALE_OBSERVATION') await this.retry(tracking)
  }

  private async retryPendingPage(tracking: Tracking): Promise<void> {
    // A watch page may retain old video elements briefly; do not poll indefinitely if its markup changes.
    // 샘플링·세션 대기로 늦게 처음 읽은 화면도 재시도할 수 있게 첫 pending부터 센다.
    const pendingUntil = tracking.pendingUntil ?? this.deps.now() + 10_000 - DWELL_MS
    if (this.deps.now() < pendingUntil) await this.retry({ ...tracking, pendingUntil }, DWELL_MS)
    else await this.finish(tracking)
  }

  private async finish(tracking: Tracking): Promise<void> {
    if (await this.stillShowing(tracking)) await this.deps.saveTracking({ ...tracking, done: true })
  }

  private async retry(tracking: Tracking, wait = RETRY_MS): Promise<void> {
    if (!(await this.stillShowing(tracking))) return
    const delay = Math.max(wait, this.pausedUntil - this.deps.now())
    await this.deps.saveTracking({ ...tracking, startedAt: this.deps.now() + delay - DWELL_MS, dwellMs: undefined, done: false })
    this.deps.schedule(delay, () => { void this.check(tracking.navigationId) })
  }

  /** 제외·민감 화면이면 보낼 상태. 내용 없이 상태만 보낸다. */
  private async pageState(target: Target): Promise<{ guard?: Exclude<AnalysisObservationData, { guardStatus: null }>; title?: string; pending?: true; unavailable?: true }> {
    const host = hostOf(target.url)
    const blocked = { guard: { guardStatus: 'PRIVACY_BLOCKED' } } as const
    // shortcut: 별도 보호 사유가 계약에 생기기 전까지 확인할 수 없는 화면은 공통 보호 상태로 보낸다.
    if (!isWebPage(target.url) || !host) return blocked
    const domains = await this.deps.excludedDomains()
    if (!domains) return { unavailable: true }
    if (isExcludedHost(host, domains)) return { guard: { guardStatus: 'EXCLUDED' } }
    const messengerId = messengerIdForHost(host)
    if (messengerId) return { guard: { guardStatus: 'MESSENGER', metadata: { messengerId } } }
    if (isPrivateHost(host) || !(await this.deps.hasSiteAccess(target.url))) return blocked
    const page = await this.deps.inspect(target.tabId, 0, target.url)
    return !page || page.sensitive ? blocked : { title: page.title, pending: page.pending }
  }

  /** 응답을 기다리는 사이 다른 화면으로 옮겼으면 그 결과로 다음 단계를 보내지 않는다(AI 분석 계약 8). */
  private async stillShowing(tracking: Tracking): Promise<boolean> {
    const [saved, target] = await Promise.all([this.deps.loadTracking(), this.deps.currentTarget()])
    return saved?.navigationId === tracking.navigationId && !!target && keyOf(target) === tracking.key
  }

  private async send(tracking: Tracking, sessionId: string, source: Source, data: AnalysisObservationData): Promise<RunResult> {
    const stillShowing = () => this.stillShowing(tracking)
    if (!(await stillShowing())) return { ok: false, code: 'LOCAL_STALE_OBSERVATION' }
    const saved = await this.deps.loadSequences()
    const sequences = saved?.sessionId === sessionId ? saved : { sessionId, TAB_META: 0, CHROME_DOM: 0 }
    sequences[source] += 1
    await this.deps.saveSequences(sequences)
    const body: RunBody = {
      clientRunId: this.deps.uuid(), contentSource: source, observedAt: new Date(tracking.seenAt ?? this.deps.now()).toISOString(), sequence: sequences[source], ...data,
    }
    const result = await this.deps.post(sessionId, body, stillShowing)
    if (!result.ok && result.code === 'TOO_MANY_REQUESTS') this.pausedUntil = this.deps.now() + RATE_LIMIT_PAUSE_MS
    return result
  }
}
