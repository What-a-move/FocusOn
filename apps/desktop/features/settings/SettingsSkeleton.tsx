import type { CSSProperties } from 'react'

/** 모양만 보이는 자리표시. 실제 컴포넌트와 같은 클래스를 써서 높이가 같다. 읽는 쪽에는 숨기고 한 줄만 알린다. */
export const Skel = ({ w, h = 16, round }: { w: number | string; h?: number | string; round?: boolean }) =>
  <i className="fo-skel" aria-hidden="true" style={{ width: w, height: h, ...(round ? { borderRadius: 99 } : null) } as CSSProperties} />

export const SkelStatus = ({ text }: { text: string }) => <span className="fo-skel-sr" role="status">{text}</span>

const Row = ({ w }: { w: number }) => <div className="fo-row"><div className="fo-row-copy"><Skel w={w} h={18} /></div><Skel w={54} h={32} round /></div>

/** 집중 탭(알림 정도·방식·휴식 제안)과 목표·기록 탭(목표 카드·회고·미리 알림)의 로딩 모양 */
export function FocusSkeleton({ targets }: { targets?: boolean }) {
  if (targets) return <>
    <SkelStatus text="목표 설정을 불러오고 있어요." />
    <div className="fo-goal-cards" aria-hidden="true">
      {[0, 1].map((key) => <div className="fo-card fo-goal" key={key}>
        <Skel w={72} h={20} /><div className="fo-dial"><Skel w={44} h={44} round /><Skel w={84} h={40} /><Skel w={44} h={44} round /></div>
        {key === 1 && <Skel w="100%" h={44} />}
      </div>)}
    </div>
    <div className="fo-card" aria-hidden="true"><Row w={120} /><Row w={190} /></div>
  </>
  return <>
    <SkelStatus text="집중 설정을 불러오고 있어요." />
    <div className="fo-group" aria-hidden="true">
      <div className="fo-group-title"><Skel w={150} h={22} /></div>
      <div className="fo-level-tiles">
        {[0, 1, 2].map((key) => <div className="fo-level-tile" key={key}>
          <Skel w="clamp(64px, 13vh, 120px)" h="clamp(64px, 13vh, 120px)" /><Skel w={64} h={20} /><Skel w="80%" h={14} /><Skel w="60%" h={14} />
        </div>)}
      </div>
    </div>
    <div className="fo-group" aria-hidden="true">
      <div className="fo-group-title"><Skel w={90} h={22} /></div>
      <div className="fo-chips">{[96, 104, 88].map((w) => <Skel key={w} w={w} h={46} round />)}</div>
    </div>
    <div className="fo-card" aria-hidden="true"><Row w={170} /></div>
  </>
}

/** 제외 목록 줄 모양 (.fo-ex-item과 같은 높이) */
export function ListSkeleton({ rows = 3, text }: { rows?: number; text: string }) {
  return <>
    <SkelStatus text={text} />
    <ul className="fo-ex-list" aria-hidden="true">
      {Array.from({ length: rows }, (_, key) => <li className="fo-ex-item is-skel" key={key}>
        <Skel w={40} h={40} /><div className="fo-item-copy"><Skel w={`${48 - key * 8}%`} h={16} /></div>
      </li>)}
    </ul>
  </>
}
