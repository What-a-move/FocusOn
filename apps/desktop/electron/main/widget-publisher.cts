import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { FocusProgress } from '../shared/report-contract.cjs'
import { log } from './logger.cjs'

/** The signed helper alone touches the App Group. No credentials or account IDs cross the boundary. */
export function createWidgetPublisher(resources: string): (progress: FocusProgress | null) => void {
  let group = ''
  try { group = readFileSync(path.join(resources, 'focuson-widget-group.txt'), 'utf8').trim() } catch { /* Optional widget publishing configuration. */ }
  if (!/^[A-Z0-9]{10}\.com\.focuson\.desktop$/u.test(group)) return () => {}
  const executable = path.join(resources, 'focuson-widget-publisher')
  let queue: Promise<void> = Promise.resolve()
  let latest: string | undefined
  return (progress) => {
    const body = progress ? JSON.stringify(progress) : ''
    if (latest === body) return
    latest = body
    queue = queue.then(() => new Promise<void>((resolve, reject) => {
      const child = spawn(executable, [group], { stdio: ['pipe', 'ignore', 'ignore'], timeout: 5000 })
      child.once('error', reject)
      child.once('close', (code) => code === 0 ? resolve() : reject(new Error('WIDGET_PUBLISH_FAILED')))
      child.stdin.on('error', () => { child.kill() })
      child.stdin.end(body)
    })).catch(() => {
      latest = undefined
      log('WARN', 'state.transition', { component: 'progress-widget', to: 'PUBLISH_FAILED' })
    })
  }
}
