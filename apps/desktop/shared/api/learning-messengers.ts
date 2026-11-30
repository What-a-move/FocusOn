import type { LearningMessenger } from '../../electron/shared/session-contract.cjs'
import messengerApps from '../../electron/shared/messenger-apps.json'
import { analysisApi } from './onboarding-api'

const MESSENGERS = [
  { id: 'DISCORD', label: 'Discord' },
  { id: 'SLACK', label: 'Slack' },
  { id: 'KAKAOTALK', label: '카카오톡' },
  { id: 'TEAMS', label: 'Teams' },
] as const

export type InstalledLearningMessenger = Pick<(typeof MESSENGERS)[number], 'id' | 'label'>

export async function getInstalledLearningMessengers() {
  const result = await analysisApi.listInstalledApps()
  if (!result.success) return result
  const installed = new Set(result.data.map(({ bundleId }) => bundleId.toLowerCase()))
  return { success: true, data: MESSENGERS.filter(({ id }) => messengerApps[id].some((bundleId) => installed.has(bundleId))) } as const
}

export function supportedLearningMessengers(saved: LearningMessenger[] = []) {
  return saved.filter((id) => id !== 'OTHER')
}

export const MESSENGER_SUPPORT_NOTE = '감지된 메신저의 대화는 분석하지 않아요. 학습용으로 선택하면 이탈 시간에서 제외돼요.'
