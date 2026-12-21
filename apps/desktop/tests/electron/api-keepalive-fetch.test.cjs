const assert = require('node:assert/strict')
const { test } = require('node:test')
const { createApiKeepAliveFetch } = require('../../dist-electron/main/api-keepalive-fetch.cjs')

test('API reads and writes share one dispatcher and keep the original request options', async (t) => {
  const response = new Response()
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => response)
  const request = createApiKeepAliveFetch()
  const url = 'https://example.test'
  const signal = new AbortController().signal
  const headers = { 'X-Trace-Id': 'test', 'Content-Type': 'application/json' }

  assert.equal(await request(url, { method: 'GET', redirect: 'manual', signal, headers }), response)
  let dispatcher
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
    const options = { method, redirect: 'manual', signal, headers, ...(method === 'GET' ? {} : { body: '{}' }) }
    await request(url, options)
    const [target, sent] = fetchMock.mock.calls.at(-1).arguments
    const { dispatcher: used, ...unchanged } = sent
    assert.equal(target, url)
    assert.ok(used)
    dispatcher ??= used
    assert.equal(used, dispatcher)
    assert.deepEqual(unchanged, options)
  }
})

test('a write on a socket the server closed fails once and is never resent', async () => {
  const net = require('node:net')
  let received = 0
  const server = net.createServer((socket) => {
    socket.once('data', () => { received += 1; socket.destroy() })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { Agent } = require('undici')
  const agent = new Agent({ keepAliveTimeout: 12_000 })
  await assert.rejects(fetch(`http://127.0.0.1:${server.address().port}/`, { method: 'POST', body: '{}', dispatcher: agent }))
  assert.equal(received, 1)
  await agent.close()
  await new Promise((resolve) => server.close(resolve))
})
