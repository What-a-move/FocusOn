// node --test --experimental-strip-types tests/renderer/home-memory.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHomeMemory, forgetOpenGoal, rememberedOpenGoals, type HomeData } from '../../shared/lib/home-memory.ts'

type Snap = Parameters<ReturnType<typeof createHomeMemory>['observe']>[0]
const snap = (revision: number, over: Partial<Snap> = {}): Snap => ({
  revision, status: 'SIGNED_IN', user: { userId: 'a', nickname: 'A' }, onboardingStatus: 'COMPLETED', error: null, ...over,
})
const make = () => createHomeMemory<{ n: number }>()

test('홈 상태를 기억하고 같은 계정의 값만 읽는다', () => {
  const m = make()
  m.observe(snap(1)); m.patch('a', { n: 1 })
  assert.equal(m.auth()?.user?.userId, 'a')
  assert.deepEqual(m.read('a'), { n: 1 })
  assert.equal(m.read('b'), null)
})

test('로그아웃·재인증·오프라인 등 홈이 아닌 상태는 모두 지운다', () => {
  const others: Partial<Snap>[] = [
    { status: 'SIGNED_OUT', user: null }, { status: 'AUTHENTICATING' }, { status: 'OFFLINE' },
    { onboardingStatus: 'INCOMPLETE' }, { status: 'LINK_REQUIRED' },
  ]
  for (const over of others) {
    const m = make()
    m.observe(snap(1)); m.patch('a', { n: 1 })
    m.observe(snap(2, over))
    assert.equal(m.auth(), null)
    assert.equal(m.read('a'), null)
    m.observe(snap(3)) // 다시 홈이 되어도 이전 값은 돌아오지 않는다
    assert.equal(m.read('a'), null)
  }
})

test('계정이 바뀌면 이전 계정 값이 남지 않는다', () => {
  const m = make()
  m.observe(snap(1)); m.patch('a', { n: 1 })
  m.observe(snap(2, { user: { userId: 'b', nickname: 'B' } }))
  assert.equal(m.read('a'), null)
  assert.equal(m.read('b'), null)
  m.patch('a', { n: 9 }) // 이전 계정의 늦은 저장은 버린다
  assert.equal(m.read('b'), null)
})

test('오래된 revision은 무시하고 로그아웃 뒤 늦은 저장은 버린다', () => {
  const m = make()
  m.observe(snap(5)); m.patch('a', { n: 1 })
  m.observe(snap(3, { status: 'SIGNED_OUT', user: null }))
  assert.deepEqual(m.read('a'), { n: 1 })
  m.observe(snap(6, { status: 'SIGNED_OUT', user: null }))
  m.patch('a', { n: 2 })
  assert.equal(m.read('a'), null)
  m.observe(snap(4)) // 로그아웃 뒤 도착한 오래된 홈 상태는 되살리지 않는다
  assert.equal(m.auth(), null)
})

test('기억한 할 일은 같은 계정에서만 읽히고, 지우거나 끝낸 할 일은 빠진다', () => {
  const m = createHomeMemory<HomeData>()
  const openGoals = { items: [{ goalId: '1' }, { goalId: '2' }], nextCursor: null } as unknown as HomeData['openGoals']
  assert.equal(rememberedOpenGoals(m), null)
  m.observe(snap(1)); m.patch('a', { openGoals })
  forgetOpenGoal('1', m)
  assert.deepEqual(rememberedOpenGoals(m)?.items.map((goal) => goal.goalId), ['2'])
  m.observe(snap(2, { user: { userId: 'b', nickname: 'B' } }))
  assert.equal(rememberedOpenGoals(m), null)
})
