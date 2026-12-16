import type { CSSProperties, ReactNode } from 'react'

/** 모양만 보이는 자리표시. 실제 컴포넌트와 같은 클래스를 써서 높이가 같다. 읽는 쪽에는 숨기고 한 줄만 알린다. */
export const Skel = ({ w, h = 16, round }: { w: number | string; h?: number | string; round?: boolean }) =>
  <i className="fo-skel" aria-hidden="true" style={{ width: w, height: h, ...(round ? { borderRadius: 99 } : null) } as CSSProperties} />

export const SkelStatus = ({ text }: { text: string }) => <span className="fo-skel-sr" role="status">{text}</span>

/**
 * 한 화면·패널의 로딩 모양을 한 묶음으로 다룬다. show가 false(useSkeletonGate 지연 전)이면 자리만 두고 보이지 않으며 읽히지도 않는다.
 * 켜지면 aria-busy와 상태 안내 한 줄이 이 묶음에서만 나온다. mixed는 제목처럼 이미 준비된 글자를 계속 보이는 묶음이다.
 */
export function SkelPack({ show, text, mixed, children }: { show: boolean; text?: string; mixed?: boolean; children: ReactNode }) {
  return <div className={`fo-pack${mixed ? ' is-mixed' : ''}`} data-state={show ? 'skeleton' : 'wait'} aria-busy={show || undefined}>
    {show && text && <SkelStatus text={text} />}{children}
  </div>
}
