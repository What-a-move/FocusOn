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
  const result = await analysisApi.listInstalledBundleIds()
  if (!result.success) return result
  const installed = new Set(result.data.map((bundleId) => bundleId.toLowerCase()))
  return { success: true, data: MESSENGERS.filter(({ id }) => messengerApps[id].some((bundleId) => installed.has(bundleId))) } as const
}

export function supportedLearningMessengers(saved: LearningMessenger[] = []) {
  return saved.filter((id) => id !== 'OTHER')
}

// 고르든 안 고르든 늘 맞는 사실이라 제목 옆에 둔다. 고른 결과는 칩 아래 MessengerEffect가 보여 준다.
export const MESSENGER_PRIVACY_NOTE = '대화 내용은 보지 않아요'
