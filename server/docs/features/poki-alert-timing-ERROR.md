# Backend 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: #487
- 기능명: 포키 이탈 알림
- 발생 일시: 2026-11-30 (배포 서버 QA)
- 작성자: Backend
- 심각도: 높음
- 상태: 해결 (배포 후 실계정 확인 전)
- 관련 Issue·PR: #487, FE #486

## 오류 제목

- 적극 모드 알림이 기준 30초보다 늦게 뜸

## 실행 환경

- Spring Boot, 배포 서버

## API 정보

- Method: GET
- Endpoint: `/api/v1/sessions/{sessionId}/interventions`
- 요청 조건: 적극 모드, 무관 화면을 계속 봄
- 응답 상태 코드: 200

## 재현 방법

1. 적극 모드로 집중을 시작한다.
2. 무관한 화면을 계속 본다.

## 기대 결과

- 화면을 보기 시작하고 30초가 지나면 알림 조회에 이탈 알림이 담긴다.

## 실제 결과

- FE 관측 기준 약 50~60초 뒤에 담김.

## 원인 및 해결

- 실제 원인: 딴짓 시간을 분석 완료 시각부터 셌고, 경과 시간은 heartbeat에서만 평가했다.
- 해결 방법: 구간 시작을 `observedAt`으로 맞추고, 알림 조회 때도 평가한다.
- 변경 파일: `OffTaskTimeline`, `InterventionPolicyService`, `HeartbeatPolicyEvaluator`, `InterventionController`

## 확인 결과

- [ ] 동일 요청으로 재현되지 않는다. (배포 후 확인)
- [x] 시작 시각 보정(이른 값·미래 값·재분석)을 단위 테스트로 확인했다.
- [x] runner Desktop 조회에서 알림이 한 번만 생기는 것을 통합 테스트로 확인했다.
- [x] 백엔드 전체 테스트(H2)와 Checkstyle 통과.

## 재발 방지 및 남은 작업

- 배포 후 FE #486 빌드로 알림 시간을 잰다.
