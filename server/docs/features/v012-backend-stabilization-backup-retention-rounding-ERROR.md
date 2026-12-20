# Backend 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 기능명: v012-backend-stabilization
- 발생 일시: 2026-12-20 (PR 리뷰에서 확인)
- 작성자: 박진욱 (Claude 수정)
- 심각도: 낮음
- 상태: 해결
- 관련 Issue·PR: #681 · PR #682

## 오류 제목

- 백업 35일 보존이 실제로 36일 가까이 남음

## API 정보

- 대상: -(배포 스크립트)

## 재현 방법

1. 35.5일 된 focuson-*.dump가 있는 상태에서 배포한다

## 기대 결과

- 35일이 넘은 백업은 삭제

## 실제 결과

- `find -mtime +35`는 36일 이상만 고르므로 남는다

## 원인 및 해결

- 확인한 원인: `server/scripts/deploy_ec2.sh`의 `-mtime` 일 단위 내림
- 추정: -
- 해결 방법: `-mmin +$((BACKUP_RETENTION_DAYS * 1440))`로 분 단위 비교
- 변경 파일: `server/scripts/deploy_ec2.sh`

## 확인 결과

- [x] `./gradlew build --no-daemon` (H2, checkstyle 포함) 통과
- [ ] PostgreSQL 테스트: 못 함(로컬) → PR CI로 확인

## 재발 방지 및 남은 작업

- 없음. 정리가 배포 성공 시에만 도는 문제는 NEXT_TASK로 분리
