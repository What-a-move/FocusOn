# Desktop 개발 중 오류 보고서

## 오류 기본 정보

- 오류 번호: TEST-ELECTRON-01
- 오류 식별명: desktop-test-electron-install-race
- 기능명: Desktop 테스트·CI
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-17
- 작성자: jae1
- 심각도: 보통
- 상태: 해결
- 관련 Issue·PR: #641

## 오류 제목

`pnpm test:electron`이 Electron 바이너리 동시 설치 충돌(os error 17)로 간헐 실패한다

## 실행 환경

- macOS 버전: 26.6.1 (재현), macOS CI 러너 (발생)
- Mac 모델·칩: -
- Electron 버전: 44.1.0
- Node.js·pnpm: Node 24.14.1 · pnpm 11.19.0
- 화면 기록 권한: -
- 카메라 권한: -

## 재현 방법

1. 새 worktree에서 `pnpm install --frozen-lockfile`을 실행한다.
2. `apps/desktop/node_modules/electron/dist`가 없는 것을 확인한다.
3. `apps/desktop`에서 `pnpm test:electron`을 실행한다.

## 기대 결과

- 전체 테스트 통과.

## 실제 결과

- 일부 테스트 파일이 실패하고 `dist`가 깨진다. 이후 재실행하면 통과한다.

## 오류 메시지

```text
Downloading Electron binary...
Error: failed to create directory '<repo>/node_modules/.pnpm/electron@44.1.0.../electron/dist/Electron.app/Contents/Resources/zh_CN.lproj': File exists (os error 17)
```

## 원인 및 해결

- 제시됐던 원인(반증): `pnpm-workspace.yaml`의 `allowBuilds`에 electron이 없어 postinstall이 실행되지 않는다. 설치된 electron 44.1.0의 `package.json`에 `scripts`가 없어 실행할 postinstall이 없다. `electron: true`를 넣고 `node_modules`를 지워 다시 설치해도 `dist`가 생기지 않았다. 같은 설치에서 `unrs-resolver` postinstall은 실행돼 `allowBuilds`가 pnpm 11.19.0에서 동작하는 키임은 실행으로 확인했다(pnpm 문서는 확인하지 않음).
- 실제 원인: electron의 `index.js`는 `dist`가 없으면 `require('electron')` 시점에 `install.js`를 실행해 바이너리를 내려받는다. `node --test`가 테스트 파일을 병렬 프로세스로 실행해 여러 프로세스가 같은 `dist`에 동시에 압축을 풀면서 충돌한다. `dist`를 지운 로컬 실행 1회에서 같은 오류가 여러 파일에서 나왔다.
- 추정: CI 실패(frontend-ci run 49967054022, 단계 `Test (Electron main + Swift helper build)`)가 같은 원인이라는 것은 같은 단계·같은 증상으로 보는 추정이다. 이전 CI 로그는 대부분 만료돼 오류 코드를 직접 다시 확인하지 못했다. `os error 17` 문구가 압축 해제 모듈에서 나온다는 점도 추정이다.
- 해결 방법: `apps/desktop/package.json`의 `test:electron`이 테스트 전에 `install-electron`(electron 패키지의 `install.js`)을 한 번 실행한다. 이미 설치돼 있으면 바로 종료한다. frontend-ci.yml과 desktop-release.yml 모두 `pnpm --filter @focuson/desktop test:electron`을 호출하므로 두 워크플로와 로컬이 함께 해결된다.
- 변경 파일: `apps/desktop/package.json`
- 이미 깨진 `dist` 복구: `apps/desktop/node_modules/electron/dist`와 `path.txt`를 지우고 `test:electron`을 다시 실행한다. `pnpm-workspace.yaml`과 `pnpm-lock.yaml`은 바뀌지 않았다.

## 확인 결과

- [x] 같은 방법으로 재현되지 않는다. 매 회 `dist`·`path.txt`를 지우고 `pnpm test:electron`을 1회씩 순차 3번 실행해 모두 통과(338 pass, 0 fail, `os error` 0건)했다.
- [ ] 권한 허용·거부 양쪽을 확인했다. 해당 없음.
- [ ] 앱 재실행 후 정상 동작한다. 해당 없음.
- [x] 관련 기능의 회귀가 없다. `dist`가 있는 상태에서 4번째 실행도 통과했다.

## 재발 방지 및 남은 작업

- 별도 테스트는 추가하지 않았고 `test:electron` 스크립트가 가드다.
- 수정 PR의 CI 결과는 PR에서 확인한다.
