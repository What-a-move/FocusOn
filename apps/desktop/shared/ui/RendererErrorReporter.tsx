'use client'

import { useEffect } from 'react'
import { telemetryEvents } from '../api/telemetry-api'

/** 잡히지 않은 화면 오류를 기존 코드 LOCAL_APP_ERROR 하나로만 센다. 오류 메시지·스택은 읽지 않는다. */
export function RendererErrorReporter() {
  useEffect(() => {
    const report = () => telemetryEvents.rendererError('LOCAL_APP_ERROR')
    window.addEventListener('error', report)
    window.addEventListener('unhandledrejection', report)
    return () => { window.removeEventListener('error', report); window.removeEventListener('unhandledrejection', report) }
  }, [])
  return null
}
