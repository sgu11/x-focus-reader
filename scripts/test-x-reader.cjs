// Run with Playwright and its Chromium build. All X responses are synthetic.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = path.resolve(__dirname, '..');

async function scenario(name, fn) {
  try {
    await fn();
  } catch (error) {
    error.message = `[${name}] ${error.message}`;
    throw error;
  }
}

(async () => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'x-reader-'));
  process.on('exit', () => fs.rmSync(dir, {recursive: true, force: true}));
  fs.cpSync(source, dir, {
    recursive: true,
    filter: p => !['.git', '.codegraph', '.tmp', 'node_modules', 'docs', 'scripts']
      .some(dir => p.split(path.sep).includes(dir))
  });
  fs.writeFileSync(path.join(dir, 'mock-translator.js'), `(() => {
    const packs = new Set();
    const seen = new Set();
    const isOptions = location.pathname.endsWith('/options.html');
    globalThis.Translator = {
      async availability({sourceLanguage, targetLanguage}) {
        if (targetLanguage !== 'ko') return 'unavailable';
        if (!isOptions) return 'available';
        if (packs.has(sourceLanguage)) return 'available';
        return sourceLanguage === 'ja' ? 'available' : 'downloadable';
      },
      async create({sourceLanguage, targetLanguage, monitor, signal}) {
        if (isOptions) {
          const events = new EventTarget();
          monitor?.(events);
          await new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
              events.dispatchEvent(Object.assign(new Event('downloadprogress'), {loaded: 0.5}));
              setTimeout(() => {
                events.dispatchEvent(Object.assign(new Event('downloadprogress'), {loaded: 1}));
                packs.add(sourceLanguage);
                resolve();
              }, 20);
            }, 20);
            signal?.addEventListener('abort', () => {
              clearTimeout(timer);
              reject(Object.assign(new Error('aborted'), {name: 'AbortError'}));
            });
          });
        }
        return {
          async translate(text) {
            if (text.includes('__QUOTA__') && text.length > 40) {
              throw new DOMException('quota', 'QuotaExceededError');
            }
            if (seen.has(text)) return 'RE[' + text + ']';
            seen.add(text);
            if (sourceLanguage === 'ja') return 'JA[' + text + ']';
            if (sourceLanguage === 'zh') return 'ZH[' + text + ']';
            return 'KO[' + text + ']';
          },
          destroy() {}
        };
      }
    };
  })();`);
  for (const file of ['options.html', 'offscreen.html']) {
    const target = path.join(dir, file);
    fs.writeFileSync(target, fs.readFileSync(target, 'utf8')
      .replace('<script src="', '<script src="mock-translator.js"></script>\n  <script src="'));
  }
  const context = await chromium.launchPersistentContext('', {
    executablePath: process.env.X_READER_CHROMIUM, channel: 'chromium', headless: true, viewport: {width: 390, height: 240},
    args: ['--app=data:text/html,start', '--disable-extensions-except=' + dir, '--load-extension=' + dir]
  });
  try {
    await context.route('**/*', route => {
      const requestUrl = route.request().url();
      if (requestUrl.startsWith('chrome-extension://')) return route.continue();
      if (new URL(requestUrl).pathname.startsWith('/i/api/graphql/test-media')) {
        return route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              test: {
                media: [{
                  media_key: '16_GIFTHUMB',
                  media_url_https: 'https://pbs.twimg.com/tweet_video_thumb/GIFTHUMB.jpg',
                  video_info: {
                    variants: [{
                      content_type: 'video/mp4',
                      bit_rate: 0,
                      url: 'https://video.twimg.com/tweet_video/GIFTHUMB.mp4'
                    }]
                  }
                }, {
                  media_key: '7_VID123',
                  media_url_https: 'https://pbs.twimg.com/ext_tw_video_thumb/VID123/pu/img/x.jpg',
                  video_info: {
                    variants: [{
                      content_type: 'video/mp4',
                      bit_rate: 832000,
                      url: 'https://video.twimg.com/ext_tw_video/VID123/pu/vid/640x360/low.mp4?tag=12'
                    }, {
                      content_type: 'video/mp4',
                      bit_rate: 2176000,
                      url: 'https://video.twimg.com/ext_tw_video/VID123/pu/vid/1280x720/high.mp4?tag=12'
                    }]
                  }
                }, {
                  media_key: '7_VID456',
                  media_url_https: 'https://pbs.twimg.com/ext_tw_video_thumb/VID456/pu/img/y.jpg',
                  video_info: {
                    variants: [{
                      content_type: 'video/mp4',
                      bit_rate: 1500000,
                      url: 'https://video.twimg.com/ext_tw_video/VID456/pu/vid/1280x720/second.mp4?tag=12'
                    }]
                  }
                }]
              }
            }
          })
        });
      }
      return route.fulfill({contentType: 'text/html', body: `
      <meta charset="utf-8"><style>body,nav,div{display:flex}body{margin:0;font:15px sans-serif}
      main,nav div,span{flex:1}span{text-align:center}nav{height:52px}
      article,.composer,header,nav{padding:0 14px;border-bottom:1px solid #ddd}
      article,.composer,header{padding:16px}
      .menu-item{font-weight:400}.menu-item span{font-weight:600}</style>
      <header role="banner">X</header><main data-testid="primaryColumn">
      <div style="display:block;border-bottom:1px solid #ddd"><nav><div role="tablist"><span role="tab">추천</span><span role="tab">팔로우 중</span></div></nav><div style="height:4px"></div></div>
      <div class="editor" style="padding:12px 0;background:black;display:block">
      <nav style="height:auto"><div role="tablist"><div data-testid="toolBar"></div></div></nav>
      <form class="composer"><div data-testid="tweetTextarea_0">무슨 일이 일어나고 있나요?</div>
        <button data-testid="tweetButtonInline">게시하기</button></form></div>
      <div class="composer"><a href="/compose/post">게시하기</a></div>
      <div class="composer"><img alt="프로필"><div data-testid="toolBar">
        <button data-testid="attachments">사진</button><button data-testid="gifSearchButton">GIF</button>
        <button data-testid="emojiButton">이모지</button></div></div>
      <div class="composer"><div data-testid="UserAvatar-Container-me">내 사진</div>
        <div role="region"><div data-testid="fileInput"></div></div></div>
      <div class="gap" style="padding:12px 0;border-bottom:1px solid #ddd"><div></div></div>
      <section role="region" style="border-top:1px solid #ddd"><article data-testid="tweet"><span data-testid="UserAvatar-Container-author">●</span> 오늘의 첫 번째 포스트
      <div role="group"><button data-testid="reply">답글</button></div></article></section></main>`});
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', {timeout: 5000});
    const [page] = context.pages();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(3000);
    const url = 'https://x.com/home';
    await page.goto(url);
    const toggle = page.locator('nav #x-focus-reader-toggle');
    const controls = page.locator('header:visible, .composer:visible, [data-testid="tweetTextarea_0"]:visible, [role="group"]:visible');
    await scenario('reading mode collapses home composer and expands posts', async () => {
      await toggle.waitFor();
      assert.equal(await controls.count(), 7);
      await toggle.click();
      assert.equal(await controls.count(), 0);
      assert.equal(await page.locator('article:visible, [role="tablist"]:visible').count(), 2);
      await page.locator('form').evaluate(form => form.querySelector('div').remove());
      assert.equal(await controls.count(), 0);
      await page.locator('.composer [data-testid="toolBar"]').evaluate(row => {
        row.removeAttribute('data-testid');
        row.querySelectorAll('button').forEach(b => b.removeAttribute('data-testid'));
      });
      assert.equal(await controls.count(), 0);
      await page.locator('[data-testid="fileInput"]').evaluate(input => input.remove());
      assert.equal(await page.locator('[data-testid="UserAvatar-Container-me"]').isVisible(), false);
      assert.equal(await page.locator('[data-testid="UserAvatar-Container-author"]').isVisible(), true);
      await page.locator('section').evaluate(section => section.insertAdjacentHTML('afterbegin', `
        <article id="long" data-testid="tweet" style="padding:60px 16px 180px">
          <div data-testid="tweetText"><span>긴 글의 첫 문장</span></div>
          <button data-testid="tweet-text-show-more-link"
            onclick="this.replaceWith('마지막 문장까지 펼쳤습니다.')">더보기</button>
          <div role="link"><button data-testid="tweet-text-show-more-link"
            onclick="this.remove()">인용 글 더보기</button></div>
        </article>`));
      await page.locator('#long > button').waitFor({state: 'detached'});
      assert.match(await page.locator('#long').textContent(), /마지막 문장/);
      if (process.argv[2]) await page.screenshot({path: process.argv[2] + '.expanded.png'});
      await page.locator('#long').evaluate(post => post.insertAdjacentHTML('afterbegin',
        '<a data-testid="tweet-text-show-more-link" href="/author/status/1">더보기</a>'));
      await toggle.click();
      await page.locator('#long').evaluate(post => post.insertAdjacentHTML('beforeend',
        `<button data-testid="tweet-text-show-more-link" onclick="this.textContent += '!'">더보기</button>`));
      const more = page.locator('#long > button');
      assert.equal(await more.textContent(), '더보기');
      await toggle.click();
      await page.locator('#long > button:text-is("더보기!")').waitFor();
      assert.equal(await more.textContent(), '더보기!');
      assert.equal(page.url(), url);
      assert.equal(await page.locator('#long [role="link"] button').count(), 1);
      await page.locator('#long').evaluate(post => post.remove());
    });

    await scenario('author hover card only shows on active detail author', async () => {
      await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', `
        <div style="position:fixed;top:150px" data-testid="hoverCardParent"><div data-testid="HoverCard">
          <div data-testid="UserAvatar-Container-preview">프로필</div>
        </div></div>
        <div style="position:fixed;top:150px" data-testid="hoverCardParent"><div data-testid="HoverCard">도움말</div></div>`));
      const cards = page.locator('[data-testid="hoverCardParent"]');
      assert.equal(await cards.first().isVisible(), false);
      assert.equal(await cards.last().isVisible(), true);
      await page.evaluate(() => {
        history.pushState({}, '', '/author/status/2');
        document.querySelector('section').insertAdjacentHTML('afterbegin', [2, 3].map(id => `
          <article class="thread" data-testid="tweet" tabindex="0">
            <a href="${id === 2 ? 'https://x.com/author/status/2?ref=test' : '/author/status/3'}"><time></time></a>
            <div data-testid="User-Name"><a href="/author" role="link">@author</a></div>
            <div data-testid="Tweet-User-Avatar"><a href="/author">사진</a></div>
            ${id === 2 ? `<div role="link"><article data-testid="tweet" tabindex="-1">
              <a href="/quoted/status/9"><time></time></a></article></div>` : ''}
          </article>`).join(''));
      });
      for (const field of ['User-Name', 'Tweet-User-Avatar']) {
        const links = page.locator(`.thread [data-testid="${field}"] a`);
        await links.first().dispatchEvent('pointerover');
        await cards.first().evaluate(card => {
          const fresh = card.cloneNode(true);
          fresh.insertAdjacentHTML('beforeend', '<a href="/author">프로필</a>');
          document.body.append(fresh);
        });
        assert.equal(await cards.first().isVisible(), false);
        assert.equal(await cards.last().isVisible(), true);
        await links.last().dispatchEvent('pointerover');
        assert.equal(await cards.last().isVisible(), false);
      }
      await page.evaluate(() => {
        history.pushState({}, '', '/home');
        document.querySelectorAll('.thread').forEach(el => el.remove());
      });
      await toggle.click();
      assert.equal(await cards.first().isVisible(), true);
      await toggle.click();
    });

    await scenario('home boundary seam and back-to-latest navigation', async () => {
      await page.locator('main').evaluate(el => el.insertAdjacentHTML('afterbegin',
        '<div data-testid="tweetTextarea_0">작성</div>'));
      assert.equal(await controls.count(), 0);
      const nav = await page.locator('nav:has([role=tab])').boundingBox();
      assert.equal((await page.locator('article').boundingBox()).y, nav.y + nav.height);
      assert.equal(await page.locator('nav:has([role=tab])').evaluate(el => getComputedStyle(el).borderBottomWidth), '1px');
      assert.equal(await page.locator('section').evaluate(el => getComputedStyle(el).borderTopWidth), '0px');
      if (process.argv[2]) await page.screenshot({path: process.argv[2]});
      assert.equal(await page.locator('.editor').isVisible(), false);
      assert.ok(await page.evaluate(() => document.elementFromPoint(100, document.querySelector("article").getBoundingClientRect().top + 2).closest("article") !== null));
      assert.equal(await page.locator('section').evaluate(el => getComputedStyle(el).marginTop), '0px');
      await page.locator('section').evaluate(el => el.insertAdjacentHTML('afterbegin', '<div style="height:24px">새 게시물</div>'));
      assert.equal((await page.locator('article').boundingBox()).y, nav.y + nav.height + 24);
      await page.evaluate(() => {
        history.pushState({}, '', '/home?back-test');
        document.body.style.minHeight = '2200px';
        window.updates = 0;
        document.querySelector('section').insertAdjacentHTML('afterbegin',
          '<button aria-hidden="true"><span data-testid="pillLabel">새 게시물 보기</span></button>');
        document.querySelector('section').addEventListener('click', e => {
          if (e.target.closest('button')) window.updates++;
        });
        scrollTo(0, 600);
      });
      const cdp = await context.newCDPSession(page);
      for (const type of ['mousePressed', 'mouseReleased']) {
        await cdp.send('Input.dispatchMouseEvent', {type, button: 'back', x: 110, y: 90, clickCount: 1});
      }
      const backState = () => page.evaluate(() => [location.search, scrollY, window.updates]);
      assert.deepEqual(await backState(), ['?back-test', 0, 0]);
      await page.evaluate(() => document.querySelector('section').insertAdjacentHTML('afterbegin',
        '<button id="new-posts">35 게시물 보기</button>'));
      await page.waitForFunction(() => window.updates > 0);
      assert.deepEqual(await backState(), ['?back-test', 0, 1]);
      await page.evaluate(() => {
        document.querySelector('#new-posts').remove();
        document.querySelector('[data-testid="pillLabel"]').parentElement.removeAttribute('aria-hidden');
        scrollTo(0, 800);
      });
      await page.keyboard.press('Alt+ArrowLeft');
      assert.deepEqual(await backState(), ['?back-test', 0, 2]);
      await page.keyboard.press('Alt+ArrowLeft');
      assert.deepEqual(await backState(), ['?back-test', 0, 3]);
      await page.evaluate(() => {
        history.pushState({}, '', '/author/status/123');
        document.querySelector('section').append(document.createElement('div'));
      });
      const nativeBack = () => page.evaluate(() => [
        window.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowLeft', altKey: true, cancelable: true})),
        window.dispatchEvent(new MouseEvent('mouseup', {button: 3, cancelable: true}))
      ]);
      assert.deepEqual(await nativeBack(), [true, true]);
      await page.goBack();
      assert.deepEqual(await backState(), ['?back-test', 0, 3]);
      await page.reload();
      await page.locator('nav button[aria-pressed=true]').waitFor();
      await page.locator('nav:has([role=tab])').evaluate(nav => nav.replaceWith(nav.cloneNode(false)));
      await page.locator('nav').first().evaluate(nav => nav.innerHTML = '<div role="tablist"><span role="tab">추천</span></div>');
      await toggle.click();
      assert.equal(await controls.count(), 7);
      assert.equal(await page.locator('section').evaluate(el => getComputedStyle(el).marginTop), '0px');
      assert.equal((await page.locator('.gap').boundingBox()).height, 25);
      assert.deepEqual(await nativeBack(), [true, true]);
    });

    await scenario('detail actions, repost menu, reply expansion, and auto-translate once', async () => {
      await page.evaluate(() => {
        window.requests = [];
        document.addEventListener('click', e => {
          if (e.target.matches('button[aria-label="번역 보기"]')) window.requests.push(e.target.id);
        });
        const thread = document.querySelector('section');
        thread.innerHTML = [1, 2].map(id => `
          <article data-testid="tweet" tabindex="0">
            <a href="${id === 2 ? 'https://x.com/author/status/2?ref=test' : '/author/status/1'}"><time></time></a>
            <div data-testid="tweetText">본문 ${id}</div>
            <button data-testid="tweet-text-show-more-link" onclick="this.replaceWith('펼친 본문')">더보기</button>
            <button id="post${id}" aria-label="번역 보기">번역 보기</button>
            <div role="group">
              <button data-testid="reply">답글</button>
              <button data-testid="retweet">리트윗</button>
              <button data-testid="bookmark">북마크</button>
              <a href="/author/status/${id}/analytics" role="link">조회 ${id}00</a>
            </div>
            ${id === 2 ? `<div role="link"><article data-testid="tweet" tabindex="-1">
              <a href="/quoted/status/9"><time></time></a>
              <div data-testid="tweetText">인용 글</div></article></div>` : ''}
          </article>`).join('') +
          '<div class="composer reply"><div data-testid="tweetTextarea_0">답글 게시하기</div></div>';
        document.querySelector('article[data-testid="tweet"]:has(#post2) [data-testid="retweet"]').addEventListener('click', () => {
          document.querySelector('main').insertAdjacentHTML('beforeend', `<div id="repost-menu" role="menu">
            <div role="menuitem" data-testid="retweetConfirm">재게시</div>
            <a role="menuitem" href="/compose/tweet">인용하기</a>
          </div>`);
        });
        history.pushState({}, '', '/author/status/2');
      });
      const requests = () => page.evaluate(() => window.requests);
      assert.deepEqual(await requests(), []);
      const threadMore = page.locator('section button[data-testid="tweet-text-show-more-link"]');
      assert.equal(await threadMore.count(), 2);
      await page.locator('#post2').evaluate(b => { b.disabled = true; });
      await toggle.click();
      assert.equal(await threadMore.count(), 0);
      const detailGroup = page.locator('article[data-testid="tweet"]:has(#post2) [role="group"]');
      const otherGroup = page.locator('article[data-testid="tweet"]:has(#post1) [role="group"]');
      assert.equal(await detailGroup.isVisible(), true);
      assert.equal(await detailGroup.locator('[data-testid="reply"]').isVisible(), true);
      assert.equal(await detailGroup.locator('[data-testid="bookmark"]').isVisible(), true);
      assert.equal(await detailGroup.getByText('조회 200').isVisible(), true);
      assert.equal(await otherGroup.isVisible(), false);
      assert.equal(await page.locator('.reply [data-testid="tweetTextarea_0"]').isVisible(), false);
      await detailGroup.locator('[data-testid="retweet"]').click();
      assert.equal(await page.locator('#repost-menu [data-testid="retweetConfirm"]').isVisible(), true);
      assert.equal(await page.locator('#repost-menu a[href="/compose/tweet"]').isVisible(), true);
      await page.evaluate(() => document.querySelector('#repost-menu').remove());
      await page.evaluate(() => {
        const nav = document.querySelector('#x-focus-reader-toggle').parentElement;
        window.savedNav = nav;
        nav.remove();
        document.querySelector('section').insertAdjacentHTML('beforeend', `
          <article data-testid="tweet">
            <div data-testid="tweetText">답글</div>
            <button data-testid="tweet-text-show-more-link" onclick="this.replaceWith('펼친 답글')">더보기</button>
          </article>`);
      });
      await page.getByText('펼친 답글').waitFor();
      if (process.argv[2]) await page.screenshot({path: process.argv[2] + '.thread.png'});
      await page.evaluate(() => document.querySelector('section').before(window.savedNav));
      await page.evaluate(() => {
        document.querySelector('#post1').disabled = true;
        history.pushState({}, '', '/author/status/1');
        document.querySelector('#post2').disabled = false;
      });
      assert.deepEqual(await requests(), []);
      assert.equal(await detailGroup.isVisible(), false);
      await page.evaluate(() => {
        history.pushState({}, '', '/author/status/2');
        document.querySelector('#post2').disabled = true;
      });
      assert.deepEqual(await requests(), []);
      assert.equal(await detailGroup.isVisible(), true);
      await page.locator('#post2').evaluate(b => { b.disabled = false; });
      await page.waitForFunction(() => window.requests.length === 1);
      await page.locator('#post2').evaluate(b => b.setAttribute('aria-label', '원본 보기'));
      await page.locator('#post2').evaluate(b => b.setAttribute('aria-label', '번역 보기'));
      assert.deepEqual(await requests(), ['post2']);
      await toggle.click();
      await page.goto(url);
      await page.locator('nav button[aria-pressed=false]').waitFor();
    });

    await scenario('edited detail post keeps actions and author hover card', async () => {
      await worker.evaluate(() => chrome.storage.local.set({reading: true}));
      await page.goto('https://x.com/author/status/777');
      await page.locator('nav button[aria-pressed=true]').waitFor();
      await page.evaluate(() => {
        document.querySelector('[data-testid="primaryColumn"]').innerHTML = `
          <article data-testid="tweet" tabindex="0">
            <div data-testid="User-Name"><a href="/author" role="link">@author</a>
              <a href="/author/status/777/history"><time></time></a></div>
            <div data-testid="Tweet-User-Avatar"><a href="/author">사진</a></div>
            <div data-testid="tweetText">수정된 본문</div>
            <div role="link"><article data-testid="tweet" tabindex="-1">
              <a href="/quoted/status/9"><time></time></a>
              <div data-testid="tweetText">인용 글</div>
            </article></div>
            <div role="group">
              <button data-testid="reply">답글</button>
              <button data-testid="like">좋아요</button>
              <a href="/author/status/777/analytics" role="link">조회 700</a>
            </div>
          </article>
          <article data-testid="tweet" tabindex="0">
            <a href="/other/status/888"><time></time></a>
            <div data-testid="tweetText">다른 글</div>
            <div role="group"><button data-testid="reply">답글</button></div>
          </article>`;
        document.body.insertAdjacentHTML('beforeend', `
          <div style="position:fixed;top:150px" data-testid="hoverCardParent"><div data-testid="HoverCard">
            <div data-testid="UserAvatar-Container-preview">프로필</div>
          </div></div>`);
      });
      const detail = page.locator('article[data-testid="tweet"][data-x-detail]');
      assert.equal(await detail.count(), 1);
      assert.equal(await detail.locator('[data-testid="reply"]').isVisible(), true);
      assert.equal(await detail.locator('[data-testid="like"]').isVisible(), true);
      assert.equal(await detail.getByText('조회 700').isVisible(), true);
      assert.equal(await page.locator('article:not([data-x-detail]) [role="group"]:visible').count(), 0);
      const cards = page.locator('[data-testid="hoverCardParent"]');
      assert.equal(await cards.first().isVisible(), false);
      await detail.locator('[data-testid="User-Name"] a[href="/author"]').dispatchEvent('pointerover');
      await cards.first().evaluate(card => {
        const fresh = card.cloneNode(true);
        fresh.insertAdjacentHTML('beforeend', '<a href="/author">프로필</a>');
        document.body.append(fresh);
      });
      assert.equal(await cards.first().isVisible(), false);
      assert.equal(await cards.last().isVisible(), true);
      await worker.evaluate(() => chrome.storage.local.set({reading: false}));
      await page.goto(url);
      await page.locator('nav button[aria-pressed=false]').waitFor();
    });

    await scenario('non-standalone tabs stay untouched including media-hook', async () => {
      const tab = await context.newPage();
      await tab.goto(url);
      assert.equal(await tab.locator('#x-focus-reader-toggle').count(), 0);
      await tab.evaluate(() => fetch('/i/api/graphql/test-media', {method: 'POST'}).then(r => r.json()));
      await tab.waitForTimeout(30);
      assert.equal(await tab.evaluate(() => document.getElementById('x-focus-reader-media-data')), null);
      await tab.close();
    });

    await scenario('options pack setup and manual article translation with cache and quota fallback', async () => {
      const extensionId = new URL(worker.url()).host;
      const options = await context.newPage();
      await options.goto(`chrome-extension://${extensionId}/options.html`);
      await options.locator('#enabled').waitFor();
      assert.equal(await options.locator('#enabled').isDisabled(), false);
      assert.match(await options.locator('#languages').textContent(), /영어.*일본어.*중국어/s);
      const englishRow = options.locator('.language-row').filter({hasText: '영어'});
      assert.match(await englishRow.textContent(), /다운로드 필요/);
      await englishRow.locator('button').click();
      await englishRow.getByText('사용 가능').waitFor();
      await englishRow.getByText('준비됨').waitFor();
      await options.locator('#enabled').check();
      await options.waitForFunction(() => document.getElementById('message').textContent.includes('표시합니다'));
      assert.deepEqual(await worker.evaluate(() => chrome.storage.local.get('articleTranslation')),
        {articleTranslation: {enabled: true}});
      await options.close();

      await worker.evaluate(() => chrome.storage.local.set({reading: true}));
      await page.goto('https://x.com/author/status/2133665154470683001');
      await page.locator('nav #x-focus-reader-toggle').waitFor();
      await page.evaluate(() => {
        document.querySelector('[data-testid="primaryColumn"]').innerHTML = `
          <div data-testid="twitterArticleReadView">
            <h1 data-testid="twitter-article-title">Sample English Article 2027</h1>
            <div data-testid="twitterArticleRichTextView">
              <div class="longform-unstyled">Everything continues to accelerate in AI. <a href="https://example.com">A link</a> stays.</div>
              <div class="longform-header-two">Ramp into the next phase</div>
              <div class="longform-blockquote">This is a special time.</div>
              <div data-testid="markdown-code-block"><code>do not translate</code></div>
            </div>
          </div>`;
        window.articleMarkup = document.querySelector('[data-testid="twitterArticleReadView"]').outerHTML;
      });
      const translateButton = page.locator('#x-focus-reader-article-translate');
      await translateButton.waitFor();
      assert.equal(await translateButton.textContent(), '번역 보기');
      assert.match(await page.locator('[data-testid="twitterArticleRichTextView"]').textContent(),
        /Everything continues to accelerate/);
      await translateButton.click();
      await page.getByText('원본 보기').waitFor();
      const translatedText = await page.locator('[data-testid="twitterArticleRichTextView"]').textContent();
      assert.match(translatedText, /KO\[Everything continues to accelerate/);
      assert.match(translatedText, /KO\[This is a special time\.\]/);
      assert.match(translatedText, /do not translate/);
      assert.equal(await page.locator('[data-testid="twitterArticleRichTextView"] a').getAttribute('href'),
        'https://example.com');
      await page.evaluate(() => {
        document.querySelector('[data-testid="twitterArticleReadView"]').outerHTML = window.articleMarkup;
      });
      await page.getByText('원본 보기').waitFor();
      await page.waitForFunction(() => document.querySelector('[data-testid="twitterArticleRichTextView"]')?.textContent.includes('KO['));
      const remountedText = await page.locator('[data-testid="twitterArticleRichTextView"]').textContent();
      assert.match(remountedText, /KO\[Everything continues to accelerate/);
      assert.equal(remountedText.includes('RE['), false);
      await translateButton.click();
      await page.getByText('번역 보기').waitFor();
      assert.match(await page.locator('[data-testid="twitterArticleRichTextView"]').textContent(),
        /Everything continues to accelerate/);
      assert.equal(await page.locator('[data-testid="twitterArticleRichTextView"]').textContent().then(t => t.includes('KO[')), false);
      await page.evaluate(() => {
        document.querySelector('[data-testid="twitterArticleReadView"]').outerHTML = window.articleMarkup;
      });
      await page.getByText('번역 보기').waitFor();
      assert.match(await page.locator('[data-testid="twitterArticleRichTextView"]').textContent(),
        /Everything continues to accelerate/);
      assert.equal(await page.locator('[data-testid="twitterArticleRichTextView"]').textContent().then(t => t.includes('KO[')), false);
      await translateButton.click();
      await page.getByText('원본 보기').waitFor();
      const cachedText = await page.locator('[data-testid="twitterArticleRichTextView"]').textContent();
      assert.match(cachedText, /KO\[Everything continues to accelerate/);
      assert.equal(cachedText.includes('RE['), false);
      await translateButton.click();
      await page.getByText('번역 보기').waitFor();
      await page.evaluate(() => {
        document.querySelector('[data-testid="twitterArticleReadView"]').innerHTML = `
          <h1 data-testid="twitter-article-title">한국어 아티클</h1>
          <div data-testid="twitterArticleRichTextView">
            <div class="longform-unstyled">이미 한국어로 작성된 본문입니다.</div>
          </div>`;
      });
      await page.waitForFunction(() => !document.getElementById('x-focus-reader-article-translate'));
      for (const [title, body, prefix] of [
        ['日本語の記事', 'これは日本語で書かれた記事の本文です。', 'JA['],
        ['中文文章', '这是一篇用中文写的文章正文。', 'ZH[']
      ]) {
        await page.evaluate(([titleText, bodyText]) => {
          document.querySelector('[data-testid="twitterArticleReadView"]').innerHTML = `
            <h1 data-testid="twitter-article-title">${titleText}</h1>
            <div data-testid="twitterArticleRichTextView">
              <div class="longform-unstyled">${bodyText}</div>
            </div>`;
        }, [title, body]);
        await translateButton.waitFor();
        assert.ok((await page.locator('[data-testid="twitterArticleRichTextView"]').textContent()).includes(body));
        await translateButton.click();
        await page.getByText('원본 보기').waitFor();
        assert.match(await page.locator('[data-testid="twitterArticleRichTextView"]').textContent(), new RegExp(prefix.replace('[', '\\[')));
        await translateButton.click();
        await page.getByText('번역 보기').waitFor();
      }
      await page.evaluate(() => {
        document.querySelector('[data-testid="twitterArticleReadView"]').innerHTML = `
          <h1 data-testid="twitter-article-title">Global AI ecosystem notes from Seoul (서울) and kaizen (かいぜん)</h1>
          <div data-testid="twitterArticleRichTextView">
            <div class="longform-unstyled">Visit <a href="https://example.com">the report</a>. __QUOTA__ Second sentence.</div>
            <div class="longform-unstyled" lang="ko">짧은 각주</div>
          </div>`;
      });
      await translateButton.waitFor();
      await worker.evaluate(() => chrome.offscreen.closeDocument().catch(() => {}));
      await translateButton.click();
      await page.getByText('원본 보기').waitFor();
      assert.equal(
        await page.locator('[data-testid="twitterArticleRichTextView"] a').getAttribute('href'),
        'https://example.com'
      );
      assert.match(
        await page.locator('[data-testid="twitterArticleRichTextView"]').textContent(),
        /KO\[Visit the report\. \]KO\[__QUOTA__ Second sentence\.\]/
      );
      await translateButton.click();
      await page.getByText('번역 보기').waitFor();
      await page.evaluate(() => {
        document.querySelector('[data-testid="twitterArticleReadView"]').innerHTML = `
          <h1 data-testid="twitter-article-title">日本語の長文記事</h1>
          <div data-testid="twitterArticleRichTextView">
            <div class="longform-unstyled">これは最初の非常に長い文__QUOTA__です。そして二番目の長い文もここに続きます。</div>
          </div>`;
      });
      await translateButton.waitFor();
      await translateButton.click();
      await page.getByText('원본 보기').waitFor();
      assert.match(
        await page.locator('[data-testid="twitterArticleRichTextView"]').textContent(),
        /JA\[これは最初の非常に長い文__QUOTA__です。\]JA\[そして二番目の長い文もここに続きます。\]/
      );
      await translateButton.click();
      await page.getByText('번역 보기').waitFor();
      assert.equal(await page.evaluate(() => {
        const box = document.createElement('div');
        box.setAttribute('contenteditable', '');
        document.body.append(box);
        let reached = false;
        box.addEventListener('keydown', () => { reached = true; });
        box.dispatchEvent(new KeyboardEvent('keydown', {key: 'l', bubbles: true, cancelable: true}));
        box.remove();
        return reached;
      }), true);
      await worker.evaluate(() => chrome.storage.local.set({reading: false}));
      await page.goto(url);
      await page.locator('nav button[aria-pressed=false]').waitFor();
    });

    await scenario('media download menu, multi-video isolation, lightbox, and background validation', async () => {
      const downloads = () => worker.evaluate(() => self.__downloads || []);
      await worker.evaluate(() => {
        self.__downloads = [];
        chrome.downloads.download = async options => {
          self.__downloads.push(options);
          return 42;
        };
      });
      await page.goto('https://x.com/author/status/555');
      await page.locator('nav #x-focus-reader-toggle').waitFor();
      await page.evaluate(() => {
        document.querySelector('[data-testid="primaryColumn"]').innerHTML = `
          <article data-testid="tweet">
            <a href="/author/status/555"><time></time></a>
            <img id="photo1" src="https://pbs.twimg.com/media/PHOTO1?format=jpg&name=small">
            <img id="photo2" src="https://pbs.twimg.com/media/PHOTO2?format=png&name=large">
            <video id="gif" poster="https://pbs.twimg.com/tweet_video_thumb/GIFTHUMB.jpg" src="blob:https://x.com/abc"></video>
            <video id="video1" poster="https://pbs.twimg.com/ext_tw_video_thumb/VID123/pu/img/x.jpg" src="blob:https://x.com/def"></video>
          </article>`;
        window.menuEscapes = 0;
        window.menuPointerCloses = 0;
        window.ignoreEscape = true;
        document.addEventListener('keydown', event => {
          if (event.key !== 'Escape') return;
          window.menuEscapes++;
          if (!window.ignoreEscape) document.querySelector('#x-menu')?.remove();
        });
        document.addEventListener('pointerdown', event => {
          if (!document.querySelector('#x-menu') || event.target.closest?.('#x-menu')) return;
          window.menuPointerCloses++;
          document.querySelector('#x-menu').remove();
        }, true);
      });
      await page.evaluate(() => fetch('/i/api/graphql/test-media', {method: 'POST'}).then(r => r.json()));
      await page.waitForFunction(() =>
        document.getElementById('x-focus-reader-media-data')?.textContent.includes('VID123'));
      const openMenu = async (selector, extra = {}) => {
        await page.locator(selector).dispatchEvent('contextmenu', {bubbles: true, button: 2, ...extra});
        await page.evaluate(() => document.body.insertAdjacentHTML('beforeend',
          `<div id="x-menu" role="menu"><div role="menuitem" class="menu-item"><svg viewBox="0 0 20 20"></svg><span>사진 링크 복사</span></div></div>`));
        return page.locator('#x-menu [data-x-focus-download]');
      };
      const item1 = await openMenu('#photo1');
      await item1.waitFor();
      assert.match(await item1.textContent(), /다운로드/);
      assert.equal(await item1.evaluate(el => el.classList.contains('menu-item')), true);
      assert.equal(await item1.locator('span').evaluate(el => getComputedStyle(el).fontWeight), '600');
      assert.equal(await item1.locator('svg').getAttribute('viewBox'), '0 0 24 24');
      await page.evaluate(() => {
        document.querySelector('#x-menu').innerHTML = '<div role="menuitem"><span>다른 항목</span></div>';
      });
      await page.locator('#x-menu [data-x-focus-download]').waitFor();
      await page.locator('#x-menu [data-x-focus-download]').click();
      await page.waitForFunction(() => window.menuPointerCloses > 0);
      assert.ok(await page.evaluate(() => window.menuEscapes > 0));
      assert.equal(await page.locator('#x-menu').count(), 0);
      assert.deepEqual(await downloads(), [{
        url: 'https://pbs.twimg.com/media/PHOTO1?format=jpg&name=orig',
        filename: 'author-555-1.jpg',
        saveAs: false,
        conflictAction: 'uniquify'
      }]);
      const item2 = await openMenu('#photo2');
      await item2.waitFor();
      await item2.click();
      await page.waitForFunction(() => window.menuPointerCloses > 1);
      assert.deepEqual((await downloads())[1], {
        url: 'https://pbs.twimg.com/media/PHOTO2?format=png&name=orig',
        filename: 'author-555-2.png',
        saveAs: false,
        conflictAction: 'uniquify'
      });
      const item3 = await openMenu('#gif');
      await item3.waitFor();
      await item3.click();
      await page.waitForFunction(() => window.menuPointerCloses > 2);
      assert.deepEqual((await downloads())[2], {
        url: 'https://video.twimg.com/tweet_video/GIFTHUMB.mp4',
        filename: 'author-555-3.mp4',
        saveAs: false,
        conflictAction: 'uniquify'
      });
      const item4 = await openMenu('#video1');
      await item4.waitFor();
      await item4.click();
      await page.waitForFunction(() => window.menuPointerCloses > 3);
      assert.deepEqual((await downloads())[3], {
        url: 'https://video.twimg.com/ext_tw_video/VID123/pu/vid/1280x720/high.mp4?tag=12',
        filename: 'author-555-4.mp4',
        saveAs: false,
        conflictAction: 'uniquify'
      });
      await page.evaluate(() => {
        document.querySelector('[data-testid="primaryColumn"]').innerHTML = `
          <article data-testid="tweet">
            <a href="/other/status/999">본문 링크</a>
            <a href="/author/status/777"><time></time></a>
            <div data-testid="tweetText" id="plain-text">일반 본문</div>
            <div data-testid="videoComponent">
              <img src="https://pbs.twimg.com/ext_tw_video_thumb/VID123/pu/img/x.jpg">
              <video id="multi-v1" src="blob:https://x.com/v1"></video>
            </div>
            <div data-testid="videoComponent">
              <img src="https://pbs.twimg.com/ext_tw_video_thumb/VID456/pu/img/y.jpg">
              <video id="multi-v2" src="blob:https://x.com/v2"></video>
            </div>
          </article>`;
      });
      const itemMulti = await openMenu('#multi-v2');
      await itemMulti.waitFor();
      await itemMulti.click();
      await page.waitForFunction(() => window.menuPointerCloses > 4);
      assert.deepEqual((await downloads())[4], {
        url: 'https://video.twimg.com/ext_tw_video/VID456/pu/vid/1280x720/second.mp4?tag=12',
        filename: 'author-777-2.mp4',
        saveAs: false,
        conflictAction: 'uniquify'
      });
      await page.locator('#plain-text').dispatchEvent('contextmenu', {bubbles: true, button: 2});
      await page.evaluate(() => document.body.insertAdjacentHTML('beforeend',
        `<div id="x-menu" role="menu"><div role="menuitem"><span>다른 항목</span></div></div>`));
      await page.waitForTimeout(50);
      assert.equal(await page.locator('#x-menu [data-x-focus-download]').count(), 0);
      await page.evaluate(() => document.querySelector('#x-menu')?.remove());
      await page.evaluate(() => {
        history.pushState({}, '', '/author/status/555/photo/2');
        document.body.insertAdjacentHTML('beforeend', `
          <div id="lightbox" role="dialog" style="position:fixed;inset:0;width:200px;height:120px">
            <img id="lb-photo" src="https://pbs.twimg.com/media/LBPHOTO?format=jpg&name=large"
              style="position:absolute;inset:0;width:200px;height:120px">
            <div id="lb-overlay" style="position:absolute;inset:0;width:200px;height:120px"></div>
          </div>`);
      });
      await page.locator('#lb-overlay').click({button: 'right'});
      await page.evaluate(() => document.body.insertAdjacentHTML('beforeend',
        `<div id="x-menu" role="menu"><div role="menuitem" class="menu-item"><svg viewBox="0 0 20 20"></svg><span>사진 링크 복사</span></div></div>`));
      const itemLb = page.locator('#x-menu [data-x-focus-download]');
      await itemLb.waitFor();
      await itemLb.click();
      await page.waitForFunction(() => window.menuPointerCloses > 5);
      assert.deepEqual((await downloads())[5], {
        url: 'https://pbs.twimg.com/media/LBPHOTO?format=jpg&name=orig',
        filename: 'author-555-2.jpg',
        saveAs: false,
        conflictAction: 'uniquify'
      });
      await page.evaluate(() => document.querySelector('#lightbox')?.remove());
      await page.locator('header').dispatchEvent('contextmenu', {bubbles: true, button: 2});
      await page.evaluate(() => document.body.insertAdjacentHTML('beforeend',
        `<div id="x-menu" role="menu"><div role="menuitem"><span>다른 항목</span></div></div>`));
      await page.waitForTimeout(50);
      assert.equal(await page.locator('#x-menu [data-x-focus-download]').count(), 0);
      await page.evaluate(() => document.querySelector('#x-menu')?.remove());
      const extensionId = new URL(worker.url()).host;
      const extensionPage = await context.newPage();
      await extensionPage.goto(`chrome-extension://${extensionId}/options.html`);
      const invalid = await extensionPage.evaluate(() => chrome.runtime.sendMessage({
        type: 'x-reader:download-media', url: 'https://example.com/a.jpg', filename: 'a.jpg'
      }));
      assert.equal(invalid.ok, false);
      assert.equal(invalid.error, 'disallowed-url');
      const before = (await downloads()).length;
      const sanitized = await extensionPage.evaluate(() => chrome.runtime.sendMessage({
        type: 'x-reader:download-media',
        url: 'https://pbs.twimg.com/media/SAFE?format=jpg&name=orig',
        filename: '../../evil.jpg'
      }));
      assert.equal(sanitized.ok, true);
      assert.equal((await downloads())[before].filename, '_.._evil.jpg');
      const dotsOnly = await extensionPage.evaluate(() => chrome.runtime.sendMessage({
        type: 'x-reader:download-media',
        url: 'https://pbs.twimg.com/media/SAFE?format=jpg&name=orig',
        filename: '  ..  '
      }));
      assert.equal(dotsOnly.ok, true);
      assert.equal((await downloads())[before + 1].filename, 'x-media');
      await extensionPage.close();
      await page.goto(url);
      await page.locator('nav button[aria-pressed=false]').waitFor();
    });

    await scenario('extension reload preserves toggle behavior without page errors', async () => {
      const stopped = require('node:events').once(worker, 'close', {signal: AbortSignal.timeout(5000)});
      await worker.evaluate(() => { setTimeout(() => chrome.runtime.reload(), 50); });
      await stopped;
      await toggle.click();
      assert.equal(await controls.count(), 0);
      assert.deepEqual(errors, []);
    });
  } finally {
    await context.close();
  }
})();
