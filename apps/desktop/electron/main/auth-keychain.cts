import type { AsyncEntry } from '@napi-rs/keyring'
import { createHash } from 'node:crypto'

const SERVICE = 'com.focuson.desktop.auth'

export type RefreshTokenVault = {
  read(): Promise<string | null>
  write(token: string): Promise<void>
  clear(): Promise<void>
}

type KeyringModule = { AsyncEntry: new (service: string, account: string) => AsyncEntry }

// [주의] 네이티브 바인딩이 없거나 손상돼도 앱 시작이 죽지 않도록 첫 사용 때 불러온다. 실패는 각 호출의 거절(reject)로 돌려
// AuthService가 LOCAL_KEYCHAIN_UNAVAILABLE 상태로 안전하게 낮춘다.
function loadKeyring(): KeyringModule {
  try {
    return require('@napi-rs/keyring') as KeyringModule
  } catch {
    throw new Error('Keychain binding unavailable')
  }
}

// [주의] 토큰 자체를 macOS Keychain에 저장한다. 파일·Renderer·환경 변수로 대체하지 않는다.
export class MacKeychainRefreshTokenVault implements RefreshTokenVault {
  private entry: AsyncEntry | null = null
  private readonly account: string

  constructor(apiBaseUrl: string) {
    if (process.platform !== 'darwin') throw new Error('macOS Keychain is required')
    // [주의] 개발 서버와 운영 서버가 같은 Keychain 항목을 덮어쓰지 않도록 API origin별로 분리한다.
    this.account = `refresh-token:${createHash('sha256').update(apiBaseUrl).digest('hex')}`
  }

  private getEntry(): AsyncEntry {
    if (!this.entry) {
      const { AsyncEntry: Entry } = loadKeyring()
      this.entry = new Entry(SERVICE, this.account)
    }
    return this.entry
  }

  async read(): Promise<string | null> {
    return this.getEntry().getPassword()
  }

  async write(token: string): Promise<void> {
    if (!token) throw new TypeError('Empty refresh token')
    return this.getEntry().setPassword(token)
  }

  async clear(): Promise<void> {
    await this.getEntry().deletePassword()
  }
}
