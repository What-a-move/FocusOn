import { Notification } from 'electron'
import { log } from './logger.cjs'

// 알림 객체가 GC되면 macOS에서 클릭 이벤트가 사라진다. 닫히거나 눌릴 때까지 붙잡아 둔다.
let shown: Notification | null = null

export function notifySessionTarget(openSession: () => void): void {
  try {
    if (!Notification.isSupported()) return
    const notification = new Notification({ title: 'FocusOn', body: '목표 시간이 끝났어요. 집중을 마치거나 더 이어가세요.', silent: false })
    const release = () => { if (shown === notification) shown = null }
    notification.on('click', () => { release(); openSession() })
    notification.on('close', release)
    notification.on('failed', () => { release(); log('WARN', 'notify.fire', { component: 'session', code: 'LOCAL_NOTIFICATION_BLOCKED' }) })
    shown = notification
    notification.show()
  } catch {
    shown = null
    log('WARN', 'notify.fire', { component: 'session', code: 'LOCAL_NOTIFICATION_FAILED' })
  }
}
