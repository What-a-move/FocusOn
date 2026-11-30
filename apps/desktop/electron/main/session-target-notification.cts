import { Notification } from 'electron'
import { log } from './logger.cjs'

export function notifySessionTarget(openSession: () => void): void {
  try {
    if (!Notification.isSupported()) return
    const notification = new Notification({ title: 'FocusOn', body: '목표 시간이 끝났어요. 집중을 마치거나 더 이어가세요.', silent: false })
    notification.on('click', openSession)
    notification.on('failed', () => log('WARN', 'notify.fire', { component: 'session', code: 'LOCAL_NOTIFICATION_BLOCKED' }))
    notification.show()
  } catch {
    log('WARN', 'notify.fire', { component: 'session', code: 'LOCAL_NOTIFICATION_FAILED' })
  }
}
