// node --test --experimental-strip-types tests/renderer/goal-clarify-state.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildClarifyRequest, nextClarificationSessionId } from '../../shared/lib/goal-clarify-state.ts'

const a1 = { question: 'Q1', answer: 'A1' }
const a2 = { question: 'Q2', answer: 'A2' }

test('첫 턴은 남은 세션 ID를 보내지 않고 conversationTurn 0, 앞뒤 공백 제거', () => {
  const request = buildClarifyRequest('  보고서 쓰기  ', [], 'stale-id')
  assert.deepEqual(request, { goalText: '보고서 쓰기', conversationTurn: 0, previousAnswers: [] })
  assert.equal('clarificationSessionId' in request, false)
})

test('1·2턴은 세션 ID가 있으면 보내고 없으면 뺀다', () => {
  for (const answers of [[a1], [a1, a2]]) {
    const withId = buildClarifyRequest('목표', answers, 'sid')
    assert.equal(withId.conversationTurn, answers.length)
    assert.equal(withId.clarificationSessionId, 'sid')
    const without = buildClarifyRequest('목표', answers, null)
    assert.equal(without.conversationTurn, answers.length)
    assert.equal('clarificationSessionId' in without, false)
  }
})

test('INVALID는 응답·현재 ID와 상관없이 세션을 비운다', () => {
  assert.equal(nextClarificationSessionId('INVALID', 'new', 'old'), null)
  assert.equal(nextClarificationSessionId('INVALID', null, 'old'), null)
})

test('그 외 결정은 응답 ID로 바꾸고, 없으면 현재 ID를 유지한다', () => {
  for (const decision of ['AMBIGUOUS', 'UNKNOWN_TERM', 'MULTI_GOAL', 'CLEAR'] as const) {
    assert.equal(nextClarificationSessionId(decision, 'new', 'old'), 'new')
    assert.equal(nextClarificationSessionId(decision, null, 'old'), 'old')
    assert.equal(nextClarificationSessionId(decision, null, null), null)
  }
})
