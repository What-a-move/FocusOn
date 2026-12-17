/** 화면에 쓰는 분 표기는 내림이다(홈·기록·리포트 공통). 반올림하면 같은 값이 화면마다 달라진다. */
export const wholeMinutes = (ms: number) => Math.floor(ms / 60_000)
