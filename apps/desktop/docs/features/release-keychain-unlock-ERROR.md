# Desktop 오류 보고서

## 오류 기본 정보

- 오류 번호: -
- 오류 식별명: release-keychain-unlock
- 기능명: release (macOS 릴리스 워크플로)
- 담당 영역: Frontend(`apps`)
- 대상 앱: Desktop
- 발생 일시: 2026-12-18
- 작성자: Claude
- 심각도: 높음 (릴리스 드라이런·배포 불가)
- 상태: 해결
- 관련 Issue·PR: #655

## 오류 제목

릴리스 워크플로의 electron-builder 서명 단계에서 `set-key-partition-list`가 SecKeychainUnlock 오류로 실패한다.

## 실행 환경

- 러너: GitHub Actions `macos-latest` → 이미지 macos-26-arm64 (macOS 26.7.3, 이미지 20261207.0551.1)
- electron-builder·app-builder-lib: 26.15.3
- Node.js: 24

## 재현 방법

1. 서명 시크릿(`CSC_LINK`, `CSC_KEY_PASSWORD`)과 `APPLE_*`가 설정된 저장소에서 `gh workflow run desktop-release.yml --ref main -f publish=false`를 실행한다.
2. `Package and publish macOS artifacts` 단계에서 실패한다. (run 50311574473, 50307486381 모두 동일)

## 기대 결과

서명·공증 후 `.dmg`, `.zip`, `latest-mac.yml`이 만들어진다.

## 실제 결과

`.p12` 가져오기(`security import ... -P`)는 통과하고, 바로 다음 `set-key-partition-list`에서 실패한다.

## 오류 메시지

```text
Exit code: 1. Command failed: /usr/bin/security set-key-partition-list -S apple-tool:,apple: -s -k *** <tmp>.keychain
security: SecKeychainUnlock: The user name or passphrase you entered is not correct.
```

## 원인 및 해결

- 확인한 원인: `app-builder-lib@26.15.3/out/codeSign/macCodeSign.js` 137줄에서 임시 키체인을 무작위 비밀번호(`keychainPassword`)로 만들지만, 168줄 `set-key-partition-list ... -k`에는 `.p12` 비밀번호(`keyPasswords[i]`)를 넘긴다. `-k`는 키체인 비밀번호여야 하므로 키체인 잠금 해제가 거부된다. 실패한 로그의 `-k` 값이 마스킹돼 값 자체는 직접 대조하지 못했으나 코드 경로로 확정했다.
- 추정: macOS 15 이하 러너는 이 불일치를 통과시켰고 macOS 26 러너가 비밀번호를 검증해 처음 드러났다. 외부 보고도 같은 증상과 원인을 적고 26.16.1 이상에서 고쳐졌다고 한다(electron-userland/electron-builder#10067, overbench/overbench#518, qwts/overlook#1195). 해당 수정 버전의 릴리스 노트는 직접 확인하지 못했다.
- 틀린 추정 1: `.p12` 파일 형식 문제. 같은 `.p12`가 로컬 Mac에서 `create-keychain -p` 방식으로 가져오기와 partition-list 모두 통과했고, 러너에서도 `security import`는 통과했다.
- 틀린 추정 2: `CSC_KEY_PASSWORD`의 특수문자 문제. 영문+숫자 비밀번호로 두 번 다시 올려도 같은 오류였다.
- 해결 방법: 서명 전에 워크플로가 직접 키체인을 만들고(`create-keychain`, `unlock-keychain`, `import`, 키체인 비밀번호로 `set-key-partition-list`, 검색 목록 등록), electron-builder에는 `CSC_LINK`·`CSC_KEY_PASSWORD`를 비우고 `CSC_KEYCHAIN`·`CSC_NAME`만 넘긴다. 단계 종료 시 키체인과 임시 `.p12`를 삭제한다. electron-builder를 26.16.1 이상으로 올리는 방법은 쓰지 않았다.
- 변경 파일: `.github/workflows/desktop-release.yml`

## 확인 결과

- [x] 같은 방법으로 재현되지 않는다.
- [ ] 권한 허용·거부 양쪽을 확인했다. (해당 없음)
- [ ] 앱 재실행 후 정상 동작한다. (해당 없음)
- [ ] 관련 기능의 회귀가 없다. (설치 파일 실행은 못 함)

실행한 명령과 결과:

- `gh workflow run desktop-release.yml --ref fix/655-release-keychain -f publish=false`
  - run 50317120147: 러너 미할당으로 취소 2회, 3회차에서 `Prepare signing keychain` 통과, `Package and publish macOS artifacts`는 `apps/desktop not a file`로 실패. 원인은 빈 문자열 `CSC_LINK`를 electron-builder에 넘긴 것이다(확인한 원인: 로그 `empty password will be used for code signing` 직후 오류). 변수를 아예 넘기지 않게 고쳤다.
  - run 50323522614: 전체 단계 성공. 서명(`executing custom sign`), 공증(`notarization successful`), zip·DMG 생성, `Upload dry-run release artifacts` 성공(파일 6개).
- 로컬 확인: 워크플로 YAML 문법, 신원 이름 추출 `sed` 동작. 설치 파일 실행과 stapling 검증은 못 함.

## 재발 방지 및 남은 작업

- 워크플로 YAML 문법만 로컬에서 확인했다. 동작은 러너 드라이런으로만 확인할 수 있다.
- electron-builder를 올릴 때는 `set-key-partition-list`의 비밀번호 처리 수정 여부를 같이 확인한다.
