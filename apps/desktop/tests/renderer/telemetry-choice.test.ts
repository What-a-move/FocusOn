// node --test --experimental-strip-types tests/renderer/telemetry-choice.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { enableTelemetryAfterConsent } from '../../shared/lib/telemetry-choice.ts'

test('동의를 마치면 setEnabled(true)를 한 번 호출한다', async () => {
  const calls: boolean[] = []
  assert.equal(await enableTelemetryAfterConsent({ setEnabled: async (e) => { calls.push(e); return { success: true } } }), true)
  assert.deepEqual(calls, [true])
})

test('저장에 실패하거나 던져도 false만 돌려주고 진행을 막지 않는다', async () => {
  assert.equal(await enableTelemetryAfterConsent({ setEnabled: async () => ({ success: false }) }), false)
  assert.equal(await enableTelemetryAfterConsent({ setEnabled: async () => { throw new Error('ipc') } }), false)
})
