'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { getInstalledLearningMessengers } from '../../shared/api/learning-messengers'
import { sessionApi } from '../../shared/api/session-api'
import { OnboardingShell } from './OnboardingShell'
import { onboardingApi, type OnboardingSummary } from '../../shared/api/onboarding-api'

export function DoneStep() {
  const router = useRouter()
  const [summary, setSummary] = useState<OnboardingSummary | null>(null)
  const [messengerCount, setMessengerCount] = useState<number | null>(null)
  const [extensionLinked, setExtensionLinked] = useState(false)

  useEffect(() => {
    // [유지보수] 요약은 서버가 확정한 값만 보여 준다. 불러오지 못하면 요약 없이 완료 안내만 둔다.
    void Promise.all([sessionApi.getFocusSettings(), getInstalledLearningMessengers()]).then(([settings, apps]) => {
      if (settings.success && apps.success) setMessengerCount(apps.data.filter(({ id }) => settings.data.learningMessengers?.includes(id)).length)
    })
    void onboardingApi.getSummary().then((result) => { if (result.success) setSummary(result.data) })
    void onboardingApi.getReadiness().then((result) => { if (result.success) setExtensionLinked(result.data.steps.extensionLinked) })
  }, [])

  const chips = summary ? [
    ...(extensionLinked ? ['Chrome 연결됨'] : []),
    summary.screenAnalysisReady ? '화면 기록 허용' : '화면 기록 확인 필요',
    summary.cameraConsent ? '카메라 사용' : '카메라 사용 안 함',
    summary.excludedDomainCount ? `제외 사이트 ${summary.excludedDomainCount}개` : '제외 사이트 없음',
    ...(messengerCount === null ? [] : [messengerCount ? `학습용 메신저 ${messengerCount}개` : '학습용 메신저 없음']),
  ] : []

  return (
    <OnboardingShell currentStep={4} next={{ label: '홈으로 가기', blocked: false, onClick: () => { void onboardingApi.getReadiness().finally(() => router.push('/')) } }}>
      <img className="poki" src="/design/poki-celebrate.webp" alt="축하하는 포키" />
      <h1 id="done-title">{summary?.nickname ? `${summary.nickname}님, ` : ''}준비가 끝났어요!</h1>
      {chips.length ? <ul className="summary" aria-label="준비한 항목">{chips.map((chip) => <li key={chip}>{chip}</li>)}</ul> : null}
    </OnboardingShell>
  )
}
