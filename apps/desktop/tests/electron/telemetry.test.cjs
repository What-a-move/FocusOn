const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const Module = require('node:module')
const path = require('node:path')
const test = require('node:test')
const { Telemetry } = require('../../dist-electron/main/telemetry.cjs')
const { cleanTelemetryProps, TELEMETRY_CHANNELS } = require('../../dist-electron/shared/telemetry-contract.cjs')

function make(options = {}) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fo-tel-')), 'telemetry.json')
  const calls = []
  const fakeFetch = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: options.ok !== false } }
  const make2 = () => new Telemetry({ file, apiKey: options.apiKey === undefined ? 'phc_test' : options.apiKey, host: options.host ?? 'https://us.i.posthog.com', appVersion: '0.2.0', osVersion: '15.1', fetch: options.fetch ?? fakeFetch, flushDelayMs: options.flushDelayMs ?? 1 })
  return { file, calls, telemetry: make2(), reopen: make2 }
}

test('선택 전에는 보내지 않고 기기에만 쌓는다', async () => {
  const { telemetry, calls, file } = make()
  telemetry.track('app_first_launch')
  await telemetry.flush()
  assert.equal(calls.length, 0)
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).queue.length, 1)
})

test('켜면 쌓인 것을 보내고 개인 값 없이 공통 속성만 붙는다', async () => {
  const { telemetry, calls } = make()
  telemetry.track('focus_start_latency', { ms: 420, title: '비밀 제목', url: 'https://x.test/a' })
  telemetry.setEnabled(true)
  await telemetry.flush()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://us.i.posthog.com/batch/')
  const [item] = calls[0].body.batch
  assert.deepEqual(Object.keys(item.properties).sort(), ['$process_person_profile', 'appVersion', 'distinct_id', 'ms', 'osVersion'])
  assert.equal(JSON.stringify(calls[0].body).includes('비밀'), false)
  assert.equal(JSON.stringify(calls[0].body).includes('x.test'), false)
})

test('끄면 쌓인 이벤트를 지우고 재실행 후에도 보내지 않는다', async () => {
  const { telemetry, calls, file, reopen } = make()
  telemetry.track('login_done')
  telemetry.setEnabled(false)
  telemetry.track('login_done')
  await telemetry.flush()
  assert.equal(calls.length, 0)
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).queue.length, 0)
  const again = reopen()
  assert.equal(again.getState().choice, 'off')
  again.track('login_done')
  await again.flush()
  assert.equal(calls.length, 0)
})

test('끄면 전송 중인 요청을 취소하고 늦은 응답이 새 큐를 건드리지 않는다', async () => {
  let firstSignal
  let finishFirst
  const sent = []
  const { telemetry, file } = make({
    flushDelayMs: 60_000,
    fetch: async (_url, init) => {
      sent.push(JSON.parse(init.body).batch.map((item) => item.event))
      if (sent.length === 1) {
        firstSignal = init.signal
        return new Promise((resolve) => { finishFirst = resolve })
      }
      return { ok: true }
    },
  })
  telemetry.setEnabled(true)
  telemetry.track('login_done')
  const oldFlush = telemetry.flush()
  telemetry.setEnabled(false)
  assert.equal(firstSignal.aborted, true)
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).queue, [])

  telemetry.setEnabled(true)
  telemetry.track('permissions_done')
  finishFirst({ ok: true })
  await oldFlush
  await telemetry.flush()
  assert.deepEqual(sent, [['login_done'], ['permissions_done']])
  telemetry.dispose()
})

test('렌더러의 전송 끄기만 받아들이고 전송 켜기는 거절한다', () => {
  const handlers = new Map()
  const load = Module._load
  Module._load = function (request, parent, main) {
    if (request === 'electron') return { ipcMain: { on: () => {}, handle: (channel, handler) => handlers.set(channel, handler) } }
    return load.call(this, request, parent, main)
  }
  try {
    const { registerTelemetryIpc } = require('../../dist-electron/main/telemetry-ipc.cjs')
    const frame = { url: 'app://focuson/' }
    const contents = { mainFrame: frame }
    const window = { webContents: contents, isDestroyed: () => false }
    const choices = []
    registerTelemetryIpc(() => window, frame.url, {
      setEnabled: (enabled) => { choices.push(enabled); return { choice: 'off' } },
    })

    const setEnabled = handlers.get(TELEMETRY_CHANNELS.setEnabled)
    const event = { sender: contents, senderFrame: frame }
    assert.equal(setEnabled(event, true).success, false)
    assert.equal(setEnabled(event, false).success, true)
    assert.deepEqual(choices, [false])
  } finally {
    Module._load = load
  }
})

test('현재 문구 버전의 서버 동의 기록이 없는 이전 켜짐 상태는 복원하지 않는다', async () => {
  for (const consentVersion of [undefined, '2026-12-05']) {
    const { calls, file, reopen } = make()
    fs.writeFileSync(file, JSON.stringify({ choice: 'on', consentVersion, queue: [{ event: 'login_done' }] }))

    const telemetry = reopen()
    assert.equal(telemetry.getState().choice, 'off')
    await telemetry.flush()
    assert.deepEqual(calls, [])
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).queue, [])
  }
})

test('전송 중 대기열 상한을 넘길 때 응답은 실제 보낸 항목만 지운다', async () => {
  let finish
  const { telemetry, file } = make({
    flushDelayMs: 60_000,
    fetch: () => new Promise((resolve) => { finish = resolve }),
  })
  telemetry.setEnabled(true)
  for (let ms = 0; ms < 200; ms++) telemetry.track('focus_start_latency', { ms })
  const sent = telemetry.flush()
  telemetry.track('focus_start_latency', { ms: 200 })
  finish({ ok: true })
  await sent

  const remaining = JSON.parse(fs.readFileSync(file, 'utf8')).queue
  assert.equal(remaining.length, 151)
  assert.equal(remaining[0].properties.ms, 50)
  assert.equal(remaining.at(-1).properties.ms, 200)
  telemetry.dispose()
})

test('허용 목록 밖 이벤트·형식이 틀린 속성·키 없음·http 주소는 보내지 않는다', async () => {
  assert.equal(cleanTelemetryProps('focus_start_latency', { ms: -1 }), null)
  assert.equal(cleanTelemetryProps('focus_start_latency', {}), null)
  assert.equal(cleanTelemetryProps('renderer_error', { code: 'has space' }), null)
  assert.deepEqual(cleanTelemetryProps('renderer_error', { code: 'EXTENSION_PATH_COPY_FAILED', extra: 1 }), { code: 'EXTENSION_PATH_COPY_FAILED' })
  for (const options of [{ apiKey: null }, { host: 'http://us.i.posthog.com' }]) {
    const { telemetry, calls } = make(options)
    telemetry.setEnabled(true)
    telemetry.track('login_done'); telemetry.track('not_allowed')
    await telemetry.flush()
    assert.equal(calls.length, 0)
  }
  const { telemetry, calls } = make()
  telemetry.setEnabled(true)
  telemetry.track('not_allowed')
  await telemetry.flush()
  assert.equal(calls.length, 0)
})

test('프로토타입 이름 키는 던지지 않고 허용 키만 남긴다', () => {
  for (const key of ['__proto__', 'constructor', 'toString']) {
    const props = JSON.parse(`{"${key}":"x"}`)
    assert.deepEqual(cleanTelemetryProps('renderer_error', { code: 'LOCAL_APP_ERROR', ...props }), { code: 'LOCAL_APP_ERROR' })
    assert.equal(cleanTelemetryProps('login_done', props)?.[key] === 'x', false)
  }
  assert.deepEqual(cleanTelemetryProps('login_done', {}), {})
})

test('전송 실패 시 큐를 유지하고 다음에 다시 보낸다, 재실행해도 선택이 남는다', async () => {
  const failing = make({ ok: false })
  failing.telemetry.setEnabled(true)
  failing.telemetry.track('login_done')
  await failing.telemetry.flush()
  assert.equal(JSON.parse(fs.readFileSync(failing.file, 'utf8')).queue.length, 1)
  const again = failing.reopen()
  assert.equal(again.getState().choice, 'on')
  again.dispose(); failing.telemetry.dispose()
})

test('이전 실행에서 남은 큐는 동의한 사용자면 시작할 때 다시 보낸다', async () => {
  const { telemetry, calls, reopen } = make()
  telemetry.setEnabled(true)
  telemetry.track('login_done')
  telemetry.dispose()
  const again = reopen()
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(calls.length >= 1, true)
  again.dispose()
})

test('전송이 실패하면 지수 백오프로 최대 3번 다시 보낸다', async () => {
  let attempts = 0
  const { telemetry } = make({ fetch: async () => { attempts += 1; return { ok: false } }, flushDelayMs: 2 })
  telemetry.setEnabled(true)
  telemetry.track('login_done')
  await new Promise((resolve) => setTimeout(resolve, 150))
  assert.equal(attempts, 4, '처음 1번 + 재시도 3번')
  telemetry.dispose()
})

test('로그아웃하면 선택·큐를 비우고, 서버가 동의를 확인한 로그인에서만 다시 켠다', async () => {
  const { telemetry, file } = make()
  telemetry.setEnabled(true)
  telemetry.track('login_done')
  const before = JSON.parse(fs.readFileSync(file, 'utf8')).distinctId
  assert.equal(telemetry.resetOnSignOut().choice, 'undecided')
  const after = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(after.queue.length, 0)
  assert.notEqual(after.distinctId, before)
  assert.equal(telemetry.restoreLapsedConsent().choice, 'on')
  telemetry.dispose()
})

test('동의 문서 버전이 올라 꺼진 기기는 다시 켜지만 직접 끈 선택은 유지한다', () => {
  const { telemetry, file, reopen } = make()
  telemetry.setEnabled(true)
  const stored = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...stored, consentVersion: 'old-version' }))
  const lapsed = reopen()
  assert.equal(lapsed.getState().choice, 'off')
  assert.equal(lapsed.restoreLapsedConsent().choice, 'on')
  lapsed.setEnabled(false)
  assert.equal(lapsed.restoreLapsedConsent().choice, 'off')
  lapsed.dispose()
})

test('종료 직전 flush는 제한 시간 안에 끝난다', async () => {
  const { telemetry } = make({ fetch: () => new Promise(() => {}) })
  telemetry.setEnabled(true)
  telemetry.track('login_done')
  const startedAt = Date.now()
  await telemetry.flushBeforeQuit(50)
  assert.ok(Date.now() - startedAt < 500)
})
