'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import type { AuthSessionSnapshot } from '../../electron/shared/auth-contract.cjs'
import { clearOtherSessionPresets } from '../api/session-api'

export function SessionPresetCleanup() {
  const floating = usePathname()?.startsWith('/floating') ?? false

  useEffect(() => {
    const auth = window.focusOn?.auth
    if (floating || !auth) return
    let active = true
    let revision = -1
    const clear = (snapshot: AuthSessionSnapshot) => {
      if (!active || snapshot.revision <= revision) return
      revision = snapshot.revision
      if (snapshot.status === 'SIGNED_OUT') clearOtherSessionPresets(null)
      else if (snapshot.status === 'SIGNED_IN' && snapshot.user) clearOtherSessionPresets(snapshot.user.userId)
    }
    const unsubscribe = auth.onSessionChanged(clear)
    // 첫 조회의 SIGNED_OUT은 Keychain 복구 전일 수 있다. 로그아웃 이벤트가 왔을 때만 비운다.
    void auth.getSession().then((result) => {
      if (result.success && result.data.status === 'SIGNED_IN') clear(result.data)
    }).catch(() => {})
    return () => {
      active = false
      unsubscribe()
    }
  }, [floating])

  return null
}
