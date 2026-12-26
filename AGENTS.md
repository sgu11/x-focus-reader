# x-focus-reader 작업 안내

X 웹앱 standalone 창용 Chrome MV3 확장 `X Focus Reader` 저장소이다.

## 계약

- 확장은 저장소 루트의 `manifest.json`을 기준으로 unpacked 로드한다.
- `manifest.json`의 이름은 `X Focus Reader`이다. 내부 UI/DOM 식별자는
  `x-focus-reader-*`, `data-x-*` 접두어를 사용한다.
- 모든 content script(`reader.js`, `article.js`, `download.js`, `media-hook.js`)는
  X 웹앱의 standalone display-mode에서만 동작한다.
- 아티클 번역은 자동 실행하지 않는다. 설정 페이지에서 기능을 켜고 언어팩을 준비한 뒤,
  읽기 모드 아티클의 ‘번역 보기’ 버튼을 눌렀을 때만 치환한다.
- 기본 지원 소스 언어는 `en`, `ja`, `zh`, 대상은 `ko`이다. 번역 팩이 `available`인
  언어에만 버튼을 표시한다.
- 아티클 임시 캐시는 메모리 전용이며 15분 TTL, 최대 800개 블록 LRU로 만료한다.
  같은 아티클의 루트 재마운트에서는 번역 의도와 캐시를 유지하고, ‘원본 보기’ 후에는
  자동으로 다시 번역하지 않는다.
- 미디어 다운로드 컨텍스트 메뉴는 X의 사용자 정의 우클릭 메뉴에 `다운로드` 항목을
  주입한다. 사진은 `pbs.twimg.com/media`의 `name=orig`, GIF·동영상은
  `video.twimg.com`의 직접 mp4 URL을 사용하며, 동영상은 GraphQL 응답의
  `video_info.variants`도 관찰한다. 규칙과 한계는
  [docs/media-download.md](docs/media-download.md)에 있다.

## 검증

```bash
NODE_PATH=/usr/lib/node_modules/@playwright/cli/node_modules \
X_READER_CHROMIUM=/usr/lib/chromium/chromium \
node scripts/test-x-reader.cjs
```

테스트는 모의 X 응답과 모의 `Translator`를 사용한다. 실제 X DOM과 Chrome 언어팩
다운로드 확인은 실기기에서 별도로 수행한다.

## 변경 시

- 동작 계약이나 구조가 바뀌면 `README.md`와 관련 문서를 갱신한다.
- 관련 테스트를 실행하고 `git diff --check`를 확인한 뒤 소유 파일만 커밋한다.
- 인증·런타임 상태·개인 설정·개인 환경 정보를 저장소에 넣지 않는다.
