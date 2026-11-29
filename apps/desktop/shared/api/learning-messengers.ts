import type { LearningMessenger } from '../../electron/shared/session-contract.cjs'
import { analysisApi } from './onboarding-api'

const MESSENGERS = [
  { id: 'DISCORD', label: 'Discord', bundleIds: ['com.hnc.discord'] },
  { id: 'SLACK', label: 'Slack', bundleIds: ['com.tinyspeck.slackmacgap'] },
  { id: 'KAKAOTALK', label: '카카오톡', bundleIds: ['com.kakao.kakaotalkmac'] },
  { id: 'TEAMS', label: 'Teams', bundleIds: ['com.microsoft.teams', 'com.microsoft.teams2'] },
] as const

export type InstalledLearningMessenger = Pick<(typeof MESSENGERS)[number], 'id' | 'label'>

export async function getInstalledLearningMessengers() {
  const result = await analysisApi.listInstalledApps()
  if (!result.success) return result
  const installed = new Set(result.data.map(({ bundleId }) => bundleId.toLowerCase()))
  return { success: true, data: MESSENGERS.filter(({ bundleIds }) => bundleIds.some((id) => installed.has(id))) } as const
}

export function supportedLearningMessengers(saved: LearningMessenger[] = []) {
  return saved.filter((id) => id !== 'OTHER')
}

export const MESSENGER_SUPPORT_NOTE = '선택은 계정에 저장돼요. 메신저 분석 보호는 연동 준비 중이에요.'
