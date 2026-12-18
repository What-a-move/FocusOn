import type { UpdateErrorCode, UpdateSnapshot, UpdatesApi, UpdateStatus } from '../../electron/shared/update-contract.cjs'

export type { UpdateErrorCode, UpdateSnapshot, UpdateStatus }

export type ApiError = { code: string; retryable: boolean }
export type ApiResult<T> = { success: true; data: T } | { success: false; error: ApiError }

const UNAVAILABLE = { success: false, error: { code: 'LOCAL_APP_ERROR', retryable: true } } as const

async function viaUpdates<T>(call: (api: UpdatesApi) => Promise<ApiResult<T>>): Promise<ApiResult<T>> {
  const api = typeof window === 'undefined' ? undefined : window.focusOn?.updates
  if (!api) return UNAVAILABLE
  try {
    return await call(api)
  } catch {
    return UNAVAILABLE
  }
}

export const updateApi = {
  getState: () => viaUpdates((api) => api.getState()),
  checkForUpdates: () => viaUpdates((api) => api.checkForUpdates()),
  downloadUpdate: () => viaUpdates((api) => api.downloadUpdate()),
  installUpdate: () => viaUpdates((api) => api.installUpdate()),
  dismiss: () => viaUpdates((api) => api.dismiss()),
  openReleasePage: () => viaUpdates((api) => api.openReleasePage()),
  onStateChanged(listener: (snapshot: UpdateSnapshot) => void): () => void {
    const api = typeof window === 'undefined' ? undefined : window.focusOn?.updates
    if (!api) return () => {}
    return api.onStateChanged(listener)
  },
}
