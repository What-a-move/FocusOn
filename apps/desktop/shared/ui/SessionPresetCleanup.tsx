'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import type { AuthSessionSnapshot } from '../../electron/shared/auth-contract.cjs'
import { clearOtherSessionPresets } from '../api/session-api'
import { homeMemory } from '../lib/home-memory'

export function SessionPresetCleanup() {
  const floating = usePathname()?.startsWith('/floating') ?? false

  useEffect(() => {
    const auth = window.focusOn?.auth
    if (floating || !auth) return
    let active = true
    let revision = -1
    const clear = (snapshot: AuthSessionSnapshot) => {
      // 홈이 아닌 화면에 있어도 로그아웃·계정 전환이면 홈에서 먼저 그릴 값을 지운다.
      if (active) homeMemory.observe(snapshot)
      if (!active || snapshot.revision <= revision) return
      revision = snapshot.revision
      if (snapshot.status === 'SIGNED_OUT') clearOtherSessionPresets(null)
      else if (snapshot.status === 'SIGNED_IN' && snapshot.user) clearOtherSessionPresets(snapshot.user.userId)
    }
    const unsubscribe = auth.onSessionChanged(clear)
    // getSession은 Keychain 복구가 끝난 뒤의 상태를 반환한다.
    void auth.getSession().then((result) => {
      if (result.success) clear(result.data)
    }).catch(() => {})
    return () => {
      active = false
      unsubscribe()
    }
  }, [floating])

  return null
}
