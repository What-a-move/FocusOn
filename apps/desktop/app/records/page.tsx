import { Records } from '../../features/records/Records'
import { BodyGateProvider } from '../../shared/ui/BodyGate'

export default function RecordsPage() {
  // 로딩 훅이 Records 안에 있어 문 상태는 화면 바깥에서 만든다.
  return <BodyGateProvider><Records /></BodyGateProvider>
}
