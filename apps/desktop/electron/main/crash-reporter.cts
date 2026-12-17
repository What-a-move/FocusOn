import fs from 'node:fs'
import path from 'node:path'
import { log as defaultLog, type Logger } from './logger.cjs'

// 보관 정책: 30일이 지난 덤프는 지우고, 남은 것도 최신 5개만 둔다.
export const CRASH_DUMP_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
export const CRASH_DUMP_KEEP = 5
export const CRASH_CODES = { start: 'LOCAL_CRASH_REPORTER_START_FAILED', prune: 'LOCAL_CRASH_DUMP_PRUNE_FAILED' } as const

type ReporterLike = { start(options: { uploadToServer: boolean }): void }

/**
 * 네이티브 크래시(렌더러·GPU·Main) 미니덤프를 기기에만 남긴다.
 * [주의] 업로드는 켜지 않는다. 덤프에는 프로세스 메모리가 들어 제목·URL 같은 개인 정보가 섞일 수 있다.
 * 업로드를 하려면 DATA_PRIVACY.md와 동의 문서를 먼저 바꿔야 한다. submitURL·extra도 넣지 않는다.
 * [주의] app.setPath('userData') 뒤, 창을 만들기 전에 불러야 한다. 이 시점에는 로거가 없어 실패는 기록되지 않는다.
 */
export function startCrashReporter(reporter: ReporterLike): boolean {
  try {
    reporter.start({ uploadToServer: false })
    return true
  } catch {
    return false
  }
}

/** pending·completed의 `.dmp`만 정리한다. new(쓰는 중)·settings.dat은 건드리지 않는다. 경로·파일명은 기록하지 않는다. */
export function pruneCrashDumps(
  dir: string,
  options: { now?: () => number; keep?: number; maxAgeMs?: number; log?: Logger } = {},
): void {
  const now = options.now ?? (() => Date.now())
  const keep = options.keep ?? CRASH_DUMP_KEEP
  const maxAgeMs = options.maxAgeMs ?? CRASH_DUMP_MAX_AGE_MS
  const log = options.log ?? defaultLog
  try {
    const dumps: { file: string; id: string; mtime: number }[] = []
    for (const sub of ['pending', 'completed']) {
      let names: string[]
      try { names = fs.readdirSync(path.join(dir, sub)) } catch { continue }
      for (const name of names) {
        if (!name.endsWith('.dmp')) continue
        const file = path.join(dir, sub, name)
        dumps.push({ file, id: name.slice(0, -4), mtime: fs.statSync(file).mtimeMs })
      }
    }
    dumps.sort((a, b) => b.mtime - a.mtime)
    const at = now()
    for (const [index, dump] of dumps.entries()) {
      if (index < keep && at - dump.mtime <= maxAgeMs) continue
      fs.rmSync(dump.file, { force: true })
      // 같은 uuid의 첨부(주석 등)도 함께 지운다. uuid가 아닌 이름은 경로를 벗어나지 않게 건너뛴다.
      if (/^[\w-]+$/.test(dump.id)) fs.rmSync(path.join(dir, 'attachments', dump.id), { recursive: true, force: true })
    }
  } catch {
    // WARN만 남긴다. ERROR는 index.cts의 로거 연결이 main_error 통계로 세므로 쓰지 않는다.
    log('WARN', 'state.transition', { component: 'crash', code: CRASH_CODES.prune })
  }
}
