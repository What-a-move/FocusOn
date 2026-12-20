const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { AuthApiClient, shapeOf } = require('../../dist-electron/main/auth-api.cjs')
const { createLogger, initLogger } = require('../../dist-electron/main/logger.cjs')

const ACCESS = 'access-secret-AAA'
const REFRESH = 'refresh-secret-BBB'
const pair = (expiresAt = '2030-01-01T00:00:00Z') => ({ data: { accessToken: 'new-access-CCC', refreshToken: 'new-refresh-DDD', accessTokenExpiresAt: expiresAt } })
const json = (body, status = 200) => new Response(JSON.stringify(body), { status })

// 로그를 실제 파일 로거로 받아 파일 안의 글을 그대로 검사한다.
function fileLog() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focuson-auth-api-'))
  const file = path.join(dir, 'focuson.log')
  initLogger(createLogger(file))
  return { read: () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''), done: () => { initLogger(() => {}); fs.rmSync(dir, { recursive: true }) } }
}

test('refresh는 Authorization 없이 JSON body의 refreshToken만 보내고 redirect를 따라가지 않는다', async () => {
  let seen
  const api = new AuthApiClient('http://127.0.0.1:8080', async (url, options) => { seen = { url, options }; return json(pair()) })
  const result = await api.refresh(REFRESH)
  assert.equal(result.success, true)
  assert.equal(seen.url, 'http://127.0.0.1:8080/api/v1/auth/refresh')
  assert.equal(seen.options.headers.Authorization, undefined)
  assert.deepEqual(JSON.parse(seen.options.body), { refreshToken: REFRESH })
  assert.equal(seen.options.redirect, 'manual')
  assert.equal(result.data.refreshToken, 'new-refresh-DDD')
})

test('refresh가 어긋난 본문을 받으면 재시도하지 않는 INVALID_RESPONSE로 돌려준다', async () => {
  for (const body of [{ data: { accessToken: 'a', refreshToken: '', accessTokenExpiresAt: '2030-01-01T00:00:00Z' } }, { data: { accessToken: 'a', refreshToken: 'r', accessTokenExpiresAt: 'not-a-date' } }, { data: null }, []]) {
    const api = new AuthApiClient('http://127.0.0.1:8080', async () => json(body))
    assert.deepEqual(await api.refresh(REFRESH), { success: false, error: { code: 'INVALID_RESPONSE', retryable: false } })
  }
  const notJson = new AuthApiClient('http://127.0.0.1:8080', async () => new Response('<html>', { status: 200 }))
  assert.deepEqual(await notJson.refresh(REFRESH), { success: false, error: { code: 'INVALID_RESPONSE', retryable: false } })
})

test('서버 오류 본문의 코드를 쓰고, 본문이 없거나 깨지면 재시도 가능한 SERVICE_UNAVAILABLE이다', async () => {
  const coded = new AuthApiClient('http://127.0.0.1:8080', async () => json({ code: 'AUTH_TOKEN_REUSE_DETECTED', retryable: false }, 401))
  assert.deepEqual(await coded.refresh(REFRESH), { success: false, error: { code: 'AUTH_TOKEN_REUSE_DETECTED', retryable: false } })
  const noFlag = new AuthApiClient('http://127.0.0.1:8080', async () => json({ code: 'X' }, 400))
  assert.deepEqual(await noFlag.refresh(REFRESH), { success: false, error: { code: 'X', retryable: false } })
  for (const response of [() => new Response('boom', { status: 502 }), () => json({ message: 'no code' }, 500)]) {
    const api = new AuthApiClient('http://127.0.0.1:8080', async () => response())
    assert.deepEqual(await api.refresh(REFRESH), { success: false, error: { code: 'SERVICE_UNAVAILABLE', retryable: true } })
  }
})

test('연결 실패와 시간 초과는 LOCAL_NETWORK_UNAVAILABLE(재시도 가능)이고 오류 원문은 로그에 남지 않는다', async () => {
  const logs = fileLog()
  try {
    const timeout = Object.assign(new Error('timeout at https://secret.example/?token=ZZZ'), { name: 'TimeoutError' })
    for (const failure of [timeout, new TypeError('fetch failed: https://secret.example/?token=ZZZ')]) {
      const api = new AuthApiClient('http://127.0.0.1:8080', async () => { throw failure })
      assert.deepEqual(await api.refresh(REFRESH), { success: false, error: { code: 'LOCAL_NETWORK_UNAVAILABLE', retryable: true } })
      assert.deepEqual(await api.logout(ACCESS), { success: false, error: { code: 'LOCAL_NETWORK_UNAVAILABLE', retryable: true } })
    }
    const text = logs.read()
    assert.match(text, /"errorClass":"timeout"/)
    assert.match(text, /"errorClass":"network"/)
    assert.doesNotMatch(text, /secret\.example|ZZZ/)
  } finally { logs.done() }
})

test('성공·실패 어느 경로에서도 토큰·refreshToken 값이 로그에 남지 않는다', async () => {
  const logs = fileLog()
  try {
    const ok = new AuthApiClient('http://127.0.0.1:8080', async () => json(pair()))
    await ok.refresh(REFRESH)
    await ok.me(ACCESS)
    const bad = new AuthApiClient('http://127.0.0.1:8080', async () => json({ data: { accessToken: 'leak-EEE', refreshToken: 'leak-FFF', accessTokenExpiresAt: 'bad' } }))
    await bad.refresh(REFRESH)
    const rejected = new AuthApiClient('http://127.0.0.1:8080', async () => json({ code: 'AUTH_TOKEN_REUSE_DETECTED', retryable: false }, 401))
    await rejected.refresh(REFRESH)
    await rejected.logout(ACCESS)
    const text = logs.read()
    assert.match(text, /api\.request\.fail/)
    assert.doesNotMatch(text, /secret-AAA|secret-BBB|new-access|new-refresh|leak-EEE|leak-FFF|Bearer/)
  } finally { logs.done() }
})

test('거절 응답(4xx)은 WARN, 서버 장애(5xx)·형식 오류는 ERROR로 남긴다', async () => {
  const logs = fileLog()
  try {
    await new AuthApiClient('http://127.0.0.1:8080', async () => json({ code: 'AUTH_REFRESH_TOKEN_INVALID', retryable: false }, 401)).refresh(REFRESH)
    await new AuthApiClient('http://127.0.0.1:8080', async () => new Response('', { status: 503 })).refresh(REFRESH)
    await new AuthApiClient('http://127.0.0.1:8080', async () => json({ data: {} })).refresh(REFRESH)
    const levels = logs.read().trim().split('\n').map((line) => JSON.parse(line)).filter((line) => line.event === 'api.request.fail').map((line) => line.level)
    assert.deepEqual(levels, ['WARN', 'ERROR', 'ERROR'])
  } finally { logs.done() }
})

test('204를 기대한 요청은 본문 없이 성공하고, 200을 기대한 조회의 204는 parse(null)로 판단한다', async () => {
  const api = new AuthApiClient('http://127.0.0.1:8080', async () => new Response(null, { status: 204 }))
  assert.deepEqual(await api.deleteAccount(ACCESS), { success: true, data: { deleted: true } })
  assert.deepEqual(await api.call('/api/v1/sessions/active', 'GET', 200, (value) => (value === null ? { none: true } : null)), { success: true, data: { none: true } })
  assert.deepEqual(await api.refresh(REFRESH), { success: false, error: { code: 'INVALID_RESPONSE', retryable: false } })
})

test('shapeOf는 토큰 같은 값을 길이로만 바꾸고 이상한 키 이름은 가린다', () => {
  const shape = shapeOf({ accessToken: 'secret-token-value', 'weird key=!': 'x', clarityStatus: 'NEEDS_QUESTION', list: [1, 2], nested: { a: 1 }, none: null })
  assert.doesNotMatch(shape, /secret-token-value/)
  assert.equal(shape, 'accessToken:str(18) key?:str(1) clarityStatus=NEEDS_QUESTION list[2] nested{1} none=null')
  assert.equal(shapeOf('plain'), 'string')
  assert.equal(shapeOf(null), 'null')
  assert.equal(shapeOf([1, 2, 3]), 'array[3]')
})

test('서버 Date 헤더로 시계 차이를 구하고 2초 안의 오차는 무시한다', async () => {
  const ahead = new Date(Date.now() + 120_000).toUTCString()
  const api = new AuthApiClient('http://127.0.0.1:8080', async () => new Response(JSON.stringify({ data: { ok: true } }), { status: 200, headers: { date: ahead } }))
  assert.equal(api.clockOffsetMs(), 0, '응답 전에는 보정하지 않는다')
  await api.call('/api/v1/users/me', 'GET', 200, (value) => value, undefined, ACCESS)
  assert.ok(Math.abs(api.clockOffsetMs() - 120_000) < 2_000)
  const close = new AuthApiClient('http://127.0.0.1:8080', async () => new Response(JSON.stringify({ data: { ok: true } }), { status: 200, headers: { date: new Date().toUTCString() } }))
  await close.call('/api/v1/users/me', 'GET', 200, (value) => value, undefined, ACCESS)
  assert.equal(close.clockOffsetMs(), 0)
})
