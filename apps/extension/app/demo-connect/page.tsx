'use client'

import { useEffect, useRef, useState } from 'react'
import { SiteAccessStep } from '../../features/session/SiteAccessStep'
import { hasSiteAccess } from '../../extension/shared/site-access'
import { getDeviceId, isLinked } from '../../shared/api/extension-auth'
import { submitPairing } from '../../shared/api/pairing-api'
import { parseDemoConnection } from '../../shared/lib/demo-connection'

export default function DemoConnectPage() {
  const started = useRef(false)
  const proceed = useRef<(() => void) | null>(null)
  const [state, setState] = useState<'connecting' | 'permission' | 'failed'>('connecting')

  useEffect(() => {
    if (started.current) return
    started.current = true
    const setup = async () => {
      const input = parseDemoConnection(location.hash)
      history.replaceState(null, '', location.pathname)
      if (!input) { setState('failed'); return }

      const linked = await isLinked()
      if (input.code && (linked || !(await submitPairing(input.code)).success)) { setState('failed'); return }
      const deviceId = await getDeviceId()
      if (!deviceId || !/^\d{1,19}$/u.test(deviceId) || (input.deviceId && (!linked || deviceId !== input.deviceId))) {
        setState('failed')
        return
      }
      proceed.current = () => location.replace(`http://127.0.0.1:${input.port}/focuson-demo/${input.nonce}/${deviceId}`)
      if (await hasSiteAccess()) proceed.current()
      else setState('permission')
    }
    void setup().catch(() => setState('failed'))
  }, [])

  if (state === 'permission') return <SiteAccessStep onGranted={() => proceed.current?.()} />
  return <main className="pairing-stage">
    <section className="pairing-popup" role="status">
      <h1>{state === 'failed' ? '시연용 Chrome에 연결하지 못했어요.' : 'FocusOn을 연결하고 있어요.'}</h1>
      {state === 'failed' && <p>시연에 사용할 Chrome 프로필에서 FocusOn 확장을 확인한 뒤 앱에서 다시 시도해 주세요.</p>}
    </section>
  </main>
}
