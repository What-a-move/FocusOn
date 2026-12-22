import assert from 'node:assert/strict'
import test from 'node:test'
import { canReveal } from '../../features/report/report-reveal.ts'

test('요약과 흐름이 모두 준비되고 최소 시간이 지나야 리포트를 연다', () => {
  assert.equal(canReveal(true, true, 'hold'), false)
  assert.equal(canReveal(true, false, 'open'), false)
  assert.equal(canReveal(true, true, 'open'), true)
})

test('흐름이 늦으면 요약만으로 열고, 요약이 없으면 계속 기다린다', () => {
  assert.equal(canReveal(true, false, 'late'), true)
  assert.equal(canReveal(false, true, 'late'), false)
})
