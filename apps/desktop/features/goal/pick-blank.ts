/** 할 일 고르기를 아무것도 그리지 않을 때. 첫 조회가 짧거나(250ms 게이트 전), 열린 할 일이 0개로 확인돼 작성 화면으로 넘어가는 중이다. */
export function pickBlank(input: { view: 'pick' | 'finished'; first: boolean; settled: boolean; showShell: boolean; noGoalsOnServer: boolean }): boolean {
  return input.view === 'pick' && ((input.first && !input.settled && !input.showShell) || input.noGoalsOnServer)
}
