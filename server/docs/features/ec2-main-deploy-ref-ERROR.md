# EC2 main 배포에서 원격 추적 브랜치를 찾지 못함

## 오류 기본 정보

- 발생 일시: 2026-12-18 19:40 KST, 2026-12-19 11:58 KST
- 환경: GitHub Actions, 운영 EC2의 기존 Git 체크아웃
- 관련 이슈: #683
- 증상: EC2 배포 단계 종료 코드 128, 외부 헬스 체크 미실행

## 재현 방법

1. 파일 URI를 사용해 `dev`만 추적하도록 저장소를 단일 브랜치로 clone한다.
2. `git fetch --prune origin main` 다음에 `git checkout -B main origin/main`을 실행한다.
3. `main`이 FETCH_HEAD에만 기록되고 `origin/main`을 찾지 못한다.

## 확인한 원인과 해결

- [실패한 배포](https://github.com/What-a-move/FocusOn/actions/runs/50278178213)와 [재발 배포](https://github.com/What-a-move/FocusOn/actions/runs/50434747795)에 모두 `fatal: 'origin/main' is not a commit and a branch 'main' cannot be created from it`이 남았다.
- 기존 fetch는 원격 추적 브랜치 생성을 명시하지 않는다. 수정 후에는 소스와 배포 전용 대상 ref를 함께 지정한다. 과거 실행이 참조하는 `origin/main`은 건드리지 않는다.
- 자동·수동 운영 배포는 `main`으로 제한하고, Backend·PostgreSQL과 AI CI가 검사한 SHA를 SSH로 전달한다. 같은 SHA를 확인한 뒤에만 체크아웃하고 배포한다.

## 검증 범위

- 임시 단일 브랜치 clone에서 기존 실패를 재현했다. 수정 후 검증된 SHA만 체크아웃하고, SHA가 없거나 다르면 인프라 명령 실행 전에 중단하는지 검증했다.
- 운영 EC2의 실제 체크아웃과 배포 결과는 main 반영 후 확인한다.
