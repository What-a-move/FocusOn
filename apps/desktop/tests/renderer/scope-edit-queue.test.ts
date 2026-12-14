// node --test --experimental-strip-types tests/renderer/scope-edit-queue.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ScopeEdits, ScopeEditQueue, addOp, removeOp } from '../../features/session/scope-edit-queue.ts'

const base = { mainTopic: 'm', purpose: 'p', coreTopics: ['a', 'b'], supportingTopics: [], expectedActivities: [] }
const gate = () => { let go!: (ok: boolean) => void; const p = new Promise<boolean>((r) => { go = r }); return { p, go } }

test('추가·삭제는 서버 응답 전에 화면 값에 반영된다', async () => {
  const g = gate(); const sent: unknown[] = []
  const q = new ScopeEditQueue(base, async (p) => { sent.push(p); return (await g.p) ? { success: true, data: {} } : { success: false, error: { code: 'VALIDATION_ERROR' } } })
  assert.ok(q.enqueue(addOp('coreTopics', 'c')))
  assert.deepEqual(q.view().coreTopics, ['a', 'b', 'c'])
  assert.ok(q.enqueue(removeOp('coreTopics', 'a')))
  assert.deepEqual(q.view().coreTopics, ['b', 'c'])
  assert.equal(sent.length, 1) // 두 번째는 첫 응답을 기다린다
  g.go(true); await new Promise((r) => setTimeout(r, 0))
  assert.equal(sent.length, 2); assert.deepEqual((sent[1] as typeof base).coreTopics, ['b', 'c']); assert.ok(q.idle)
})

test('실패한 변경만 되돌리고 뒤 변경은 확정본 위에서 이어진다', async () => {
  let n = 0; const fails: string[] = []; const sent: typeof base[] = []
  const q = new ScopeEditQueue(base, async (p) => { sent.push(p); return ++n === 1 ? { success: false, error: { code: 'VALIDATION_ERROR' } } : { success: true, data: {} } })
  q.listener = { view: () => {}, fail: (e) => fails.push(e.code) }
  q.enqueue(addOp('coreTopics', 'bad')); q.enqueue(addOp('supportingTopics', 's'))
  await new Promise((r) => setTimeout(r, 0))
  assert.deepEqual(fails, ['VALIDATION_ERROR'])
  assert.deepEqual(q.view().coreTopics, ['a', 'b']); assert.deepEqual(q.view().supportingTopics, ['s'])
  assert.deepEqual(sent[1].coreTopics, ['a', 'b']) // 실패한 'bad'가 서버로 새어 나가지 않는다
})

test('중복·5개 초과는 보내지 않는다', () => {
  const q = new ScopeEditQueue({ ...base, coreTopics: ['1', '2', '3', '4', '5'] }, async () => ({ success: true, data: {} }))
  assert.equal(q.enqueue(addOp('coreTopics', '6')), false)
  assert.equal(q.enqueue(addOp('coreTopics', ' 1 ')), false)
})

test('send가 던져도 되돌리고 줄은 계속된다', async () => {
  const q = new ScopeEditQueue(base, async () => { throw new Error('x') })
  const fails: string[] = []; q.listener = { view: () => {}, fail: (e) => fails.push(e.code) }
  q.enqueue(addOp('coreTopics', 'c')); await new Promise((r) => setTimeout(r, 0))
  assert.deepEqual(fails, ['LOCAL_APP_ERROR']); assert.deepEqual(q.view().coreTopics, ['a', 'b']); assert.ok(q.idle)
})

test('저장소 기록(saved)은 서버가 받은 값만, 실패한 값은 쓰지 않는다', async () => {
  const saved: string[][] = []; let n = 0
  const edits = new ScopeEdits({ view: () => {}, saved: (_, p) => saved.push(p.coreTopics) })
  const q = edits.queueFor('g', base, async () => ++n === 1 ? { success: true, data: {} } : { success: false, error: { code: 'VALIDATION_ERROR' } })
  q.enqueue(addOp('coreTopics', 'ok')); q.enqueue(addOp('coreTopics', 'bad'))
  await edits.settled()
  assert.deepEqual(saved, [['a', 'b', 'ok']]); assert.equal(edits.failure?.code, 'VALIDATION_ERROR')
})

test('settled는 보내는 중인 저장이 끝날 때까지 기다린다', async () => {
  const g = gate(); const edits = new ScopeEdits({ view: () => {}, saved: () => {} })
  edits.queueFor('g', base, async () => { await g.p; return { success: true, data: {} } }).enqueue(addOp('coreTopics', 'c'))
  let done = false; void edits.settled().then(() => { done = true })
  await new Promise((r) => setTimeout(r, 5)); assert.equal(done, false); assert.ok(edits.busy)
  g.go(true); await new Promise((r) => setTimeout(r, 5)); assert.equal(done, true)
})

test('dispose하면 안 보낸 변경은 버리고 저장소에 쓰지 않는다', async () => {
  const g = gate(); const sent: unknown[] = []; const saved: unknown[] = []
  const edits = new ScopeEdits({ view: () => {}, saved: (_, p) => saved.push(p) })
  const q = edits.queueFor('g', base, async (p) => { sent.push(p); await g.p; return { success: true, data: {} } })
  q.enqueue(addOp('coreTopics', 'c')); q.enqueue(addOp('coreTopics', 'd'))
  edits.dispose(); g.go(true); await edits.settled()
  assert.equal(sent.length, 1); assert.equal(saved.length, 0)
})

test('settled를 기다리는 사이 dispose되면 disposed로 알 수 있고 revive하면 풀린다', async () => {
  const g = gate(); const edits = new ScopeEdits({ view: () => {}, saved: () => {} })
  edits.queueFor('g', base, async () => { await g.p; return { success: true, data: {} } }).enqueue(addOp('coreTopics', 'c'))
  const waited = edits.settled().then(() => edits.disposed)
  edits.dispose(); g.go(true)
  assert.equal(await waited, true)
  edits.revive(); assert.equal(edits.disposed, false)
})
