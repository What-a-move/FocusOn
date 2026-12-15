// node --test --experimental-strip-types tests/renderer/skeleton-gate.test.ts
import assert from 'node:assert/strict'
import { test, mock } from 'node:test'
import { createSkeletonGate } from '../../shared/lib/skeleton-gate.ts'

function setup() {
  mock.timers.reset()
  mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const log: boolean[] = []
  const gate = createSkeletonGate((value) => log.push(value), 250, 150, () => Date.now())
  return { log, gate, end: () => { gate.dispose(); mock.timers.reset() } }
}

test('250ms 안에 끝나면 스켈레톤을 한 번도 켜지 않는다', () => {
  const { log, gate, end } = setup()
  gate.set(true); mock.timers.tick(249); gate.set(false); mock.timers.tick(1000)
  assert.deepEqual(log, []); end()
})

test('250ms를 넘기면 켜고, 응답이 바로 와도 표시 후 150ms는 유지한다', () => {
  const { log, gate, end } = setup()
  gate.set(true); mock.timers.tick(250); assert.deepEqual(log, [true])
  mock.timers.tick(20); gate.set(false); mock.timers.tick(129); assert.deepEqual(log, [true])
  mock.timers.tick(1); assert.deepEqual(log, [true, false]); end()
})

test('표시 후 150ms가 지난 뒤 끝나면 추가 대기 없이 끈다', () => {
  const { log, gate, end } = setup()
  gate.set(true); mock.timers.tick(250); mock.timers.tick(400); gate.set(false)
  assert.deepEqual(log, [true, false]); end()
})

test('유지 중에 다시 로딩이 시작되면 끄지 않고 한 묶음으로 잇는다', () => {
  const { log, gate, end } = setup()
  gate.set(true); mock.timers.tick(250); gate.set(false); mock.timers.tick(50); gate.set(true); mock.timers.tick(5000)
  assert.deepEqual(log, [true]); end()
})

test('언마운트하면 대기 중인 타이머를 정리한다', () => {
  const { log, gate, end } = setup()
  gate.set(true); gate.dispose(); mock.timers.tick(1000)
  assert.deepEqual(log, []); end()
})
