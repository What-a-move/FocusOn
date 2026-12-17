# macOS 배포 서명과 공증

[이슈 #271](https://github.com/What-a-move/FocusOn/issues/271)의 배포 절차다. 현재 설치본은 Apple 실리콘(arm64)용이다. Xcode 26 이상과 팀의 Developer ID Application 인증서 및 개인 키가 필요하다.

## 서명된 DMG 만들기

저장소 루트에서 시작한다. `FOCUSON_API_BASE_URL`과 `FOCUSON_GOOGLE_CLIENT_ID`는 실제 배포 환경 값을 사용한다. Google Client ID는 공개 식별자다. Apple 공증 암호는 앱 설정에 넣지 않는다.

```bash
cd apps/desktop
export FOCUSON_API_BASE_URL='https://52-78-101-202.sslip.io'
export FOCUSON_GOOGLE_CLIENT_ID='<배포용 Google Client ID>'
export CSC_NAME='Gyeongbuk Software Highschool (QLF22M2925)'
export FOCUSON_WIDGET_APP_GROUP='QLF22M2925.com.focuson.desktop'
pnpm dist --config electron-builder.release.yml --publish never
```

결과는 `release/distribution/FocusOn-<버전>-arm64.dmg`에 생성된다. 카메라 권한(`resources/entitlements.mac.plist`의 `com.apple.security.device.camera`)이 빠지면 Hardened Runtime에서 카메라 분석이 동작하지 않는다. 배포 설정은 Electron 앱, Swift 도우미, 위젯, DMG에 Developer ID 서명을 적용한다. Hardened Runtime은 macOS가 앱 실행 중 코드 주입 등을 제한하는 보호 기능이다.

## Apple 공증과 확인

처음 한 번, 터미널에서 팀 Apple 계정의 앱 전용 암호를 입력해 키체인에 저장한다. `FocusOn`은 이 Mac에서 공증 자격 증명을 불러올 때 쓰는 이름이다. [Apple 공증 작업 절차](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow/)

```bash
xcrun notarytool store-credentials FocusOn --apple-id '<팀 Apple ID>' --team-id QLF22M2925
```

아래 예시에서 파일 이름은 실제 빌드 결과에 맞춘다. Apple은 제출한 DMG와 그 안의 앱을 함께 검사한다. [Apple 공증 제출 안내](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow/)

```bash
dmg=release/distribution/FocusOn-0.1.0-arm64.dmg
codesign --verify --strict --verbose=2 "$dmg"
codesign --verify --deep --strict --verbose=2 release/distribution/mac-arm64/FocusOn.app
xcrun notarytool submit "$dmg" --keychain-profile FocusOn --wait
```

제출 결과가 `Accepted`이면 같은 터미널에서 공증 티켓을 DMG에 붙이고 검사한다.

```bash
xcrun stapler staple "$dmg"
xcrun stapler validate "$dmg"
spctl --assess --type open --context context:primary-signature --verbose=4 "$dmg"
```

`Invalid`이면 제출 ID로 `xcrun notarytool log <제출 ID> --keychain-profile FocusOn`을 실행해 실패한 파일을 확인한다.

배포 전에 DMG에서 앱을 설치하고, 더블클릭으로 실행되는지, Google 로그인이 되는지, 화면 기록·알림과 선택 카메라 권한이 동작하는지 확인한다. 기존 설치본에서 업데이트할 때는 권한과 로그인 유지 여부도 확인한다.

## CI 릴리스 가드

`.github/workflows/desktop-release.yml`은 공개 릴리스(`v*` 태그 푸시 또는 수동 실행 `publish=true`)에서 아래 조건을 어기면 실패한다.

- `CSC_LINK`·`CSC_KEY_PASSWORD`가 없으면 실패한다. 임시(ad-hoc) 서명으로 이어 가지 않는다.
- `APPLE_ID`·`APPLE_APP_SPECIFIC_PASSWORD`·`APPLE_TEAM_ID` 중 하나라도 없으면 실패한다.
- 릴리스 커밋이 `origin/main` 또는 `origin/dev`에 포함돼 있지 않으면 실패한다.

수동 실행 `publish=false`(드라이런)는 서명·공증 시크릿이 없어도 경고만 하고 임시 서명으로 빌드한다. 위젯 `Info.plist`의 버전은 빌드할 때 앱 버전으로 채워진다.

## 크래시 덤프

앱이 네이티브 수준으로 죽으면 기기에만 덤프가 남고 서버로 보내지 않는다. 설치한 앱의 위치는 `~/Library/Application Support/FocusOn/Crashpad/pending`이다. 이슈를 보고할 때 이 폴더의 최신 `.dmp`를 직접 전달한다. 덤프에는 화면 제목 같은 정보가 섞일 수 있으니 신뢰하는 담당자에게만 준다. 지우려면 `Crashpad` 폴더 안의 `.dmp`를 삭제하면 되고, 30일이 지났거나 최신 5개 밖의 것은 앱이 시작할 때 지운다.

## GitHub 릴리즈

확장 프로그램은 같은 서버 주소로 빌드해 zip으로 함께 올린다(웹 스토어 등록 전까지 압축해제 로드 방식).

```bash
cd apps/extension
NEXT_PUBLIC_FOCUSON_API_BASE_URL='https://52-78-101-202.sslip.io' pnpm build
(cd out && zip -qr ../focuson-extension.zip .)
gh release upload v<버전> ../desktop/release/distribution/FocusOn-<버전>-arm64.dmg focuson-extension.zip
```
