# 미디어 다운로드 컨텍스트 메뉴

X 웹앱(standalone display-mode)의 사진·GIF·동영상 우클릭 메뉴에 `다운로드` 항목을
주입한다. X가 우클릭을 자체 메뉴로 가로채므로 `chrome.contextMenus` 대신 X의 사용자
정의 메뉴 DOM에 항목을 주입한다. `media-hook.js` 역시 standalone 창에서만 동작한다.

## 메뉴 주입 (`download.js`)

- `contextmenu` capture 단계에서 우클릭 대상(`img`, `video`, 미디어 컨테이너 또는
  라이트박스 `[role="dialog"]` 내 오버레이 아래 미디어)과 좌표를 기록한다.
- `[role="menu"]` 또는 `[data-testid="Dropdown"]` 메뉴가 열리면 기존 메뉴 항목을 복제해
  같은 구조·폰트 스타일의 `다운로드` `role="menuitem"` 항목을 삽입하고 아이콘
  (`viewBox="0 0 24 24"`)·문구만 교체한다.
- X가 메뉴를 다시 렌더링하면 `MutationObserver`로 항목을 재삽입하며, 대기 중인 우클릭이
  없을 때는 즉시 반환한다.
- 항목 클릭 시 background에 다운로드를 요청하고, `Escape` 키 이벤트와 메뉴 바깥
  `pointerdown`/`mousedown` 폴백으로 X 메뉴를 닫는다.
- 비미디어 영역(일반 본문 텍스트·헤더 등)의 우클릭에는 항목을 삽입하지 않는다.

## URL 추출 및 파일명

- **사진**: `<img>`의 `currentSrc`/`src`에서 `pbs.twimg.com/media/...` URL을 찾아
  `name=orig`로 정규화한다. 확장자는 `format` 파라미터 또는 경로 확장자를 사용한다.
- **GIF**: `<video>`의 `video.twimg.com/tweet_video/...mp4` URL을 사용한다.
- **동영상**: `<video>`의 `currentSrc`/`src`/`<source>`에서 `video.twimg.com/*.mp4`를
  우선 사용한다. `blob:`/HLS만 노출되면 `media-hook.js`가 X GraphQL 응답의
  `video_info.variants`에서 최고 bitrate mp4 URL을 추출(응답당 1회 배치 게시, 최대
  500개 키 유지)하고 해당 비디오의 단일 컨테이너(`videoComponent`/`videoPlayer`) 내
  썸네일·poster 미디어 ID로 연결한다. `performance` 리소스 항목도 같은 ID로 보완 탐색한다.
- **파일명**: `<handle>-<statusId>-<index>.<ext>`(`time` 퍼머링크 우선, 라이트박스에서는
  `location.pathname` 폴백)을 사용하며, 정보가 없으면 `x-media-<mediaId>.<ext>`를 사용한다.

## 보안 경계 및 한계 (`background.js`)

- `manifest.json`은 `downloads` 권한만 요구하며 별도 `host_permissions`를 두지 않는다.
- `background.js`는 HTTPS, 허용 호스트(`pbs.twimg.com`, `video.twimg.com`),
  credential/port 부재를 검증하고 파일명의 경로 문자·제어문자·앞뒤 점을 정리한 뒤
  `chrome.downloads.download({saveAs: false, conflictAction: 'uniquify'})`를 호출한다.
- 한 번에 우클릭한 미디어 1개만 저장하며, mp4 variant가 없는 순수 HLS 세그먼트 병합은
  지원하지 않는다.
