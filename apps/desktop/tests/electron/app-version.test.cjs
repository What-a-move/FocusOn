const assert = require('node:assert/strict')
const test = require('node:test')
const { AuthApiClient } = require('../../dist-electron/main/auth-api.cjs')
const { AuthService } = require('../../dist-electron/main/auth-service.cjs')
const { AuthSessionStore } = require('../../dist-electron/main/auth-ipc.cjs')
const { isAppVersion, compareAppVersions, APP_VERSION_HEADER } = require('../../dist-electron/shared/app-version.cjs')
const { sanitize } = require('../../dist-electron/main/logger.cjs')

const json = (body, status = 200) => new Response(JSON.stringify(body), { status })
const required = (minimum = '0.2.0') => json({ code: 'APP_UPDATE_REQUIRED', message: 'x', retryable: false, details: { minimumAppVersion: minimum } }, 426)
const ok = (value) => ({ data: value })
const parse = (value) => value
const BASE = 'http://127.0.0.1:8080'

test('버전 비교는 MAJOR·MINOR·PATCH 숫자 순이고 접미사·잘못된 형식은 거부한다', () => {
  // 서버 계약서(docs/APP_VERSION_CHECK.md)의 테스트 벡터와 같다.
  const vectors = [['0.1.0', '0.2.0', -1], ['0.2.0', '0.2.0', 0], ['0.10.0', '0.9.0', 1], ['1.0.0', '0.99.99', 1], ['0.2.1', '0.2.0', 1]]
  for (const [a, b, sign] of vectors) assert.equal(Math.sign(compareAppVersions(a, b)), sign, `${a} vs ${b}`)
  for (const bad of ['', '1.0', '1.0.0-beta', 'v1.0.0', '1.0.0.0', '1.a.0', undefined, 5]) assert.equal(isAppVersion(bad), false, String(bad))
  assert.equal(compareAppVersions('1.0', '1.0.0'), null)
})

test('모든 서버 요청에 앱 버전 헤더를 붙이고, 버전 형식이 틀리면 헤더를 생략한다', async () => {
  const seen = []
  const fetcher = async (url, options) => { seen.push(options.headers); return json(ok({ ok: true })) }
  const api = new AuthApiClient(BASE, fetcher, { appVersion: '0.2.0' })
  await api.call('/api/v1/auth/me', 'GET', 200, parse, undefined, 'tok', { [APP_VERSION_HEADER]: '9.9.9' })
  await api.logout('tok')
  assert.equal(seen[0][APP_VERSION_HEADER], '0.2.0')
  assert.equal(seen[1][APP_VERSION_HEADER], '0.2.0')

  seen.length = 0
  for (const appVersion of [undefined, '0.2.0-beta', 'dev']) {
    await new AuthApiClient(BASE, fetcher, { appVersion }).call('/api/v1/auth/me', 'GET', 200, parse)
  }
  assert.equal(seen.every((headers) => !(APP_VERSION_HEADER in headers)), true)
})

test('헤더 없는 구성·426이 아닌 응답은 기존 동작 그대로이고 콜백을 부르지 않는다', async () => {
  let called = 0
  const api = new AuthApiClient(BASE, async () => json({ code: 'SERVICE_UNAVAILABLE', retryable: true }, 503), { onUpdateRequired: () => { called += 1 } })
  const result = await api.call('/api/v1/auth/me', 'GET', 200, parse)
  assert.deepEqual(result, { success: false, error: { code: 'SERVICE_UNAVAILABLE', retryable: true } })
  assert.equal(called, 0)
})

test('426은 APP_UPDATE_REQUIRED로 돌려주고 콜백을 한 번만 부르며 이후 요청은 네트워크를 쓰지 않는다', async () => {
  let network = 0
  const minimums = []
  const api = new AuthApiClient(BASE, async () => { network += 1; return required() }, { appVersion: '0.1.0', onUpdateRequired: (m) => minimums.push(m) })
  const first = await api.call('/api/v1/goals', 'GET', 200, parse, undefined, 'tok')
  assert.deepEqual(first, { success: false, error: { code: 'APP_UPDATE_REQUIRED', retryable: false } })
  for (let i = 0; i < 5; i += 1) assert.equal((await api.call('/api/v1/goals', 'GET', 200, parse, undefined, 'tok')).error.code, 'APP_UPDATE_REQUIRED')
  assert.equal(network, 1)
  assert.deepEqual(minimums, ['0.2.0'])
  // 계정 삭제는 막지 않는다. logout도 막지 않는다.
  const deleted = await api.deleteAccount('tok')
  const loggedOut = await api.logout('tok')
  assert.equal(network, 3)
  assert.equal(deleted.error.code, 'APP_UPDATE_REQUIRED')
  assert.equal(loggedOut.error.code, 'APP_UPDATE_REQUIRED')
})

test('426 본문이 JSON이 아니어도 같은 코드이고, 최소 버전 형식이 틀리면 null로 넘긴다', async () => {
  const minimums = []
  const html = new AuthApiClient(BASE, async () => new Response('<html>Upgrade Required</html>', { status: 426 }), { onUpdateRequired: (m) => minimums.push(m) })
  assert.equal((await html.call('/api/v1/goals', 'GET', 200, parse)).error.code, 'APP_UPDATE_REQUIRED')
  const bad = new AuthApiClient(BASE, async () => required('latest'), { onUpdateRequired: (m) => minimums.push(m) })
  await bad.call('/api/v1/goals', 'GET', 200, parse)
  assert.deepEqual(minimums, [null, null])
})

test('AuthService는 426을 재시도하지 않고 로그인 정보를 지우지 않는다', async () => {
  let network = 0
  const store = new AuthSessionStore(() => {})
  const api = new AuthApiClient(BASE, async (url) => {
    network += 1
    if (String(url).endsWith('/auth/refresh')) return json(ok({ accessToken: 'a', refreshToken: 'r2', accessTokenExpiresAt: '2030-01-01T00:00:00Z' }))
    if (String(url).endsWith('/auth/me')) return json(ok({ user: { userId: 'u', nickname: null }, onboardingStatus: 'COMPLETED', device: { deviceId: 'd', deviceType: 'DESKTOP' } }))
    return required()
  }, { appVersion: '0.1.0' })
  let saved = 'r1'
  let cleared = 0
  const vault = { read: async () => saved, write: async (t) => { saved = t }, clear: async () => { cleared += 1; saved = null } }
  const service = new AuthService(store, api, vault, async () => ({}), async () => { throw new Error('재시도하면 안 된다') })
  await service.restore()
  const before = network
  const result = await service.authorizedRequest({ path: '/api/v1/goals', method: 'GET', expectedStatus: 200, parse })
  assert.equal(result.error.code, 'APP_UPDATE_REQUIRED')
  assert.equal(network - before, 1)
  assert.equal(cleared, 0)
  assert.equal(saved, 'r2')
  assert.equal(store.getSnapshot().status, 'SIGNED_IN')
})

test('로그 필드는 버전 숫자만 남긴다', () => {
  assert.deepEqual(sanitize({ appVersion: '0.1.0', minimumAppVersion: '0.2.0' }), { appVersion: '0.1.0', minimumAppVersion: '0.2.0' })
  assert.deepEqual(sanitize({ appVersion: 'https://x.example/?t=1', minimumAppVersion: '1.0.0-beta' }), {})
})
