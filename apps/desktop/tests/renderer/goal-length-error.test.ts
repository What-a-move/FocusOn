// node --test --experimental-strip-types tests/renderer/goal-length-error.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { errorText } from '../../shared/lib/error-text.ts'

test('서버가 목표 길이를 거부하면 상한 숫자를 단정하지 않고 줄여 달라고 안내한다', () => {
  const text = errorText({ code: 'GOAL_TEXT_INVALID' })
  assert.match(text, /줄여/)
  assert.doesNotMatch(text, /\d/)
})
