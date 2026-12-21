// node --test --experimental-strip-types tests/renderer/pick-blank.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pickBlank } from '../../features/goal/pick-blank.ts'

const base = { view: 'pick', first: false, settled: true, showShell: false, noGoalsOnServer: false } as const

test('첫 조회가 250ms 안이면 비워 둔다', () => assert.equal(pickBlank({ ...base, first: true, settled: false }), true))
test('첫 조회가 250ms를 넘기면 셸을 보인다', () => assert.equal(pickBlank({ ...base, first: true, settled: false, showShell: true }), false))
test('0개로 확인되면 작성 화면으로 넘어갈 때까지 비워 둔다', () => assert.equal(pickBlank({ ...base, noGoalsOnServer: true }), true))
test('조회 실패 뒤 다시 시도할 때는 비우지 않는다', () => assert.equal(pickBlank({ ...base, first: true }), false))
test('할 일이 있거나 끝낸 할 일 화면이면 비우지 않는다', () => {
  assert.equal(pickBlank(base), false)
  assert.equal(pickBlank({ ...base, view: 'finished', first: true, settled: false, noGoalsOnServer: true }), false)
})
