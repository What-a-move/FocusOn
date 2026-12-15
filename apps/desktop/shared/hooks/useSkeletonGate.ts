import { useEffect, useRef, useState } from 'react'
import { useBody, useBodyPending } from '../ui/BodyGate'
import { createSkeletonGate, type SkeletonGate } from '../lib/skeleton-gate'

/**
 * pending이 delayMs 넘게 이어질 때만 true. 그 전에는 false라 호출하는 쪽은 자리만 두고, 켜진 뒤에는 holdMs 유지한다.
 * 호출하는 쪽은 "pending이거나 true인 동안" 모양을 그리고(오류는 바로 오류 화면), true일 때만 보이게 한다.
 * 화면 이동 문(BodyGate) 안에서는 문이 열린 뒤에만 센다. 문이 닫힌 동안은 문이 점 하나로 대신 기다리고, 준비 여부는 문에 알린다.
 */
export function useSkeletonGate(pending: boolean, delayMs?: number, holdMs?: number): boolean {
  const body = useBody()
  useBodyPending(pending)
  const live = pending && (!body || !!body.stats)
  const [show, setShow] = useState(false)
  const gate = useRef<SkeletonGate | null>(null)
  useEffect(() => {
    const next = createSkeletonGate(setShow, delayMs, holdMs)
    gate.current = next
    next.set(live)
    return () => { next.dispose(); gate.current = null }
    // live는 아래 효과가 다룬다. 타이밍 값이 바뀔 때만 새로 만든다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delayMs, holdMs])
  useEffect(() => { gate.current?.set(live) }, [live])
  return show
}
