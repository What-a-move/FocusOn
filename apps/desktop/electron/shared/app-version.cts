// 앱 버전 헤더 이름·형식·비교. 서버 계약(docs/APP_VERSION_CHECK.md)과 같은 규칙이다.
export const APP_VERSION_HEADER = 'X-FocusOn-App-Version'
export const APP_UPDATE_REQUIRED_CODE = 'APP_UPDATE_REQUIRED'
/** 릴리스 페이지. Renderer가 주소를 정하지 못하게 Main이 이 값만 연다. */
export const RELEASES_URL = 'https://github.com/What-a-move/FocusOn/releases/latest'

const SEMVER = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/

/** MAJOR.MINOR.PATCH 숫자 세 개만 인정한다. 접미사(-beta 등)가 붙으면 null. */
export function isAppVersion(value: unknown): value is string {
  return typeof value === 'string' && SEMVER.test(value)
}

/** a < b면 음수, 같으면 0, a > b면 양수. 형식이 틀리면 null. */
export function compareAppVersions(a: string, b: string): number | null {
  const left = SEMVER.exec(a)
  const right = SEMVER.exec(b)
  if (!left || !right) return null
  for (let i = 1; i <= 3; i += 1) {
    const diff = Number(left[i]) - Number(right[i])
    if (diff !== 0) return diff
  }
  return 0
}
