import { Agent } from 'undici'

export function createReadKeepAliveFetch(): typeof fetch {
  const dispatcher = new Agent({ keepAliveTimeout: 12_000, keepAliveMaxTimeout: 12_000 })
  return (input, init) => {
    if (init?.method !== 'GET') return fetch(input, init)

    // Node's bundled types describe an older Undici version than the runtime dispatcher.
    return fetch(input, {
      ...init,
      dispatcher: dispatcher as unknown as NonNullable<RequestInit['dispatcher']>,
    })
  }
}
