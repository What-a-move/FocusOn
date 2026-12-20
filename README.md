<div align="center">

<br>

<img src="docs/images/icon.png" alt="FocusOn" width="128">

<br>
<br>

<h1>FocusOn</h1>

**내 목표에 맞게 집중을 이어가다**

목표 하나만 정하면 포키가 곁에서 집중을 도와줍니다.<br>
macOS 앱과 Chrome 확장 프로그램으로 학습 흐름을 살펴보고, 목표에서 벗어나면 알려 주는 학습 보조 서비스입니다.

[**macOS 앱 다운로드**](https://github.com/What-a-move/FocusOn/releases/latest) · [릴리스 내역](https://github.com/What-a-move/FocusOn/releases)

<img src="docs/images/main.jpg" alt="FocusOn 홈 화면" width="800">

</div>

## 소개

- 학습 할 일을 적으면 범위를 정리해 주고, 한 번의 집중에 최대 3개까지 담을 수 있습니다.
- 집중하는 동안 활성 앱과 Chrome 페이지가 할 일과 관련 있는지 살펴봅니다.
- 목표에서 벗어난 시간이 이어지면 포키가 알려 줍니다. 알려 주는 정도와 방식은 직접 고를 수 있습니다.
- 끝나면 시간 흐름 리포트와 핵심 개념을 정리한 학습 노트를 만들어 줍니다.
- 카메라 분석은 선택입니다. 동의한 경우에만 기기 안에서 분석합니다.

## 주요 기능

| 기능 | 설명 |
| --- | --- |
| 할 일 설정 | 할 일을 적으면 범위를 정리하고, 필요하면 질문으로 구체화합니다. |
| 집중 시간 | 5분부터 12시간까지 정하고, 멈추거나 시간을 늘릴 수 있습니다. |
| 화면 관련성 판단 | 활성 앱과 Chrome 페이지가 할 일과 관련 있는지 판단합니다. |
| 포키 알림 | 약하게·보통·적극적으로 중에서 고르고, 화면 위 포키·macOS 알림·소리로 알려 줍니다. |
| 휴식 제안 | 목표에서 벗어난 시간이 반복되면 쉬어 가자고 제안합니다. |
| 집중 리포트 | 목표 활동·다른 활동·판단 보류·분석 제외 시간을 시간 흐름으로 보여 줍니다. |
| 집중 기록 | 날짜별 집중과 시간대·할 일 유형별 패턴을 확인합니다. |
| 학습 노트 | 세션마다 한눈에 보기, 핵심 개념, 다음에 할 일을 정리합니다. |
| 집중 달력 | 홈에서 오늘 집중 시간, 연속 일수, 달력을 확인합니다. |
| 분석 제외 | 분석하지 않을 앱과 사이트를 직접 정합니다. |

## 화면

| 집중 준비 | 집중 중 |
| --- | --- |
| ![집중 준비 화면](docs/images/setup.jpg) | ![집중 중 화면](docs/images/session.jpg) |
| 집중 시간과 알림 정도를 고르고 시작합니다. | 남은 시간과 이번에 할 일을 보여 줍니다. |

| 집중 리포트 | 날짜별 기록 |
| --- | --- |
| ![집중 리포트 화면](docs/images/report.jpg) | ![날짜별 기록 화면](docs/images/records.jpg) |
| 끝난 집중의 시간 흐름을 확인합니다. | 하루 활동 흐름과 세션을 날짜별로 봅니다. |

| 패턴 | 학습 노트 |
| --- | --- |
| ![패턴 화면](docs/images/patterns.jpg) | ![학습 노트 화면](docs/images/notes.jpg) |
| 잘 집중한 시간대와 처음 딴짓한 때를 봅니다. | 세션에서 다룬 핵심 개념을 모아 봅니다. |

| 설정 | Chrome 연결 |
| --- | --- |
| ![설정 화면](docs/images/settings.jpg) | ![Chrome 연결 화면](docs/images/extension.jpg) |
| 알림 정도·방식과 분석 범위를 바꿉니다. | 앱에 나온 연결 코드를 확장 프로그램에 입력합니다. |

> 화면은 가상의 예시 데이터로 만들었습니다.

## 설치

macOS 14 이상, Apple 실리콘(M1 이상) Mac에서 사용할 수 있습니다.

### 앱

1. [최신 릴리스](https://github.com/What-a-move/FocusOn/releases/latest)에서 `FocusOn-<버전>-arm64.dmg`를 받습니다.
2. dmg를 열고 FocusOn을 `응용 프로그램` 폴더로 옮깁니다.
3. FocusOn을 열고 Google로 로그인한 뒤, 안내에 따라 화면 기록과 알림 권한을 허용합니다.

릴리스 dmg는 Developer ID로 서명하고 Apple 공증을 거칩니다. 서명과 공증 절차는 [macOS 배포 서명과 공증](apps/desktop/docs/MACOS_RELEASE.md)에 있습니다.

### Chrome 확장 프로그램

Chrome 웹 스토어에 등록하기 전이라 압축해제 방식으로 설치합니다.

1. 같은 릴리스에서 `focuson-extension.zip`을 받아 지우지 않을 폴더에 압축을 풉니다.
2. Chrome에서 `chrome://extensions`를 열고 `개발자 모드`를 켭니다.
3. `압축해제된 확장 프로그램 로드`를 눌러 압축을 푼 폴더를 고릅니다.
4. 앱 온보딩의 연결 코드를 Chrome 오른쪽 위의 FocusOn 아이콘을 눌러 입력합니다.

## 개인정보

- 카메라는 동의한 뒤에만 쓰고 기기 안에서 분석합니다. 카메라 영상과 화면 캡처 원본은 저장하거나 전송하지 않습니다.
- 서버에는 계정 식별 정보, 입력한 할 일과 설정, 세션 기록이 저장됩니다. 세션 이력은 종료 후 1년 보관합니다. 판정에 쓴 앱 이름·브라우저 도메인·페이지 제목은 분석 실행 근거로 세션 종료 후 90일 보관하고, 화면 캡처·DOM·OCR 원문은 저장하지 않습니다.
- 공부로 판정된 화면의 제목과 본문 텍스트(최대 2,000자, 민감정보 마스킹 후)는 할 일 매칭을 위해 미국의 AI 제공자 TypeSafe로 보냅니다. 입력한 목표는 목표 보조에서 TypeSafe JEV(목표 판정)와 OpenAI 또는 Anthropic(문구 생성·학습 정리)으로 보냅니다.
- 사용 통계는 PostHog(미국)로 보냅니다. 목표 문장, URL, 창 제목, 화면 본문은 보내지 않습니다.
- 제외한 앱과 사이트는 화면 분석에서 빠집니다. 자세한 내용은 [데이터 처리 기준](docs/DATA_PRIVACY.md)에 있습니다.

## 개발

FocusOn은 Desktop, Extension, Server, AI로 나뉜 모노레포입니다.

| 구분 | 기술 |
| --- | --- |
| Desktop | Electron, Next.js, React, TypeScript |
| Extension | Chrome Extension Manifest V3, Next.js, React, TypeScript |
| Server | Java 25, Spring Boot 4.1.1, Gradle, PostgreSQL 17, Flyway |
| AI | Python, FastAPI, multilingual-e5 분류, TypeSafe JEV, OpenAI·Anthropic |
| 카메라 분석 | macOS AVFoundation, Apple Vision |
| 작업 관리 | pnpm Workspace, Turborepo |

### 구성

- `apps/desktop`: Electron + Next.js + React 기반 macOS 데스크톱 앱
- `apps/extension`: Chrome Extension + Next.js + React 기반 브라우저 분석 모듈
- `packages/shared-types`: Desktop·Extension·Server·AI가 공유할 타입
- `turbo.json`: Desktop·Extension·공통 패키지의 작업 실행과 캐시 설정
- `server`: Spring Boot 백엔드
- `AI`: FastAPI 기반 Python AI 분석 서비스(E5 화면 분류, TypeSafe JEV·OpenAI·Anthropic 목표 보조)와 설계 문서
- `docs`: 공통 개발 문서

### 시작하기

```bash
pnpm install
pnpm dev
pnpm dev:desktop
pnpm dev:extension
pnpm dev:server
```

Desktop 개발 서버는 `3000`, Extension UI 개발 서버는 `3001` 포트를 사용합니다.

### 빌드

```bash
pnpm build
pnpm build:desktop
pnpm build:extension
pnpm build:server
pnpm lint
```

프론트엔드 화면은 Next.js App Router와 Tailwind CSS v4를 사용합니다. Desktop·Extension의 공통 작업은 Turborepo가 병렬 실행하고, Spring Boot Server는 Gradle로 실행합니다. Python AI는 `AI/README.md`의 실행 명령을 따릅니다.

Extension을 테스트할 때는 Build 결과물인 `apps/extension/out/`를 Chrome의 `chrome://extensions`에서 개발자 모드로 불러옵니다.

## 문서

### 작업 시작 순서

1. [공통 문서 안내](docs/README.md) 확인
2. [개발 워크플로우](docs/WORKFLOW.md) 확인
3. [Branch 전략](docs/BRANCH_STRATEGY.md)에 맞는 Branch 생성
4. `.github/ISSUE_TEMPLATE.md`로 Issue 작성
5. 작업 영역의 `CONTEXT.md`, `NEXT_TASK.md`, `DECISION_RECORD.md` 확인
6. 작업 완료 후 `.github/PULL_REQUEST_TEMPLATE.md`로 PR 작성

### 기술 문서

- [시스템 아키텍처](docs/ARCHITECTURE.md)
- [API 계약](docs/API_CONTRACT.md)
- [데이터 처리 기준](docs/DATA_PRIVACY.md)
- [개발 환경](docs/ENVIRONMENT.md)
- [QA 규칙](docs/QA_CONVENTION.md)
