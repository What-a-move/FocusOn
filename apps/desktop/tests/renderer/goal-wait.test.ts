// node --test --experimental-strip-types tests/renderer/goal-wait.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { goalWait } from '../../shared/lib/goal-wait.ts'

test('여러 개 저장은 몇 번째인지 머리글에 쓰고 끝난 수를 done으로 준다', () => {
  assert.deepEqual(goalWait('나눈 할 일', ['a', 'b', 'c'], 1), { caption: '나눈 할 일 · 2 / 3', items: ['a', 'b', 'c'], done: 1 })
  assert.equal(goalWait('나눈 할 일', ['a', 'b', 'c'], 3).caption, '나눈 할 일 · 3 / 3')
})
