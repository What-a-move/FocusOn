import type { ApiResult } from './auth-api.cjs'
import type { AuthService } from './auth-service.cjs'
import { parseReadiness } from '../shared/onboarding-contract.cjs'
import { version as displayedConsentVersion } from '../shared/consent-document.json'
import type { OnboardingReadiness, OnboardingSummary, RequiredConsent } from '../shared/onboarding-contract.cjs'

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const anything = () => ({})

function parseNickname(value: unknown): { nickname: string } | null {
  return isRecord(value) && typeof value.nickname === 'string' ? { nickname: value.nickname } : null
}

function parsePairingCode(value: unknown): { codeDisplay: string; expiresAt: string } | null {
  if (!isRecord(value) || typeof value.codeDisplay !== 'string' || typeof value.expiresAt !== 'string') return null
  if (!/^[A-Z0-9]{3}-[A-Z0-9]{3}$/u.test(value.codeDisplay) || !Number.isFinite(Date.parse(value.expiresAt))) return null
  // 화면은 내 맥 시계로 남은 시간을 세므로, 서버 기준 남은 초를 받은 순간의 내 시각에 더해 시계 어긋남을 없앤다(#442).
  const seconds = value.expiresInSeconds
  const expiresAt = typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 ? new Date(Date.now() + seconds * 1000).toISOString() : value.expiresAt
  return { codeDisplay: value.codeDisplay, expiresAt }
}

function parseDomains(value: unknown): { domains: string[] } | null {
  return isRecord(value) && Array.isArray(value.domains) && value.domains.every((item) => typeof item === 'string')
    ? { domains: value.domains as string[] }
    : null
}

// GET /users/me/consents 합의 형식(2026-10-22): data = { currentVersion, consents: [{ consentType, isGranted, consentVersion, grantedAt, withdrawnAt }] }
function parseConsents(value: unknown): { cameraGranted: boolean; currentVersion: string | null } | null {
  if (!isRecord(value) || !Array.isArray(value.consents)) return null
  return {
    cameraGranted: value.consents.some((item) => isRecord(item) && item.consentType === 'CAMERA_ANALYSIS' && item.isGranted === true),
    currentVersion: typeof value.currentVersion === 'string' && value.currentVersion ? value.currentVersion : null,
  }
}

/** 온보딩 Backend 계약 (Notion FocusOn API 명세서). 모든 요청은 AuthService의 토큰 갱신·재시도 규칙을 거친다. */
export class OnboardingService {
  constructor(
    private readonly auth: Pick<AuthService, 'authorizedRequest' | 'updateNickname' | 'updateOnboardingStatus' | 'currentNickname'>,
    private readonly screenAnalysisReady: () => boolean,
  ) {}

  /** 앱이 실제 macOS 권한을 다시 확인해 서버에 갱신한 뒤 이어갈 단계를 조회한다 (onboarding-readiness 비고). */
  async getReadiness(): Promise<ApiResult<OnboardingReadiness>> {
    const updated = await this.auth.authorizedRequest({
      path: '/api/v1/users/me/onboarding-readiness', method: 'PUT', expectedStatus: 200, parse: anything,
      body: { screenAnalysisReady: this.screenAnalysisReady() },
    })
    if (!updated.success) return updated
    const readiness = await this.auth.authorizedRequest({ path: '/api/v1/users/me/onboarding-readiness', method: 'GET', expectedStatus: 200, parse: parseReadiness })
    if (readiness.success) this.auth.updateOnboardingStatus(readiness.data.onboardingStatus)
    return readiness
  }

  /** 별도 중복 확인 API가 없어 저장 요청의 409 PROFILE_NICKNAME_DUPLICATE로 중복을 판단한다. */
  async saveProfile(nickname: string): Promise<ApiResult<{ nickname: string }>> {
    const result = await this.auth.authorizedRequest({ path: '/api/v1/users/me/profile', method: 'PUT', expectedStatus: 200, parse: parseNickname, body: { nickname } })
    if (result.success) this.auth.updateNickname(result.data.nickname)
    return result
  }

  issuePairingCode(): Promise<ApiResult<{ codeDisplay: string; expiresAt: string }>> {
    return this.auth.authorizedRequest({ path: '/api/v1/pairing-codes', method: 'POST', expectedStatus: 201, parse: parsePairingCode })
  }

  /** 필수 동의 3개 + 선택 카메라 동의를 항목별로 저장하고, Main이 확인한 화면 기록 상태를 준비 상태에 기록한다. */
  async savePermissionsStep(consents: RequiredConsent[], cameraConsent: boolean): Promise<ApiResult<{ saved: true }>> {
    // 서버 버전이 앞서도 앱에서 보여 준 문구를 새 동의로 기록할 수 없다.
    const current = await this.auth.authorizedRequest({ path: '/api/v1/users/me/consents', method: 'GET', expectedStatus: 200, parse: parseConsents })
    if (!current.success) return current
    if (current.data.currentVersion !== displayedConsentVersion) {
      return { success: false, error: { code: 'LOCAL_CONSENT_VERSION_MISMATCH', retryable: false } }
    }
    const items: [string, boolean][] = [...consents.map((type): [string, boolean] => [type, true]), ['CAMERA_ANALYSIS', cameraConsent]]
    for (const [type, isGranted] of items) {
      const result = await this.auth.authorizedRequest({
        path: `/api/v1/users/me/consents/${type}`, method: 'PUT', expectedStatus: 200, parse: anything,
        body: { isGranted, consentVersion: displayedConsentVersion, consentSource: 'ONBOARDING' },
      })
      if (!result.success) return result
    }
    const readiness = await this.auth.authorizedRequest({
      path: '/api/v1/users/me/onboarding-readiness', method: 'PUT', expectedStatus: 200, parse: anything,
      body: { screenAnalysisReady: this.screenAnalysisReady() },
    })
    return readiness.success ? { success: true, data: { saved: true } } : readiness
  }

  /** 제외 목록을 전체 교체로 저장한 뒤에만 단계 완료 marker를 보낸다. 빈 배열도 사용자가 건너뛰기를 고른 경우다. */
  async saveExcludedDomains(domains: string[]): Promise<ApiResult<{ domains: string[] }>> {
    const saved = await this.auth.authorizedRequest({
      path: '/api/v1/users/me/analysis-excluded-domains', method: 'PUT', expectedStatus: 200, parse: parseDomains, body: { domains }, withDeviceId: true,
    })
    if (!saved.success) return saved
    const marked = await this.auth.authorizedRequest({
      path: '/api/v1/users/me/onboarding-readiness', method: 'PUT', expectedStatus: 200, parse: anything,
      body: { analysisExcludedDomainsStepCompleted: true },
    })
    return marked.success ? saved : marked
  }

  async getSummary(): Promise<ApiResult<OnboardingSummary>> {
    const readiness = await this.auth.authorizedRequest({ path: '/api/v1/users/me/onboarding-readiness', method: 'GET', expectedStatus: 200, parse: parseReadiness })
    if (!readiness.success) return readiness
    const consents = await this.auth.authorizedRequest({ path: '/api/v1/users/me/consents', method: 'GET', expectedStatus: 200, parse: parseConsents })
    if (!consents.success) return consents
    const domains = await this.auth.authorizedRequest({ path: '/api/v1/users/me/analysis-excluded-domains', method: 'GET', expectedStatus: 200, parse: parseDomains, withDeviceId: true })
    if (!domains.success) return domains
    return {
      success: true,
      data: {
        nickname: this.auth.currentNickname(),
        screenAnalysisReady: readiness.data.steps.screenAnalysisReady,
        cameraConsent: consents.data.cameraGranted,
        excludedDomainCount: domains.data.domains.length,
      },
    }
  }
}
