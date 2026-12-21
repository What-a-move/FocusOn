const assert = require('node:assert/strict')
const { test } = require('node:test')
const { createReadKeepAliveFetch } = require('../../dist-electron/main/read-keepalive-fetch.cjs')

test('API reads share a dispatcher and writes retain the original request options', async (t) => {
  const response = new Response()
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => response)
  const request = createReadKeepAliveFetch()
  const url = 'https://example.test'
  const readOptions = {
    method: 'GET',
    redirect: 'manual',
    signal: new AbortController().signal,
    headers: { 'X-Trace-Id': 'test' },
  }

  assert.equal(await request(url, readOptions), response)
  await request(url, { method: 'GET' })
  const [first, second] = fetchMock.mock.calls.map(call => call.arguments[1])
  const { dispatcher, ...unchanged } = first
  assert.ok(dispatcher)
  assert.equal(second.dispatcher, dispatcher)
  assert.deepEqual(unchanged, readOptions)
  assert.equal(fetchMock.mock.calls[0].arguments[0], url)

  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const options = { method, body: '{}', headers: { 'Content-Type': 'application/json' } }
    await request(url, options)
    assert.equal(fetchMock.mock.calls.at(-1).arguments[1], options)
  }
})
