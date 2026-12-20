# Backend 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 기능명: v012-backend-stabilization
- 발생 일시: 2026-12-20 (PR 리뷰에서 확인)
- 작성자: 박진욱 (Claude 수정)
- 심각도: 보통
- 상태: 해결
- 관련 Issue·PR: #681 · PR #682

## 오류 제목

- 최소 앱 버전 설정 시 오래된 앱이 서버 로그아웃·계정 삭제를 못 함

## API 정보

- 대상: POST /api/v1/auth/refresh (FOCUSON_MINIMUM_APP_VERSION 설정 시)

## 재현 방법

1. 최소 버전을 설정한다
2. 그보다 낮은 Desktop에서 access token이 만료된 상태로 로그아웃 또는 계정 삭제를 누른다

## 기대 결과

- 서버 로그아웃·계정 삭제가 끝난다

## 실제 결과

- 선행 토큰 갱신이 426이라 로그아웃은 로컬 정리만 되고 계정 삭제는 실패한다

## 원인 및 해결

- 확인한 원인: `AppVersionFilter` 면제 목록에 토큰 갱신이 없었다
- 추정: -
- 해결 방법: `POST /api/v1/auth/refresh`를 면제. 갱신한 토큰으로도 그 밖의 API는 계속 426이라 차단은 유지된다. `docs/API_CONTRACT.md` 면제 목록 갱신
- 변경 파일: `AppVersionFilter.java`, `AppVersionFilterTests.java`, `docs/API_CONTRACT.md`

## 확인 결과

- [x] `./gradlew build --no-daemon` (H2, checkstyle 포함) 통과
- [ ] PostgreSQL 테스트: 못 함(로컬) → PR CI로 확인

## 재발 방지 및 남은 작업

- 면제 경로 테스트에 refresh 추가
