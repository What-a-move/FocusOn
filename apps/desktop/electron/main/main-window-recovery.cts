export const MAX_RELOADS = 3
export const WINDOW_MS = 30_000

export type MainWindowRecoveryDeps = {
  now?: () => number
  isQuitting: () => boolean
  isDestroyed: () => boolean
  getUrl: () => string
  reload: () => void
  loadHome: () => void
  log: (level: 'WARN' | 'ERROR', state: 'RENDERER_RELOAD' | 'RENDERER_CRASH_LOOP', reason: string) => void
}

/** 메인 창 Renderer 프로세스가 비정상 종료됐을 때 재로드로 복구하고 짧은 반복 크래시는 멈춘다. */
export function createMainWindowRecovery(deps: MainWindowRecoveryDeps) {
  const now = deps.now ?? (() => Date.now())
  let reloads: number[] = []

  return {
    onRenderProcessGone(reason: string): 'ignored' | 'reloaded' | 'stopped' {
      if (deps.isQuitting() || deps.isDestroyed() || reason === 'clean-exit') return 'ignored'
      const at = now()
      reloads = reloads.filter((timestamp) => at - timestamp < WINDOW_MS)
      if (reloads.length >= MAX_RELOADS) {
        deps.log('ERROR', 'RENDERER_CRASH_LOOP', reason)
        return 'stopped'
      }
      reloads.push(at)
      deps.log('WARN', 'RENDERER_RELOAD', reason)
      const url = deps.getUrl()
      if (!url || url === 'about:blank') {
        deps.loadHome()
      } else {
        try { deps.reload() } catch { deps.loadHome() }
      }
      return 'reloaded'
    },
    onDidFinishLoad(): void {
      reloads = []
    },
  }
}
