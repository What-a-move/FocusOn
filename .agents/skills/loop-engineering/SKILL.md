---
name: loop-engineering
description: Run a small FocusOn repository change through a deterministic check and a separate review when the user asks for independent verification or a bounded fix-and-recheck loop.
---

# 독립 검증 루프

1. 작업 범위, 완료 조건, 재현 가능한 테스트 명령을 구현 전에 적는다. 각 조건을 어떤 테스트나 검토로 확인할지 정한다.
2. 변경을 구현하고 커밋 전에 `bash .agents/skills/loop-engineering/scripts/verify.sh <테스트 명령과 인자>`를 실행한다. 명령이 여러 개면 각각 실행하고 종료 상태를 기록한다.
3. 별도 검증자에게 이슈의 완료 조건, 변경분을 볼 수 있는 경로, 재현 명령을 전달한다. 검증자는 직접 실행하고 차단 문제를 파일·줄과 재현 근거로 보고한다. 별도 검증자를 배정할 수 없으면 독립 검증 대기로 기록한다.
4. 차단 문제만 고친다. 수정마다 같은 명령과 별도 검토를 다시 실행한다. 기본 수정 한도는 두 차례다. 한도에 도달하거나 테스트 환경이 막히면 남은 문제와 마지막 확인 결과를 보고한다.

성공 기준은 정한 테스트가 모두 통과하고 별도 검증자의 차단 문제가 해소된 상태다. [실행 예시와 시범 절차](../../../docs/plans/loop-engineering.md)를 참고한다.
