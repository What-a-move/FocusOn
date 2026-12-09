const assert = require('node:assert/strict')
const test = require('node:test')
const { createMainWindowRecovery } = require('../../dist-electron/main/main-window-recovery.cjs')

function makeFixture({ url = 'app://focuson/session/', quitting = false, destroyed = false, reloadThrows = false } = {}) {
  let time = 1_000_000
  let reloads = 0
  let homeLoads = 0
  const logs = []
  const recovery = createMainWindowRecovery({
    now: () => time,
    isQuitting: () => quitting,
    isDestroyed: () => destroyed,
    getUrl: () => url,
    reload: () => {
      if (reloadThrows) throw new Error('reload failed')
      reloads += 1
    },
    loadHome: () => { homeLoads += 1 },
    log: (level, state, reason) => logs.push({ level, state, reason }),
  })
  return {
    recovery,
    counts: () => ({ reloads, homeLoads }),
    logs,
    advance: (ms) => { time += ms },
    setUrl: (next) => { url = next },
  }
}

test('Renderer 비정상 종료 시 현재 페이지가 있으면 reload하고 경고를 남긴다', () => {
  const qa = makeFixture()
  assert.equal(qa.recovery.onRenderProcessGone('crashed'), 'reloaded')
  assert.deepEqual(qa.counts(), { reloads: 1, homeLoads: 0 })
  assert.deepEqual(qa.logs, [{ level: 'WARN', state: 'RENDERER_RELOAD', reason: 'crashed' }])
})

test('URL이 비어 있거나 about:blank이거나 reload가 실패하면 홈 URL로 복구한다', () => {
  const blank = makeFixture({ url: 'about:blank' })
  assert.equal(blank.recovery.onRenderProcessGone('oom'), 'reloaded')
  assert.deepEqual(blank.counts(), { reloads: 0, homeLoads: 1 })

  const empty = makeFixture({ url: '' })
  assert.equal(empty.recovery.onRenderProcessGone('abnormal-exit'), 'reloaded')
  assert.deepEqual(empty.counts(), { reloads: 0, homeLoads: 1 })

  const broken = makeFixture({ reloadThrows: true })
  assert.equal(broken.recovery.onRenderProcessGone('crashed'), 'reloaded')
  assert.deepEqual(broken.counts(), { reloads: 0, homeLoads: 1 })
})

test('clean-exit·종료 중·파괴된 창에서는 복구를 실행하지 않는다', () => {
  const clean = makeFixture()
  assert.equal(clean.recovery.onRenderProcessGone('clean-exit'), 'ignored')
  assert.deepEqual(clean.counts(), { reloads: 0, homeLoads: 0 })

  const quitting = makeFixture({ quitting: true })
  assert.equal(quitting.recovery.onRenderProcessGone('crashed'), 'ignored')
  assert.deepEqual(quitting.counts(), { reloads: 0, homeLoads: 0 })

  const destroyed = makeFixture({ destroyed: true })
  assert.equal(destroyed.recovery.onRenderProcessGone('crashed'), 'ignored')
  assert.deepEqual(destroyed.counts(), { reloads: 0, homeLoads: 0 })
})

test('30초 안에 3회 초과 크래시하면 재로드 루프를 멈추고 ERROR를 남긴다', () => {
  const qa = makeFixture()
  assert.equal(qa.recovery.onRenderProcessGone('oom'), 'reloaded')
  qa.advance(5_000)
  assert.equal(qa.recovery.onRenderProcessGone('oom'), 'reloaded')
  qa.advance(5_000)
  assert.equal(qa.recovery.onRenderProcessGone('oom'), 'reloaded')
  qa.advance(5_000)
  assert.equal(qa.recovery.onRenderProcessGone('oom'), 'stopped')
  assert.deepEqual(qa.counts(), { reloads: 3, homeLoads: 0 })
  assert.equal(qa.logs.at(-1).level, 'ERROR')
  assert.equal(qa.logs.at(-1).state, 'RENDERER_CRASH_LOOP')
})

test('did-finish-load가 끝나거나 30초 창이 지나면 재로드 허용 횟수가 초기화된다', () => {
  const qa = makeFixture()
  assert.equal(qa.recovery.onRenderProcessGone('crashed'), 'reloaded')
  assert.equal(qa.recovery.onRenderProcessGone('crashed'), 'reloaded')
  assert.equal(qa.recovery.onRenderProcessGone('crashed'), 'reloaded')
  qa.recovery.onDidFinishLoad()
  assert.equal(qa.recovery.onRenderProcessGone('crashed'), 'reloaded')

  qa.advance(31_000)
  assert.equal(qa.recovery.onRenderProcessGone('crashed'), 'reloaded')
  assert.equal(qa.recovery.onRenderProcessGone('crashed'), 'reloaded')
  assert.deepEqual(qa.counts(), { reloads: 6, homeLoads: 0 })
})
