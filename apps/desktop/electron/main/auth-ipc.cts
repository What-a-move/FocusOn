import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { ipcMain } from 'electron'
import { AUTH_CHANNELS, parseAuthSessionSnapshot } from '../shared/auth-contract.cjs'
import type { AuthSessionSnapshot, IpcResult } from '../shared/auth-contract.cjs'
import { isAllowedNavigation } from './renderer-path.cjs'
import type { GoogleOAuthFlow } from './google-oauth.cjs'
import type { AuthService } from './auth-service.cjs'

const INVALID_REQUEST = { success: false, error: { code: 'VALIDATION_ERROR', retryable: false } } as const
// Google Client ID·Backend 주소가 빠진 앱이다. 다시 눌러도 같으므로 retryable이 아니다.
const APP_CONFIG_MISSING = { success: false, error: { code: 'LOCAL_APP_CONFIG_MISSING', retryable: false } } as const
const BROWSER_OPEN_FAILED = { success: false, error: { code: 'LOCAL_BROWSER_OPEN_FAILED', retryable: true } } as const

// [주의] Channel 이름을 아는 것만으로 호출을 허용하지 않는다. 현재 앱의 Main Frame에서 왔는지도 확인한다.
export function isTrustedAuthSender(
  event: Pick<IpcMainInvokeEvent, 'sender' | 'senderFrame'>,
  window: BrowserWindow | null,
  rendererUrl: string,
): boolean {
  if (!window || window.isDestroyed()) return false
  if (event.sender !== window.webContents) return false
  if (!event.senderFrame || event.senderFrame !== window.webContents.mainFrame) return false
  return isAllowedNavigation(event.senderFrame.url, rendererUrl)
}

const DEMO_TICKET = /^[A-Za-z0-9_-]{20,128}$/u

/** 시연 시작은 인자가 없거나, 시연 코드(1회용 행사 티켓) 문자열 하나만 받는다. */
export function isValidDemoArgs(args: unknown[]): boolean {
  return args.length === 0 || (args.length === 1 && typeof args[0] === 'string' && DEMO_TICKET.test(args[0]))
}

export function isValidAuthRequest(
  event: Pick<IpcMainInvokeEvent, 'sender' | 'senderFrame'>,
  args: unknown[],
  window: BrowserWindow | null,
  rendererUrl: string,
): boolean {
  // [주의] 인증 Channel은 입력이 없다. 추가 인자가 들어오면 나중에 계약이 바뀌어도 묵인하지 않는다.
  return args.length === 0 && isTrustedAuthSender(event, window, rendererUrl)
}

export class AuthSessionStore {
  private snapshot: AuthSessionSnapshot = {
    revision: 0,
    status: 'SIGNED_OUT',
    user: null,
    onboardingStatus: null,
    error: null,
  }

  constructor(
    private readonly notify: (snapshot: AuthSessionSnapshot) => void,
    private readonly demoPending: (snapshot: AuthSessionSnapshot) => boolean = () => false,
  ) {}

  getSnapshot(): AuthSessionSnapshot {
    return {
      ...this.snapshot,
      ...(this.demoPending(this.snapshot) ? { demoPending: true } : {}),
      user: this.snapshot.user ? { ...this.snapshot.user } : null,
      error: this.snapshot.error ? { ...this.snapshot.error } : null,
    }
  }

  // [유지보수] 인증 결과를 받으면 이 메서드로만 갱신해 revision과 Event 순서를 한곳에서 관리한다.
  publish(next: Omit<AuthSessionSnapshot, 'revision'>): void {
    // [주의] 미래의 서버 응답 객체에 Token이 섞여도 화면용 필드만 남긴다.
    const safeSnapshot = parseAuthSessionSnapshot({ ...next, demoPending: undefined, revision: this.snapshot.revision + 1 })
    if (!safeSnapshot) throw new TypeError('Invalid authentication snapshot')
    this.snapshot = safeSnapshot
    this.notify(this.getSnapshot())
  }
}

export async function beginGoogleLogin(
  store: AuthSessionStore,
  oauthFlow: Pick<GoogleOAuthFlow, 'start' | 'dispose'> | null,
): Promise<IpcResult<{ started: boolean }>> {
  if (!oauthFlow) return APP_CONFIG_MISSING
  // [유지보수] 브라우저 탭을 닫아 callback이 오지 않아도 바로 다시 시도할 수 있게 이전 시도를 정리하고 새로 시작한다.
  // 새 시도는 state·verifier가 새로 만들어지므로 이전 callback은 더 이상 받지 않는다.
  if (store.getSnapshot().status === 'AUTHENTICATING') oauthFlow.dispose()

  store.publish({ status: 'AUTHENTICATING', user: null, onboardingStatus: null, error: null })
  let started = false
  try {
    started = await oauthFlow.start()
  } catch {
    // [주의] 브라우저·포트의 내부 오류 메시지는 Renderer에 전달하지 않는다.
  }
  if (!started) {
    store.publish({ status: 'SIGNED_OUT', user: null, onboardingStatus: null, error: BROWSER_OPEN_FAILED.error })
    return BROWSER_OPEN_FAILED
  }
  return { success: true, data: { started: true } }
}

export function registerAuthIpc(
  getMainWindow: () => BrowserWindow | null,
  rendererUrl: string,
  store: AuthSessionStore,
  oauthFlow: Pick<GoogleOAuthFlow, 'start' | 'dispose'> | null = null,
  authService: AuthService | null = null,
  startDemo?: (ticket?: string) => Promise<IpcResult<{ started: true }>>,
): void {
  function accepts(event: IpcMainInvokeEvent, args: unknown[]): boolean {
    return isValidAuthRequest(event, args, getMainWindow(), rendererUrl)
  }

  let demoStarting = false

  ipcMain.handle(AUTH_CHANNELS.getSession, async (event, ...args: unknown[]): Promise<IpcResult<AuthSessionSnapshot>> => {
    if (!accepts(event, args)) return INVALID_REQUEST
    // [유지보수] 앱 시작 직후 Keychain 복구가 끝난 상태를 첫 Snapshot으로 보낸다.
    await authService?.ready()
    return { success: true, data: store.getSnapshot() }
  })

  ipcMain.handle(AUTH_CHANNELS.retrySession, async (event, ...args: unknown[]): Promise<IpcResult<AuthSessionSnapshot>> => {
    if (!accepts(event, args) || demoStarting) return INVALID_REQUEST
    if (!authService) return APP_CONFIG_MISSING
    await authService.restore()
    return { success: true, data: store.getSnapshot() }
  })

  ipcMain.handle(AUTH_CHANNELS.startGoogleLogin, async (event, ...args: unknown[]): Promise<IpcResult<{ started: boolean }>> => {
    if (!accepts(event, args) || demoStarting) return INVALID_REQUEST
    if (!authService) return APP_CONFIG_MISSING
    await authService.ready()
    if (demoStarting) return INVALID_REQUEST
    // [주의] 이미 진행 중인 code 교환이 늦게 끝나도 새 시도를 덮어쓰지 않도록 이전 시도를 무효화한다.
    authService.invalidatePendingLogin()
    return beginGoogleLogin(store, oauthFlow)
  })

  ipcMain.handle(AUTH_CHANNELS.startDemo, async (event, ...args: unknown[]) => {
    // 시연 코드(1회용 행사 티켓)는 선택 인자 하나다. 형식이 다르면 서버로 보내지 않는다.
    if (!isValidDemoArgs(args) || !accepts(event, []) || !startDemo || demoStarting) return INVALID_REQUEST
    const ticket = args[0] as string | undefined
    demoStarting = true
    try {
      await authService?.ready()
      return await startDemo(ticket)
    } catch {
      return { success: false, error: { code: 'LOCAL_APP_ERROR', retryable: true } }
    } finally {
      demoStarting = false
    }
  })

  ipcMain.handle(AUTH_CHANNELS.logout, async (event, ...args: unknown[]): Promise<IpcResult<{ loggedOut: true }>> => {
    if (!accepts(event, args) || demoStarting) return INVALID_REQUEST
    if (!authService) return APP_CONFIG_MISSING
    oauthFlow?.dispose()
    return authService.logout()
  })
}
