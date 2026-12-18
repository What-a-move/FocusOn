// node --test --experimental-strip-types tests/renderer/body-gate.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BODY_MIN_MS, createBodyGate, type BodyGateStats } from '../../shared/lib/body-gate.ts'

// 손으로 돌리는 시계: tick(ms)만큼 흐르며 그 사이 예약된 일을 시각 순서대로 실행한다. frame은 다음 tick 0ms에 실행된다.
function setup(minMs = BODY_MIN_MS) {
  let t = 0
  type Job = { at: number; run: () => void; id: number }
  let jobs: Job[] = []
  let next = 1
  const timers = {
    now: () => t,
    delay: (run: () => void, ms: number) => { const id = next++; jobs.push({ at: t + ms, run, id }); return id },
    cancel: (id: unknown) => { jobs = jobs.filter((job) => job.id !== id) },
    frame: (run: () => void) => { const id = next++; jobs.push({ at: t + 16, run, id }); return () => { jobs = jobs.filter((job) => job.id !== id) } },
  }
  const opened: BodyGateStats[] = []
  const gate = createBodyGate((stats) => opened.push(stats), minMs, timers)
  const tick = (ms: number) => {
    const end = t + ms
    for (;;) {
      const due = jobs.filter((job) => job.at <= end).sort((a, b) => a.at - b.at)[0]
      if (!due) break
      jobs = jobs.filter((job) => job !== due)
      t = Math.max(t, due.at)
      due.run()
    }
    t = end
  }
  return { gate, opened, tick, at: () => t }
}

test('빨리 준비돼도 최소 표시 시간 전에는 열지 않고, 그 시간에 한 번 연다', () => {
  const { gate, opened, tick } = setup()
  const release = gate.hold(); gate.start()
  tick(100); release(); tick(BODY_MIN_MS - 110)
  assert.equal(opened.length, 0)
  tick(10)
  assert.equal(opened.length, 1); assert.equal(opened[0].openMs, BODY_MIN_MS); assert.equal(opened[0].failed, false)
})

test('준비가 최소 시간보다 늦으면 준비된 바로 다음 프레임에 열고 더 기다리지 않는다', () => {
  const { gate, opened, tick, at } = setup()
  const release = gate.hold(); gate.start()
  tick(1500); assert.equal(opened.length, 0)
  release(); tick(15); assert.equal(opened.length, 0)
  tick(1)
  assert.equal(opened.length, 1); assert.ok(at() - 1500 <= 16)
})

test('열리기 전에 다른 일이 hold를 걸면 그 일이 끝날 때까지 열지 않는다', () => {
  const { gate, opened, tick } = setup()
  const first = gate.hold(); gate.start(); first()
  tick(BODY_MIN_MS / 2)
  const second = gate.hold()
  tick(2000); assert.equal(opened.length, 0)
  second(); tick(16)
  assert.equal(opened.length, 1)
})

test('같은 커밋에서 한 hold가 풀리고 다음 hold가 걸리면 열리지 않는다', () => {
  const { gate, opened, tick } = setup()
  const first = gate.hold(); gate.start(); tick(BODY_MIN_MS + 100)
  first(); const second = gate.hold()
  tick(100); assert.equal(opened.length, 0)
  second(); tick(16); assert.equal(opened.length, 1)
})

test('오류는 준비도 최소 시간도 기다리지 않고 바로 연다', () => {
  const { gate, opened, tick } = setup()
  gate.hold(); gate.start(); tick(50)
  gate.fail()
  assert.equal(opened.length, 1); assert.equal(opened[0].failed, true)
})

test('한 번 열면 다시 닫히거나 두 번 열리지 않는다', () => {
  const { gate, opened, tick } = setup()
  gate.start(); tick(BODY_MIN_MS); assert.equal(opened.length, 1)
  const release = gate.hold(); release(); gate.fail(); tick(5000)
  assert.equal(opened.length, 1)
})

test('해제한 뒤 dispose하면 아무것도 열리지 않는다', () => {
  const { gate, opened, tick } = setup()
  gate.start(); gate.dispose(); tick(5000)
  assert.equal(opened.length, 0)
})

test('dispose 뒤 다시 start해도(Strict Mode 재실행) 최소 시간 뒤 열린다', () => {
  const { gate, opened, tick } = setup()
  gate.start(); gate.dispose(); gate.start()
  tick(BODY_MIN_MS + 20)
  assert.equal(opened.length, 1)
})
