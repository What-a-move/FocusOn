const assert = require('node:assert/strict')
const test = require('node:test')
const { connectDemoChrome } = require('../../dist-electron/main/demo-chrome.cjs')

test('Chrome 브리지는 올바른 임시 난수와 기기 ID가 돌아올 때만 연결을 확인한다', async () => {
  const linked = await connectDemoChrome({ code: 'ABC-123' }, async (target) => {
    const url = new URL(target)
    const fragment = new URLSearchParams(url.hash.slice(1))
    const endpoint = `http://127.0.0.1:${fragment.get('port')}/focuson-demo`
    assert.equal(url.protocol, 'chrome-extension:')
    assert.equal(url.search, '')
    assert.equal(fragment.get('code'), 'ABC-123')
    assert.equal((await fetch(`${endpoint}/not-the-nonce/4`)).status, 404)
    assert.equal((await fetch(`${endpoint}/${fragment.get('nonce')}/invalid`)).status, 404)
    assert.equal((await fetch(`${endpoint}/${fragment.get('nonce')}/4`)).status, 200)
  })
  assert.equal(linked, '4')
})

test('Chrome이 사이트 접근 확인을 돌려주지 않으면 연결 성공으로 처리하지 않는다', async () => {
  assert.equal(await connectDemoChrome({ deviceId: '4' }, async () => {}, 10), null)
})
