import assert from 'node:assert/strict'
import test from 'node:test'
import { parseDemoConnection } from '../shared/lib/demo-connection.ts'

const nonce = 'a'.repeat(32)
const fragment = `#port=12000&nonce=${nonce}`

test('연결 코드와 기존 연결 기기 ID 중 한 가지로만 시작한다', () => {
  assert.deepEqual(parseDemoConnection(`${fragment}&code=ABC-123`), { port: '12000', nonce, code: 'ABC-123' })
  assert.deepEqual(parseDemoConnection(`${fragment}&deviceId=20`), { port: '12000', nonce, deviceId: '20' })
  assert.equal(parseDemoConnection(`${fragment}&code=ABC-123&deviceId=20`), null)
  assert.equal(parseDemoConnection('#port=22&nonce=bad&code=ABC-123'), null)
  assert.equal(parseDemoConnection(`#port=65536&nonce=${nonce}&code=ABC-123`), null)
})
