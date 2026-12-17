const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { Telemetry } = require('../../dist-electron/main/telemetry.cjs')
const { cleanTelemetryProps } = require('../../dist-electron/shared/telemetry-contract.cjs')

function make(options = {}) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fo-tel-')), 'telemetry.json')
  const calls = []
  const fakeFetch = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: options.ok !== false } }
  const make2 = () => new Telemetry({ file, apiKey: options.apiKey === undefined ? 'phc_test' : options.apiKey, host: options.host ?? 'https://us.i.posthog.com', appVersion: '0.2.0', osVersion: '15.1', fetch: fakeFetch, flushDelayMs: 1 })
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

test('끄면 쌓인 이벤트를 지우고 이후 이벤트도 버린다', async () => {
  const { telemetry, calls, file } = make()
  telemetry.track('login_done')
  telemetry.setEnabled(false)
  telemetry.track('login_done')
  await telemetry.flush()
  assert.equal(calls.length, 0)
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).queue.length, 0)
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
