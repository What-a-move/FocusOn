import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { ipcMain, shell } from 'electron'
import type { IpcResult } from '../shared/auth-contract.cjs'
import { ONBOARDING_CHANNELS, isValidConsentList, isValidDomainList, isValidNickname } from '../shared/onboarding-contract.cjs'
import type { ApiResult } from './auth-api.cjs'
import { isTrustedAuthSender } from './auth-ipc.cjs'
import { log } from './logger.cjs'
import type { OnboardingService } from './onboarding-service.cjs'

const INVALID_REQUEST = { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } } as const
const LOCAL_APP_ERROR = { success: false, error: { code: 'LOCAL_APP_ERROR', retryable: true } } as const

// 첫 배포는 Chrome 웹 스토어가 아니라 개발자 모드(.zip) 설치다. 최신 릴리스의 확장 파일을 바로 받는다.
export const DEFAULT_EXTENSION_DOWNLOAD_URL = 'https://github.com/What-a-move/FocusOn/releases/latest/download/focuson-extension.zip'

/** 환경 변수로 받은 주소는 계정 정보 없는 https만 쓴다. 없거나 안전하지 않으면 기본 주소로 돌아간다. */
export function resolveExtensionDownloadUrl(raw?: string): string {
  if (typeof raw !== 'string' || raw.trim() === '') return DEFAULT_EXTENSION_DOWNLOAD_URL
  try {
    const url = new URL(raw.trim())
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href
  } catch {
    // 입력 원문과 파싱 오류는 로그에 남기지 않는다.
  }
  log('WARN', 'state.transition', { component: 'onboarding', code: 'LOCAL_EXTENSION_DOWNLOAD_URL_INVALID' })
  return DEFAULT_EXTENSION_DOWNLOAD_URL
}

function onlyKeys(value: unknown, keys: string[]): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.keys(value).every((key) => keys.includes(key)) && keys.every((key) => key in value)
}

/** 입력 검증 함수가 통과시킨 값만 Service로 넘긴다. Backend API 설정이 없으면 LOCAL_APP_ERROR이다. */
export function registerOnboardingIpc(getMainWindow: () => BrowserWindow | null, rendererUrl: string, service: OnboardingService | null): void {
  function handle<T>(channel: string, accept: (args: unknown[]) => boolean, run: (service: OnboardingService, args: unknown[]) => Promise<ApiResult<T>>): void {
    ipcMain.handle(channel, async (event: IpcMainInvokeEvent, ...args: unknown[]): Promise<IpcResult<T>> => {
      if (!isTrustedAuthSender(event, getMainWindow(), rendererUrl) || !accept(args)) return INVALID_REQUEST
      if (!service) return LOCAL_APP_ERROR
      try {
        return await run(service, args)
      } catch {
        // [주의] 내부 오류 메시지는 Renderer로 보내지 않는다.
        return LOCAL_APP_ERROR
      }
    })
  }
  const none = (args: unknown[]) => args.length === 0

  // [주의] 확장 파일 받기는 Backend 설정과 무관하다. service가 없어도 등록하고, 열 주소는 Main이 정한다(Renderer 입력 없음).
  ipcMain.handle(ONBOARDING_CHANNELS.openExtensionDownload, async (event: IpcMainInvokeEvent, ...args: unknown[]): Promise<IpcResult<{ opened: boolean }>> => {
    if (!isTrustedAuthSender(event, getMainWindow(), rendererUrl) || !none(args)) return INVALID_REQUEST
    try {
      await shell.openExternal(resolveExtensionDownloadUrl(process.env.FOCUSON_EXTENSION_DOWNLOAD_URL))
      return { success: true, data: { opened: true } }
    } catch {
      log('WARN', 'state.transition', { component: 'onboarding', code: 'LOCAL_EXTENSION_DOWNLOAD_OPEN_FAILED' })
      return LOCAL_APP_ERROR
    }
  })

  handle(ONBOARDING_CHANNELS.readiness, none, (s) => s.getReadiness())
  handle(ONBOARDING_CHANNELS.issuePairingCode, none, (s) => s.issuePairingCode())
  handle(ONBOARDING_CHANNELS.summary, none, (s) => s.getSummary())
  handle(
    ONBOARDING_CHANNELS.saveProfile,
    (args) => args.length === 1 && onlyKeys(args[0], ['nickname']) && isValidNickname(args[0].nickname),
    (s, args) => s.saveProfile((args[0] as { nickname: string }).nickname),
  )
  handle(
    ONBOARDING_CHANNELS.savePermissionsStep,
    (args) => args.length === 1 && onlyKeys(args[0], ['consents', 'cameraConsent'])
      && isValidConsentList(args[0].consents) && (args[0].consents as unknown[]).length === 3
      && (args[0].cameraConsent === null || typeof args[0].cameraConsent === 'boolean'),
    (s, args) => {
      const input = args[0] as { consents: Parameters<OnboardingService['savePermissionsStep']>[0]; cameraConsent: boolean | null }
      return s.savePermissionsStep(input.consents, input.cameraConsent)
    },
  )
  handle(
    ONBOARDING_CHANNELS.saveExcludedDomains,
    (args) => args.length === 1 && onlyKeys(args[0], ['domains']) && isValidDomainList(args[0].domains),
    (s, args) => s.saveExcludedDomains((args[0] as { domains: string[] }).domains),
  )
}
