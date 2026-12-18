// node --test --experimental-strip-types tests/renderer/telemetry-api.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { telemetryApi } from '../../shared/api/telemetry-api.ts'

const win = globalThis as unknown as { window?: unknown }

test('setEnabled(false)는 Main으로 전달된다', async () => {
  const calls: boolean[] = []
  win.window = { focusOn: { telemetry: { setEnabled: async (v: boolean) => { calls.push(v); return { success: true, data: {} } } } } }
  assert.equal((await telemetryApi.setEnabled(false)).success, true)
  assert.deepEqual(calls, [false])
})

test('IPC가 던져도 삼키고 실패 결과만 돌려준다(계정 삭제 흐름을 막지 않는다)', async () => {
  win.window = { focusOn: { telemetry: { setEnabled: async () => { throw new Error('x') } } } }
  assert.equal((await telemetryApi.setEnabled(false)).success, false)
  win.window = undefined
  assert.equal((await telemetryApi.setEnabled(false)).success, false)
})
