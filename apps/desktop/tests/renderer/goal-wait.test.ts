// node --test --experimental-strip-types tests/renderer/goal-wait.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { goalWait } from '../../shared/lib/goal-wait.ts'

const split = { goal: 'a', caption: '나눈 할 일', candidates: ['a', 'b', 'c'] }

test('확인 대기는 적은 문장 하나를 지금 줄로 보인다', () => {
  assert.deepEqual(goalWait('clarify', '  보고서 쓰기 ', null, 0), { caption: '적은 할 일', items: ['보고서 쓰기'], done: 0 })
})

test('여러 개 저장은 몇 번째인지 머리글에 쓰고 끝난 수를 done으로 준다', () => {
  assert.deepEqual(goalWait('save', '', split, 1), { caption: '나눈 할 일 · 2 / 3', items: ['a', 'b', 'c'], done: 1 })
  assert.equal(goalWait('save', '', split, 3).caption, '나눈 할 일 · 3 / 3')
})

test('하나 저장은 번호 없이 확인 문구만 쓴다', () => {
  assert.deepEqual(goalWait('save', '', { goal: '글쓰기', caption: '확인한 목표' }, 0), { caption: '확인한 목표', items: ['글쓰기'], done: 0 })
})
