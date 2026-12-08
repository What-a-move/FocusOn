# 새 worktree의 Electron 설치 경쟁

## 기본 정보

- 발생일: 2026-12-08
- 대상: Desktop의 팀 피드백 작업([#555](https://github.com/What-a-move/FocusOn/issues/555))
- 상태: 해결

## 재현과 증상

1. 새 worktree에서 의존성을 설치한다.
2. Electron 바이너리를 처음 불러오는 상태에서 `pnpm test:electron`을 실행한다.
3. 여러 테스트 프로세스가 Electron 44.1.0을 동시에 초기화하면 같은 앱 디렉터리에 압축을 푸는 과정에서 `File exists (os error 17)`이 발생한다.

## 해결과 확인

- 테스트 시작 전에 한 프로세스에서 `node -p "require('electron')"`을 실행해 바이너리 경로가 반환되는지 확인했다.
- 설치가 끝난 뒤 테스트를 다시 실행했다. 제품 코드와 의존성 잠금 파일은 수정하지 않았다.
