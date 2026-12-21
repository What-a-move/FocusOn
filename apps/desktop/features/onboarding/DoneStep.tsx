'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { getInstalledLearningMessengers } from '../../shared/api/learning-messengers'
import { sessionApi } from '../../shared/api/session-api'
import { useSkeletonGate } from '../../shared/hooks/useSkeletonGate'
import { OnboardingShell } from './OnboardingShell'
import { onboardingApi, type OnboardingSummary } from '../../shared/api/onboarding-api'

export function DoneStep() {
  const router = useRouter()
  const [loaded, setLoaded] = useState<{ summary: OnboardingSummary | null; messengerCount: number | null; extensionLinked: boolean } | null>(null)
  const [leaving, setLeaving] = useState(false)
  const showSkeleton = useSkeletonGate(!loaded)

  useEffect(() => {
    // [유지보수] 요약은 서버가 확정한 값만 보여 준다. 불러오지 못하면 요약 없이 완료 안내만 둔다.
    // 닉네임·칩이 조각조각 나타나지 않게 네 요청이 모두 끝난 뒤 한 번에 보여 준다.
    let alive = true
    void Promise.all([
      sessionApi.getFocusSettings(), getInstalledLearningMessengers(), onboardingApi.getSummary(), onboardingApi.getReadiness(),
    ]).then(([settings, apps, summary, readiness]) => {
      if (!alive) return
      setLoaded({
        summary: summary.success ? summary.data : null,
        messengerCount: settings.success && apps.success ? apps.data.filter(({ id }) => settings.data.learningMessengers?.includes(id)).length : null,
        extensionLinked: readiness.success && readiness.data.steps.extensionLinked,
      })
    })
    return () => { alive = false }
  }, [])

  const { summary, messengerCount, extensionLinked } = loaded ?? { summary: null, messengerCount: null, extensionLinked: false }
  const chips = summary ? [
    ...(extensionLinked ? ['Chrome 연결됨'] : []),
    summary.screenAnalysisReady ? '화면 기록 허용' : '화면 기록 확인 필요',
    summary.cameraConsent ? '카메라 사용' : '카메라 사용 안 함',
    summary.excludedDomainCount ? `제외 사이트 ${summary.excludedDomainCount}개` : '제외 사이트 없음',
    ...(messengerCount === null ? [] : [messengerCount ? `학습용 메신저 ${messengerCount}개` : '학습용 메신저 없음']),
  ] : []

  const goHome = () => {
    if (leaving) return
    setLeaving(true)
    void onboardingApi.getReadiness().finally(() => router.push('/'))
  }

  return (
    <OnboardingShell currentStep={4} next={{ label: '홈으로 가기', blocked: false, busy: leaving, busyLabel: '여는 중…', onClick: goHome }}>
      <img className="poki" src="/design/poki-celebrate.webp" alt="축하하는 포키" />
      {/* [디자인] 제목·칩 자리는 처음부터 잡아 두고 값이 모이면 한 번에 나타낸다. 250ms를 넘기면 칩 자리에 뼈대를 보인다. */}
      <h1 id="done-title" className={`done-reveal${loaded ? ' is-ready' : ''}`}>{summary?.nickname ? `${summary.nickname}님, ` : ''}준비가 끝났어요!</h1>
      <ul className={`summary done-reveal${loaded ? ' is-ready' : ''}`} aria-label="준비한 항목" aria-hidden={loaded ? undefined : true}>
        {loaded
          ? chips.map((chip) => <li key={chip}>{chip}</li>)
          : [0, 1, 2].map((index) => <li className={`chip-skeleton${showSkeleton ? ' is-on' : ''}`} key={index} aria-hidden="true" />)}
      </ul>
    </OnboardingShell>
  )
}
