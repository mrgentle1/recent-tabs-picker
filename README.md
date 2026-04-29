# Recent Tabs Picker

크롬 탭을 위한 Alt+Tab 스타일 키보드 탭 전환기. `Alt+Q`를 눌러 현재 창에서 최근에 사용한 탭들을 썸네일 피커로 빠르게 전환할 수 있습니다.

**Chrome 웹 스토어에서 설치:** https://chromewebstore.google.com/detail/knekcpepdnaefngeecjhdelfmccellhl?utm_source=item-share-cb

![Hero](screenshots/screenshot-hero.png)

## 만든 이유

크롬의 기본 탭 순환(`Ctrl+Tab` / `Ctrl+Shift+Tab`)은 탭 스트립 순서대로만 이동할 뿐, 창 간 `Alt+Tab`처럼 *최근 사용한* 탭을 우선해서 보여주지는 않습니다. Recent Tabs Picker는 그 익숙한 단축키 패턴을 브라우저 탭에 가져옵니다.

## 주요 기능

- **창별 MRU 추적.** 현재 작업 중인 창의 탭만 피커에 나타납니다. 컨텍스트가 분산되지 않습니다.
- **실시간 썸네일.** 각 카드에 페이지 미리보기가 표시되어 탭을 한눈에 구분할 수 있습니다.
- **파비콘 폴백.** 캡처할 수 없는 페이지(`chrome://`, 웹 스토어 등)는 파비콘 + 제목으로 표시됩니다.
- **빠른 탭(Quick-tap).** `Alt+Q`를 짧게 눌렀다 떼면 직전 탭으로 즉시 전환됩니다 — UI가 깜빡이지 않습니다.
- **길게 눌러 탐색.** `Alt`를 누른 채로 두면 피커가 유지됩니다. 화살표 키, `Tab` / `Shift+Tab`, 또는 마우스 호버로 이동하고 `Alt`를 떼면 선택이 확정됩니다.
- **설정 가능.** 피커에 표시할 탭 수(3 / 5 / 7 / 10)와 배경 블러 효과 토글을 지원합니다.
- **제한된 페이지 처리.** `chrome://`, 웹 스토어, PDF 뷰어, `file://` 페이지에서는 콘텐츠 스크립트를 실행할 수 없으므로 자동으로 가장 최근의 *다른* 탭으로 바로 전환합니다.

## 사용법

1. `Alt+Q` 짧게 누르기 — 직전에 사용한 탭으로 즉시 전환.
2. `Alt+Q` 길게 누르기 — 피커 유지. `←` / `→` (또는 `Tab` / `Shift+Tab`, 마우스)로 이동하고 `Alt`를 떼서 선택.
3. 피커가 열린 상태에서 `Esc`를 누르면 전환 없이 닫힙니다.

`Alt+Q`가 다른 단축키와 충돌하면 `chrome://extensions/shortcuts`에서 변경할 수 있습니다. `Ctrl+Tab`, `Ctrl+W`, `Ctrl+N` 등은 크롬이 예약하고 있어 `commands` API가 받아주지 않으니 주의하세요.

### 옵션

확장 아이콘 우클릭 → 옵션에서 다음을 설정할 수 있습니다.

- 피커 뒤 배경 블러 토글
- 표시할 최근 탭 개수 (3 / 5 / 7 / 10)

![Options](screenshots/screenshot-options.png)

## 개인정보

어떤 데이터도 사용자의 기기를 벗어나지 않습니다.

- MRU 상태와 썸네일은 `chrome.storage.session`에 저장되며 크롬 재시작 시 초기화됩니다.
- 사용자 설정(블러, 탭 개수)은 크롬 프로필 내 `chrome.storage`에 로컬 저장됩니다.
- 분석 도구, 트래킹, 외부 서버 일체 없음.

## 권한

| 권한 | 사용 목적 |
|---|---|
| `tabs` | 탭 메타데이터(id, title, url, favIconUrl) 조회 및 탭 전환 |
| `storage` | MRU 상태, 캐시된 썸네일, 사용자 설정 저장 |
| `scripting` | 확장 설치 이전부터 열려 있던 탭에 오버레이 스크립트를 주입하는 폴백 경로 |
| `favicon` | 크롬 내부 `_favicon/` 캐시로 파비콘을 렌더링해 Private Network Access 프롬프트 회피 |
| `host_permissions: <all_urls>` | 임의의 페이지에서 `chrome.tabs.captureVisibleTab`을 사용해 썸네일을 캡처 |

## 프로젝트 구조

```
manifest.json        # MV3 매니페스트, content_scripts + commands 정의
background.js        # 서비스 워커: MRU 추적, 썸네일 캡처, 커맨드 디스패치
overlay/overlay.js   # 콘텐츠 스크립트(document_start): closed Shadow DOM에 피커 렌더링
options.html         # 옵션 UI
options.js           # 옵션 저장 로직
icons/               # 확장 아이콘
store-listing/       # 크롬 웹 스토어 등록 문구 및 권한 사유
screenshots/         # 마케팅 자산
```

## 개발

빌드 단계, 테스트 스위트, 패키지 매니저가 없습니다. 트랜스파일 없이 순수 브라우저 ES로 동작합니다.

### 압축 해제된 확장 로드

1. `chrome://extensions` 접속
2. **개발자 모드** 활성화
3. **압축해제된 확장 프로그램을 로드합니다** 클릭 후 이 디렉터리 선택
4. 파일 수정 후에는 확장 카드의 ↻ 새로고침 버튼을 누르고, 이미 열려 있는 탭은 `F5`로 새로고침해 콘텐츠 스크립트를 다시 붙여주세요.

### 커밋 전 문법 체크

```bash
node --check background.js \
  && node --check overlay/overlay.js \
  && python3 -c "import json; json.load(open('manifest.json'))"
```

## 아키텍처 노트

상세한 설계 노트는 [`CLAUDE.md`](./CLAUDE.md)를 참고하세요. 세 가지 커맨드 디스패치 경로, 콘텐츠 스크립트가 `document_start`에 사전 주입되어야만 동작하는 quick-tap vs hold UX 트릭, 창별 MRU 의미론, `tab.favIconUrl` 대신 `chrome.runtime.getURL('_favicon/?pageUrl=...')`을 사용하는 이유 등을 다룹니다.

## 라이선스

MIT
