# X Focus Reader

X 웹앱(standalone 앱 창)을 읽기 중심으로 사용하기 위한 Chrome MV3 확장입니다. 홈·스레드의 작성 UI와 반응 요소를 정리하고, 상세 게시물의 Grok 번역 자동 실행, 긴 아티클의 온디바이스 수동 한국어 번역, 미디어 원본 다운로드를 제공합니다.

> 아래 스크린샷은 확장이 실제로 동작하는 화면을 AI 탭 기준의 합성 데이터로 렌더링한 예시입니다.

---

## 주요 기능

### 1. 읽기 전용 모드 (홈·스레드)

홈 탭바 오른쪽의 **책 아이콘**으로 읽기 모드를 전환하며, 마지막 상태는 `chrome.storage.local`에 저장됩니다.

| 일반 모드 | 읽기 모드 |
| :---: | :---: |
| ![일반 모드 화면](docs/images/home-normal.png) | ![읽기 모드 화면](docs/images/home-reading.png) |

- **주변 UI 정리**: 상단 배너, 작성 컴포저, 빈 구분 영역, 게시물 반응 버튼 행과 프로필 호버 카드를 숨깁니다.
- **긴 글 자동 펼침**: 홈과 스레드에 접혀 있는 ‘더보기’ 버튼을 자동으로 펼칩니다(인용 링크 내부 제외).
- **상세 화면 맥락 유지**: 열려 있는 상세 게시물에서는 반응 버튼·조회수·재게시/인용하기 메뉴와 작성자 프로필 카드를 유지합니다.
- **상세 게시물 Grok 번역 자동 실행**: 읽기 모드에서 외국어 게시물 상세 화면을 열면 X 기본 Grok 번역 버튼(‘번역 보기’ / ‘Show translation’)을 방문당 1회 자동으로 클릭합니다. 사용자가 ‘원본 보기’로 되돌린 뒤에는 자동으로 다시 번역하지 않습니다.
- **편의 보호**: 읽기 모드 홈에서 브라우저 뒤로가기(`Alt+Left`, 마우스 뒤로가기 버튼)는 히스토리를 벗어나지 않고 맨 위로 이동해 새 게시물 버튼을 눌러 주며, 숨겨진 게시물 단축키(`n`, `r`, `t`, `l`, `b`, `m`)의 오입력을 차단합니다(입력창·`contenteditable` 제외).

---

### 2. X 아티클 수동 한국어 번역

X 기본 Grok 번역이 제공되지 않는 긴 X 아티클을 위해 Chrome 138+ 데스크톱의 내장 `Translator` API를 offscreen 문서에서 실행합니다. 외부 번역 서버나 API 키 없이 로컬 언어팩으로 동작합니다.

<p align="center">
  <img src="docs/images/article-translation.png" alt="X 아티클 수동 한국어 번역 화면" width="520">
</p>

- **수동 트리거**: 자동 번역하지 않고, 읽기 모드의 아티클 제목 아래에 표시되는 **번역 보기** 버튼을 눌렀을 때만 한국어로 치환합니다.
- **원문 복원 및 코드 보호**: **원본 보기** 버튼으로 즉시 복원하며, 코드 블록(`pre`, `code`, `markdown-code-block`)과 `notranslate` 영역은 건드리지 않습니다.
- **언어 감지 및 지원 언어**: `en`, `ja`, `zh` → `ko`를 지원하며, 번역 팩이 `available` 상태인 언어의 아티클에만 버튼을 표시합니다.
- **메모리 전용 임시 캐시**: 최대 800개 블록 LRU / 15분 TTL로 유지되어 긴 아티클이 스크롤 중 재마운트되어도 번역 결과를 재적용합니다. 페이지 새로고침 시 소멸하며 ‘원본 보기’ 이후에는 자동으로 다시 번역하지 않습니다.
- **긴 문단 분할 재시도**: 번역 중 `QuotaExceededError`가 발생하면 HTML 태그 밖에서 문장 단위(영문·CJK 문장부호 `。！？`)로 분할해 재시도합니다.

---

### 3. 미디어 다운로드 컨텍스트 메뉴

X 웹앱의 사진·GIF·동영상(다중 동영상·라이트박스 오버레이 포함) 우클릭 메뉴에 **다운로드** 항목을 주입합니다.

<p align="center">
  <img src="docs/images/media-download-menu.png" alt="X 우클릭 메뉴에 주입된 다운로드 항목" width="440">
</p>

- **원본 화질 우선**: 사진은 `pbs.twimg.com/media`의 `name=orig` URL로 정규화하고, GIF·동영상은 `video.twimg.com`의 직접 mp4 URL을 사용합니다.
- **동영상 고화질 보완 탐색**: `blob:`/HLS만 노출되는 동영상은 standalone 창에서만 X GraphQL 응답의 `video_info.variants`를 관찰해 최고 비트레이트 mp4 URL을 연결합니다.
- **일관된 파일명과 보안 검증**: `<handle>-<statusId>-<index>.<ext>`(정보가 없으면 `x-media-<mediaId>.<ext>`)로 저장합니다. `manifest.json`은 별도 `host_permissions` 없이 `downloads` 권한만 사용하며, `background.js`에서 HTTPS·허용 호스트(`pbs.twimg.com`, `video.twimg.com`)·파일명을 검증합니다.

자세한 규칙과 한계는 [docs/media-download.md](docs/media-download.md)에서 확인할 수 있습니다.

---

### 4. 설정 페이지 (언어팩 준비)

확장 옵션 페이지에서 아티클 번역 버튼 표시를 켜고, 필요한 원문 언어별 한국어 번역 팩을 한 번씩 준비할 수 있습니다.

<p align="center">
  <img src="docs/images/options-page.png" alt="X Focus Reader 아티클 번역 설정 페이지" width="600">
</p>

---

## 설계 결정과 한계

- **standalone 전용 동작**: 모든 content script(`reader.js`, `article.js`, `download.js`, `media-hook.js`)는 `display-mode: standalone`에서만 활성화됩니다. 일반 브라우저 탭의 X에는 CSS·DOM·네트워크 훅을 적용하지 않습니다.
- **X 자체 우클릭 메뉴 주입**: X가 브라우저 기본 우클릭 메뉴를 가로채므로 `chrome.contextMenus` 대신 열린 `[role="menu"]`에 기존 항목을 복제해 주입합니다. X DOM 구조가 크게 바뀌거나 mp4 variant가 없는 순수 HLS 세그먼트 동영상은 다운로드가 지원되지 않습니다.
- **번역 실패 시 동작**: 언어팩 미준비·미지원 언어·번역 오류 시 원문을 그대로 유지하고 버튼에 실패 상태를 표시합니다.

---

## 설치

1. X(`https://x.com`)를 Chrome의 **앱으로 설치(standalone 창)** 형태로 열어 둡니다.
2. Chrome에서 `chrome://extensions`를 열고 **개발자 모드**를 켭니다.
3. **압축해제된 확장 프로그램을 로드합니다**로 이 저장소 루트(`manifest.json` 위치)를 선택합니다.
4. X 웹앱(standalone 창)을 새로고침합니다.
5. 확장 상세 → **확장 프로그램 옵션**에서 아티클 번역을 켜고 필요한 언어팩을 준비합니다.

## 검증

Playwright와 Chromium이 필요합니다.

```bash
NODE_PATH=/usr/lib/node_modules/@playwright/cli/node_modules \
X_READER_CHROMIUM=/usr/lib/chromium/chromium \
node scripts/test-x-reader.cjs
```

테스트는 합성 X DOM·GraphQL 응답과 모의 `Translator`로 읽기 모드, 상세 화면 동작, 아티클 번역·캐시·분할 재시도, 미디어 다운로드, 비-standalone 차단을 검사합니다.

## 파일 구성

- `manifest.json`: MV3 manifest (content scripts, background, options, offscreen)
- `reader.js` / `reader.css`: 읽기 모드 동작과 스타일
- `article.js`: X 아티클 감지, 수동 번역 버튼, 치환/복원, 메모리 임시 캐시
- `download.js`: X 우클릭 메뉴 다운로드 항목 주입, 사진/GIF/동영상 URL 추출
- `media-hook.js`: standalone 창 GraphQL 응답의 동영상 `video_info.variants` 관찰
- `background.js`: 메시지 라우팅, offscreen 문서 관리, 미디어 다운로드 검증
- `offscreen.html` / `offscreen.js`: Chrome 내장 `Translator` API 실행
- `options.html` / `options.js` / `options.css`: 아티클 번역 설정 및 언어팩 준비 UI
- `scripts/test-x-reader.cjs`: Playwright 회귀 테스트
- `docs/media-download.md`: 미디어 다운로드 설계 규칙과 한계
- `docs/images/`: README 기능 스크린샷 예시
