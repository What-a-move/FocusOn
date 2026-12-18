# 결과 리포트 — 관측 맥락 Chrome 보호 상태 (#421)

## 변경 요약

- `ObservationContextDtos.Item.chromeGuard`, `ChromeGuard`, `ChromeGuardStatus`.
- `ObservationContextService`: 유효한 Extension 전경일 때 `AnalysisRunRepository.findCurrent(session, extension, context)`로 현재 관측을 골라 상태를 정한다. `remainingMs` = lease 남은 시간. DB 변경 없음.

## 테스트

- `ObservationDeliveryIntegrationTests.chromeGuardFollowsCurrentExtensionObservation`: 관측 전 null → EXCLUDED → EXCLUDED_SITE → PRIVACY_BLOCKED → 일반 관측 CLEAR(응답에 도메인 없음) → Desktop 전경 null.
- `./gradlew build`(H2 + Checkstyle) 통과.

## 남은 제한

- Chrome 내부 페이지·사이트 권한 없음도 `EXCLUDED_SITE`로 보인다(Extension 보호 사유 값 추가 필요).
