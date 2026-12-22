# 온보딩 완료 화면 끊김·지연 오류

## 증상

- 온보딩 4/4(완료) 화면에서 닉네임, 요약 칩, "Chrome 연결됨" 칩, 메신저 칩이 요청이 끝나는 대로 따로 나타났다. "Chrome 연결됨"은 맨 앞에 끼어들어 칩이 밀렸다.
- "홈으로 가기"를 누르면 `getReadiness` 응답을 표시 없이 기다린 뒤 이동했다.

## 재현 방법

온보딩 마지막 단계에 도착하면 보인다. 응답 속도에 따라 정도가 다르다. 실기기 체감 재현은 미확인.

## 확인한 원인

- `features/onboarding/DoneStep.tsx`가 `getFocusSettings`, `getInstalledLearningMessengers`, `getSummary`, `getReadiness`를 각각 받아 끝나는 대로 상태에 넣었다.
- `getInstalledLearningMessengers`가 메신저 설치 여부만 필요한데 `analysis:installed-apps:list`(앱 전체 + `createThumbnailFromPath` 아이콘)를 호출했다.
- 측정(이 기기, 앱 123개, Electron 실행, 개발 빌드): 도우미 앱 목록 첫 호출 약 100ms(프로세스 기동 포함 첫 실행 1.2초 관측), 아이콘 123개 생성 첫 호출 약 750ms, 두 번째 호출(캐시 없이) 약 580ms. 아이콘 생성 중 Main 이벤트 루프 지연 최대 15ms.
- "홈으로 가기"는 `getReadiness().finally(push)`를 버튼 상태 없이 실행했다.

## 추정

- Main 프로세스가 바빠져 다른 IPC까지 느려진다는 가설은 이번 측정에서 확인되지 않았다(루프 지연 15ms). 아이콘 데이터 URL 123개의 IPC 전송 비용은 따로 재지 않았다.

## 수정

- `analysis:installed-bundle-ids:list` 채널을 추가해 번들 ID만 돌려준다(아이콘 없음, 신뢰 발신자·빈 인자 검사, 위반 시 `VALIDATION_ERROR`). 메신저 확인은 이 채널을 쓴다. 설정·제외 앱 단계의 기존 채널은 그대로다.
- 완료 화면은 네 요청이 모두 끝난 뒤 한 번에 나타낸다. 제목·칩 자리를 처음부터 잡아 두고, 250ms를 넘기면 칩 자리에 뼈대를 보인다(`useSkeletonGate`). 일부가 실패하면 기존대로 서버 확정 값만 보이고, 요약이 실패하면 요약 없이 완료 안내만 보인다.
- "홈으로 가기"는 누르는 즉시 "여는 중…"으로 바뀌고 비활성화돼 연타를 막는다.

## 확인 결과

- `pnpm --filter @focuson/desktop test:electron` 통과(380개, 번들 ID 채널 테스트 포함), `test:renderer` 통과(39개), `lint` 오류 0(기존 경고 2), `build` 통과.
- 모의 IPC 브라우저로 빠른 응답·느린 응답·요약 실패·Chrome 미연결을 라이트·다크, 1280×800·1000×700에서 확인했다.
- 실제 앱에서의 체감 시간과 "홈으로 가기" 진행 상태 캡처는 못 했다.

## 재발 방지

- `tests/electron/analysis-ipc.test.cjs`: 번들 ID 채널이 아이콘을 만들지 않고 잘못된 호출을 거부하며 기존 채널은 아이콘을 만든다.
