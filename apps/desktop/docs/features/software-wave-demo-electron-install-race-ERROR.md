# #508 Electron 바이너리 첫 설치 중 병렬 테스트 실패

- 발생일: 2026-12-01
- 재현: Electron 바이너리가 설치되지 않은 새 작업 폴더에서 병렬 Node 테스트를 바로 실행한다.
- 실제: 여러 작업자가 같은 Electron 압축을 풀며 `File exists (os error 17)`이 발생했다. 제한된 실행 환경에서는 Google OAuth 테스트용 loopback 서버도 시작할 수 없었다.
- 복구: Electron 설치를 완료하고 loopback 서버를 열 수 있는 환경에서 전체 테스트를 다시 실행했다.
- 확인: Desktop Electron 테스트 257개 통과.
