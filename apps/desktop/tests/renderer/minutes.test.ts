// node --test --experimental-strip-types tests/renderer/minutes.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { wholeMinutes } from '../../shared/lib/minutes.ts'

test('분은 내림이라 7분 40초는 7분이다(반올림하면 8분이라 말풍선·범례가 갈렸다)', () => {
  assert.equal(wholeMinutes(7 * 60_000 + 40_000), 7)
  assert.equal(wholeMinutes(7 * 60_000), 7)
  assert.equal(wholeMinutes(59_999), 0)
  assert.equal(wholeMinutes(0), 0)
})
