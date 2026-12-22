// Service Worker 진입점: Chrome 이벤트를 TabAnalyzer에 잇는다 (화면 분석 3단계, 결정 014).
// [주의] Listener는 최상위에서 바로 등록한다. Worker는 언제든 꺼졌다 다시 켜질 수 있다.
import type { MatchStatus } from '@focuson/shared-types'
import { getCacheSessionMarker, getDeviceId, isLinked, LINK_SESSION_KEY } from '../../shared/api/extension-auth'
import { chromeLogStore, createLogger } from '../../shared/lib/logger'
import { client, getActiveSession } from '../../shared/api/session-api'
import { inspectPage } from '../content/inspect-page'
import { SITE_ORIGINS } from '../shared/site-access'
import { pickContextId } from '../shared/observation-context'
import { TabAnalyzer, type FeedSamplingState, type Tracking } from './tab-analyzer'

const KEYS = { tracking: 'focuson.analysis.tracking', sequences: 'focuson.analysis.sequences', excluded: 'focuson.analysis.excludedDomains', feed: 'focuson.analysis.feed' } as const
// 제외 목록을 바꾸면 1분 안에 반영되게 짧게 둔다(같은 탭 다시 확인 EXCLUDED_RECHECK_MS와 같은 주기).
const EXCLUDED_TTL_MS = 60_000
const DWELL_ALARM = 'focuson-dwell'
const log = createLogger('service-worker', chromeLogStore, { echo: process.env.NODE_ENV !== 'production' })
// 이 줄은 Worker가 새로 켜질 때마다 한 번 실행된다. 쉬다가 꺼진 뒤 다시 깨어난 시점을 남긴다.
log('INFO', 'sw.restart')

async function deviceHeaders(): Promise<Record<string, string>> {
  const deviceId = await getDeviceId()
  return deviceId ? { 'X-Device-Id': deviceId } : {}
}

async function excludedDomains(): Promise<string[] | null> {
  const marker = await getCacheSessionMarker()
  if (!marker) return null
  const cached = (await chrome.storage.local.get(KEYS.excluded))[KEYS.excluded] as { domains: string[]; fetchedAt: number; marker?: string } | undefined
  if (cached && cached.marker === marker && Date.now() - cached.fetchedAt < EXCLUDED_TTL_MS) return cached.domains
  const result = await client.authorized('/api/v1/users/me/analysis-excluded-domains', 'GET', 200, (data) => {
    const domains = (data as { domains?: unknown } | null)?.domains
    return Array.isArray(domains) && domains.every((domain) => typeof domain === 'string') ? domains as string[] : null
  }, { headers: await deviceHeaders() })
  // 일시 실패(네트워크·429 등)면 시간이 지난 캐시라도 같은 연결의 마지막 유효 값으로 폴백한다. 캐시도 없으면 null(재시도).
  if (!result.success) return cached && cached.marker === marker ? cached.domains : null
  // 요청 중 연결이 해제되거나 다른 계정으로 재연결됐다면 이전 응답을 새 세션 캐시에 쓰지 않는다.
  if ((await getCacheSessionMarker()) !== marker) return null
  await chrome.storage.local.set({ [KEYS.excluded]: { domains: result.data, fetchedAt: Date.now(), marker } })
  return result.data
}

const analyzer = new TabAnalyzer({
  now: () => Date.now(),
  uuid: () => crypto.randomUUID(),
  async currentTarget() {
    const window = await chrome.windows.getLastFocused().catch(() => null)
    // Chrome이 뒤에 있으면 Desktop이 맨 앞 앱을 본다. 시크릿 창은 보지 않는다.
    if (!window?.focused || window.incognito) return null
    const [tab] = await chrome.tabs.query({ active: true, windowId: window.id })
    return tab?.id !== undefined && tab.url ? { tabId: tab.id, url: tab.url, title: tab.title ?? '' } : null
  },
  async activeSession() {
    if (!(await isLinked())) return 'UNLINKED'
    const result = await getActiveSession()
    if (!result.success && result.error.code === 'RELINK_REQUIRED') return 'UNLINKED'
    return result.success ? result.data : undefined
  },
  excludedDomains,
  async hasSiteAccess(url) {
    return chrome.permissions.contains({ origins: [`${new URL(url).origin}/*`] }).catch(() => false)
  },
  async inspect(tabId, maxLength, expectedUrl) {
    try {
      const [result] = await chrome.scripting.executeScript({ target: { tabId }, func: inspectPage, args: [maxLength, expectedUrl] })
      return result?.result ?? null
    } catch {
      return null
    }
  },
  async post(sessionId, body, stillShowing) {
    // 보내기 직전에 Desktop이 정한 전경 context를 확인해, 이 기기가 맡은 화면일 때만 ID를 붙인다(#182).
    const headers = await deviceHeaders()
    const context = await client.authorized(`/api/v1/sessions/${sessionId}/observation-context`, 'GET', 200, (data) => ({ data }), { headers })
    const observationContextId = context.success ? pickContextId(context.data.data, headers['X-Device-Id'] ?? null) : null
    if (!(await stillShowing())) return { ok: false, code: 'LOCAL_STALE_OBSERVATION' }
    const metadata = body.guardStatus === null ? body.metadata : undefined
    const result = await client.authorized(`/api/v1/sessions/${sessionId}/analysis-runs`, 'POST', 200, (data) => {
      const run = data as { relation?: unknown; matchStatus?: unknown } | null
      if (typeof run?.relation !== 'string') return null
      const status = run.matchStatus
      const matchStatus: MatchStatus | null = status === 'MATCHED' || status === 'FAR' || status === 'NOT_ENOUGH' ? status : null
      return { relation: run.relation, matchStatus }
    }, {
      body: observationContextId ? { ...body, observationContextId } : body, headers,
      // 로그를 서버 판정 기록과 잇도록 traceId는 clientRunId를 그대로 쓴다. 제목·본문은 로거가 글자 수로만 남긴다.
      traceId: body.clientRunId,
      logFields: { sessionId, contentSource: body.contentSource, guardStatus: body.guardStatus, domain: metadata?.urlHost, title: metadata?.pageTitle, text: body.contentPayload?.text },
    })
    return result.success ? { ok: true, ...result.data } : { ok: false, code: result.error.code }
  },
  async loadTracking() {
    return ((await chrome.storage.session.get(KEYS.tracking))[KEYS.tracking] as Tracking | undefined) ?? null
  },
  async saveTracking(tracking) {
    if (tracking) await chrome.storage.session.set({ [KEYS.tracking]: tracking })
    else await chrome.storage.session.remove(KEYS.tracking)
  },
  async loadFeedState() {
    return ((await chrome.storage.session.get(KEYS.feed))[KEYS.feed] as FeedSamplingState | undefined) ?? null
  },
  async saveFeedState(value) {
    if (value) await chrome.storage.session.set({ [KEYS.feed]: value })
    else await chrome.storage.session.remove(KEYS.feed)
  },
  async loadSequences() {
    return ((await chrome.storage.local.get(KEYS.sequences))[KEYS.sequences] as { sessionId: string; TAB_META: number; CHROME_DOM: number } | undefined) ?? null
  },
  async saveSequences(value) {
    await chrome.storage.local.set({ [KEYS.sequences]: value })
  },
  schedule(ms, run) {
    setTimeout(run, ms)
    // Worker가 그 사이 꺼져도 30초 뒤 알람으로 다시 깨어나 resume()으로 이어 간다(Chrome 120 알람 최소 30초).
    void chrome.alarms.create(DWELL_ALARM, { delayInMinutes: 0.5 })
  },
})

async function isLinkedBrowser(): Promise<boolean> {
  if (await isLinked()) return true
  await chrome.storage.session.remove([KEYS.tracking, KEYS.feed]).catch(() => {})
  await chrome.alarms.clear(DWELL_ALARM).catch(() => {})
  return false
}

const changed = () => { void isLinkedBrowser().then((linked) => { if (linked) return analyzer.onChange() }) }
chrome.tabs.onActivated.addListener(changed)
chrome.windows.onFocusChanged.addListener(changed)
chrome.webNavigation.onCommitted.addListener((details) => { if (details.frameId === 0) changed() })
chrome.webNavigation.onHistoryStateUpdated.addListener((details) => { if (details.frameId === 0) changed() })
// 느린 SPA는 로딩이 끝난 뒤 제목·본문이 바뀌고, 해시 라우팅 SPA는 #만 바뀐다. 같은 key면 analyzer가 중복 추적을 만들지 않는다.
chrome.webNavigation.onCompleted.addListener((details) => { if (details.frameId === 0) changed() })
chrome.webNavigation.onReferenceFragmentUpdated.addListener((details) => { if (details.frameId === 0) changed() })
chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === DWELL_ALARM) void isLinkedBrowser().then((linked) => { if (linked) return analyzer.resume() }) })
chrome.runtime.onStartup.addListener(() => { void isLinkedBrowser().then((linked) => { if (linked) return analyzer.resume() }) })
// 같은 탭에 머문 상태에서 팝업으로 새로 페어링한 직후에도 dwell 추적을 바로 시작한다.
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return
  const linkChange = changes[LINK_SESSION_KEY]
  if (typeof linkChange?.newValue === 'string' && linkChange.newValue && linkChange.newValue !== linkChange.oldValue) {
    changed()
  }
})

// 집중 중 사이트 접근을 끄면 서버에 알려 세션을 자동으로 멈추게 한다(공통 Error Code LOCAL_EXTENSION_HOST_PERMISSION_MISSING).
chrome.permissions.onRemoved.addListener((removed) => {
  if (!removed.origins?.some((origin) => SITE_ORIGINS.includes(origin))) return
  void (async () => {
    if (!(await isLinked())) return
    const session = await getActiveSession()
    if (!session.success || session.data?.status !== 'RUNNING') return
    await client.authorized(`/api/v1/sessions/${session.data.sessionId}/local-events`, 'POST', 200, () => true, {
      body: { localEventCode: 'LOCAL_EXTENSION_HOST_PERMISSION_MISSING', occurredAt: new Date().toISOString() }, headers: await deviceHeaders(),
    })
  })()
})
