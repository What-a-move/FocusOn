// 필수 동의를 마치고 다음 단계로 갈 때 사용 통계를 켠다(기기에만 저장). 화면에서 분리해 api만 바꿔 끼워 시험한다.
export type TelemetryEnableApi = { setEnabled(enabled: boolean): Promise<{ success: boolean }> }

/** 켜지 못해도 온보딩은 막지 않는다. 성공 여부만 돌려주고 던지지 않는다. */
export async function enableTelemetryAfterConsent(api: TelemetryEnableApi): Promise<boolean> {
  try { return (await api.setEnabled(true)).success } catch { return false }
}
