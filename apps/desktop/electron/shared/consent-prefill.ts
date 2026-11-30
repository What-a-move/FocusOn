/**
 * 다시 동의할 때 미리 체크할 항목이다. 서버에 동의로 남아 있고 지금 보여 주는 문서 버전과 같은 것만 고른다.
 * 버전이 다르면 새 문서에 다시 동의받아야 한다.
 */
export function grantedConsents(
  items: readonly { type: string; granted: boolean; version: string | null }[],
  documentVersion: string,
): { required: string[]; camera: boolean } {
  const current = items.filter((item) => item.granted && item.version === documentVersion).map((item) => item.type)
  return { required: current.filter((type) => type !== 'CAMERA_ANALYSIS'), camera: current.includes('CAMERA_ANALYSIS') }
}
