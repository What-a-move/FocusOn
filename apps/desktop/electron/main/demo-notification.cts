import type { NotificationChannel } from '../shared/session-contract.cjs'

export function demoNotificationSound(channels: NotificationChannel[]): boolean | null {
  if (channels.includes('SOUND')) return true
  if (channels.includes('MACOS_NOTIFICATION')) return false
  return null
}
