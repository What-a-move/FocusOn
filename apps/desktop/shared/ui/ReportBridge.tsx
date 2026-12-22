import Image from 'next/image'
import Link from 'next/link'
import '../styles/settings-shell.css'
import '../styles/session-result.css'

/**
 * 집중이 끝난 순간부터 리포트가 준비될 때까지 이어 보이는 화면. 집중 화면과 리포트 화면이 똑같이 그려 이동이 보이지 않는다.
 * 포키 자리는 리포트 머리와 같다. entering은 집중 화면에서 처음 나타날 때만 준다.
 */
export function ReportBridge({ abandoned, entering = false }: { abandoned: boolean; entering?: boolean }) {
  return <main className="fo-settings fo-report-standalone" aria-busy="true">
    <div className={`fo-report is-bridged${entering ? ' is-entering' : ''}`}>
      <div className="fo-report-page">
        <div className="fo-report-top">
          <div className="fo-report-hero">
            <Image src={abandoned ? '/design/poki-thinking.webp' : '/design/poki-celebrate.webp'} alt="" width={172} height={172} priority decoding="sync" />
            <div role="status">
              <p className="fo-report-bubble">{abandoned ? '집중이 자동으로 끝났어' : '수고했어!'}</p>
              <span className="fo-report-sub"><span className="fo-report-slow">리포트를 준비하고 있어요.</span></span>
            </div>
          </div>
        </div>
      </div>
      {!entering && <div className="fo-report-foot fo-report-slow">
        <div className="fo-report-foot-inner"><Link className="fo-text-button" href="/records/">기록으로</Link></div>
      </div>}
    </div>
  </main>
}
