# macOS Electron 프레임워크 반복 서명 오류

- 기능 Desktop 메뉴바·WidgetKit 목표 진행률
- 관련 [이슈 #412](https://github.com/What-a-move/FocusOn/issues/412)
- 상태 복구 완료

## 재현과 결과

전체 Developer ID 서명을 다시 실행하는 중 Electron Framework의 `Versions/Current/Electron Framework`에서 `internal error in Code Signing subsystem`이 반환됐다. 동일 인증서로 처음 만든 시험 앱의 전체 서명 검증은 통과했다. 이 작업에서 서명기 내부 원인은 확정하지 않았다.

## 복구와 확인

검증을 통과한 시험 번들의 Electron 서명을 그대로 사용했다. 최종 커밋에서 달라진 WidgetKit 실행 파일을 적용하고 위젯과 본 앱을 같은 Developer ID와 기존 그룹 권한으로 다시 서명했다. 최종 번들에서 엄격한 전체 서명 검증과 실행 파일 코드 구간 비교를 수행한다.
