import { Agent } from 'undici'

// 읽기·쓰기 모두 같은 연결 풀을 써서 하트비트 같은 10초 주기 쓰기도 연결을 재사용한다.
// 비멱등 요청도 안전하다: undici는 RetryAgent를 쓰지 않는 한 보낸 요청을 다시 보내지 않고,
// 끊긴 소켓에서는 진행 중이던 요청을 오류로 끝낸다(호출부가 NETWORK_UNAVAILABLE로 매핑한다).
export function createApiKeepAliveFetch(): typeof fetch {
  const dispatcher = new Agent({ keepAliveTimeout: 12_000, keepAliveMaxTimeout: 12_000 })
  // Node's bundled types describe an older Undici version than the runtime dispatcher.
  const shared = dispatcher as unknown as NonNullable<RequestInit['dispatcher']>
  return (input, init) => fetch(input, { ...init, dispatcher: shared })
}
