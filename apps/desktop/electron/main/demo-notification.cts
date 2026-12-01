import type { NotificationChannel } from '../shared/session-contract.cjs'
import { DEMO_POKI_ID } from '../shared/intervention-contract.cjs'

export function demoNotificationSound(channels: NotificationChannel[]): boolean | null {
  if (channels.includes('SOUND')) return true
  if (channels.includes('MACOS_NOTIFICATION')) return false
  return null
}

export function floatingWindowLevel(backdrop: boolean, interventionId: string): 'screen-saver' | 'modal-panel' {
  return backdrop && interventionId !== DEMO_POKI_ID ? 'screen-saver' : 'modal-panel'
}
