import { Notification, type NotificationConstructorOptions } from 'electron'

const retained = new Set<Notification>()

export type RetainedNotificationHandlers = {
  onClick?: () => void
  onFailed?: () => void
}

/** macOS에서 Notification 인스턴스가 GC되면 클릭 핸들러가 사라지므로 닫히거나 실패할 때까지 붙잡아 둔다. */
export function showRetainedNotification(
  options: NotificationConstructorOptions,
  handlers: RetainedNotificationHandlers = {},
): boolean {
  let notification: Notification | null = null
  try {
    if (!Notification.isSupported()) return false
    notification = new Notification(options)
    const current = notification
    const release = () => { retained.delete(current) }
    current.on('click', () => { release(); handlers.onClick?.() })
    current.on('close', release)
    current.on('failed', () => { release(); handlers.onFailed?.() })
    retained.add(current)
    current.show()
    return true
  } catch {
    if (notification) retained.delete(notification)
    handlers.onFailed?.()
    return false
  }
}

export function retainedNotificationCount(): number {
  return retained.size
}
