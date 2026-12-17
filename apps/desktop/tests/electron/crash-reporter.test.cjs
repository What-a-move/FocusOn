const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { startCrashReporter, pruneCrashDumps, CRASH_CODES, CRASH_DUMP_KEEP, CRASH_DUMP_MAX_AGE_MS } = require('../../dist-electron/main/crash-reporter.cjs')

const DAY = 24 * 60 * 60 * 1000

test('업로드 없이 uploadToServer false만 넘기고, start가 던져도 앱은 그대로다', () => {
  const calls = []
  assert.equal(startCrashReporter({ start: (options) => calls.push(options) }), true)
  assert.deepEqual(calls, [{ uploadToServer: false }])
  assert.equal(startCrashReporter({ start: () => { throw new Error('/Users/x/비밀') } }), false)
})

function makeDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crash-'))
  for (const sub of ['pending', 'completed', 'new', 'attachments']) fs.mkdirSync(path.join(dir, sub))
  fs.writeFileSync(path.join(dir, 'settings.dat'), 'x')
  return { dir, now: Date.now() }
}
function dump(dir, sub, id, ageMs, now) {
  const file = path.join(dir, sub, `${id}.dmp`)
  fs.writeFileSync(file, 'x')
  fs.mkdirSync(path.join(dir, 'attachments', id))
  const t = (now - ageMs) / 1000
  fs.utimesSync(file, t, t)
  return file
}

test('30일 지난 덤프와 최신 5개 밖의 덤프를 첨부와 함께 지우고 new·settings.dat은 둔다', () => {
  const { dir, now } = makeDir()
  const old = dump(dir, 'completed', 'old', 31 * DAY, now)
  const kept = []
  for (let i = 0; i < CRASH_DUMP_KEEP; i++) kept.push(dump(dir, i % 2 ? 'pending' : 'completed', `k${i}`, i * DAY + 1000, now))
  const extra = dump(dir, 'pending', 'extra', 10 * DAY, now)
  const writing = path.join(dir, 'new', 'w.dmp')
  fs.writeFileSync(writing, 'x')
  pruneCrashDumps(dir, { now: () => now, log: () => assert.fail('실패 로그가 나오면 안 된다') })
  assert.equal(fs.existsSync(old), false)
  assert.equal(fs.existsSync(path.join(dir, 'attachments', 'old')), false)
  assert.equal(fs.existsSync(extra), false)
  assert.equal(fs.existsSync(path.join(dir, 'attachments', 'extra')), false)
  for (const file of kept) assert.equal(fs.existsSync(file), true)
  assert.equal(fs.existsSync(writing), true)
  assert.equal(fs.existsSync(path.join(dir, 'settings.dat')), true)
  assert.ok(CRASH_DUMP_MAX_AGE_MS === 30 * DAY)
  fs.rmSync(dir, { recursive: true })
})

test('폴더가 없으면 조용히 지나가고, 정리 실패는 경로 없이 WARN 코드만 남긴다', () => {
  const lines = []
  pruneCrashDumps(path.join(os.tmpdir(), 'no-such-crash-dir'), { log: (...a) => lines.push(a) })
  assert.deepEqual(lines, [])
  const { dir, now } = makeDir()
  dump(dir, 'pending', 'a', 40 * DAY, now)
  const realRm = fs.rmSync
  fs.rmSync = () => { throw new Error(dir) }
  try { pruneCrashDumps(dir, { now: () => now, log: (...a) => lines.push(a) }) } finally { fs.rmSync = realRm }
  assert.deepEqual(lines, [['WARN', 'state.transition', { component: 'crash', code: CRASH_CODES.prune }]])
  fs.rmSync(dir, { recursive: true })
})
