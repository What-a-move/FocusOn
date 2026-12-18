'use client'

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { createBodyGate, type BodyGate as Gate, type BodyGateStats } from '../lib/body-gate'
import '../styles/body-gate.css'

type Body = { gate: Gate; stats: BodyGateStats | null }
const BodyContext = createContext<Body | null>(null)
/** 지금 이 화면이 문 안에 있는지, 문이 열렸는지(열려야 안의 스켈레톤 시간이 시작된다). 문 밖에서는 null이다. */
export const useBody = () => useContext(BodyContext)

/** 문 상태만 만든다. 본문을 가리는 자리는 BodyRegion이다. 로딩 훅이 같은 컴포넌트 안에 있으면 이쪽을 화면 바깥(page)에 둔다. */
export function BodyGateProvider({ children }: { children: ReactNode }) {
  const [stats, setStats] = useState<BodyGateStats | null>(null)
  const [gate] = useState(() => createBodyGate(setStats))
  useEffect(() => { gate.start(); return () => gate.dispose() }, [gate])
  const value = useMemo(() => ({ gate, stats }), [gate, stats])
  return <BodyContext value={value}>{children}</BodyContext>
}

/**
 * 문이 닫힌 동안 안의 내용은 그려 두되 보이지도 읽히지도 않게 하고, 갈색 점과 상태 안내 한 줄만 보인다.
 * 안의 스켈레톤은 문이 열린 뒤에만 시작하므로 이 점과 겹치거나 열린 직후 남지 않는다.
 */
export function BodyRegion({ children, label = '화면을 불러오고 있어요.' }: { children: ReactNode; label?: string }) {
  const body = useBody()
  const closed = !!body && !body.stats
  return <div className="fo-body-gate" data-state={closed ? 'wait' : 'open'} aria-busy={closed || undefined}
    data-ready-ms={body?.stats?.readyMs ?? undefined} data-open-ms={body?.stats?.openMs ?? undefined}>
    {closed && <div className="fo-body-gate-wait"><span className="fo-wait-dots" role="status" aria-label={label}><i /><i /><i /></span></div>}
    <div className="fo-body-gate-content" inert={closed}>{children}</div>
  </div>
}

/** 한 곳에서 시작하는 화면(탭 등)용: 문과 자리를 함께 둔다. key를 바꾸면 새 이동으로 다시 센다. */
export function BodyGate({ children, label }: { children: ReactNode; label?: string }) {
  return <BodyGateProvider><BodyRegion label={label}>{children}</BodyRegion></BodyGateProvider>
}

/** 안의 어떤 일이 아직 준비되지 않았음을 알린다(pending인 동안). 문 밖에서는 아무 일도 하지 않는다. */
export function useBodyPending(pending: boolean): void {
  const gate = useBody()?.gate
  useEffect(() => (gate && pending ? gate.hold() : undefined), [gate, pending])
}

/** 오류 화면이 보이면 문을 바로 연다. */
export function useBodyFailure(): void {
  const gate = useBody()?.gate
  useEffect(() => { gate?.fail() }, [gate])
}
