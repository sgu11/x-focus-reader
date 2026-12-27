(async () => {
  if (!matchMedia('(display-mode: standalone)').matches) return;

  const root = document.documentElement;
  const HOME_PATH = /^\/(?:home)?\/?$/;
  const STATUS_PATH = /^\/\w+\/status\/\d+\/?$/;
  const BLOCKED_POST_SHORTCUTS = new Set(['n', 'r', 't', 'l', 'b', 'm']);
  let marked = new Map();
  const button = document.createElement('button');
  button.id = 'x-focus-reader-toggle';
  button.type = 'button';
  button.setAttribute('aria-label', '읽기 전용 모드');
  button.innerHTML = `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
    <path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/></svg>`;

  function setMode(on) {
    root.toggleAttribute('data-x-reading', on);
    if (!on) {
      document.querySelectorAll('[data-x-detail]').forEach(el => el.removeAttribute('data-x-detail'));
      markBoundary(null, null);
    }
    button.setAttribute('aria-pressed', String(on));
    button.title = on ? '일반 모드로 전환' : '읽기 전용 모드로 전환';
  }
  // Reloading the extension leaves the old page's handlers alive without storage.
  async function withStorage(operation) {
    try {
      if (chrome.runtime?.id) return await operation(chrome.storage.local);
    } catch (error) {
      if (error.message !== 'Extension context invalidated.') throw error;
    }
  }

  const saved = await withStorage(storage => storage.get('reading'));
  setMode(saved?.reading ?? globalThis.xReaderDefault ?? false);
  button.onclick = async event => {
    event.stopPropagation();
    const reading = !root.hasAttribute('data-x-reading');
    clearPreview();
    setMode(reading);
    if (reading) mount();
    await withStorage(storage => storage.set({reading}));
  };

  function isComposerSibling(el) {
    // X gives the media picker its own nav/tablist; exclude timeline nodes.
    return el.matches('div, form') &&
      !el.querySelector('article, [data-testid="cellInnerDiv"]') &&
      Boolean(el.querySelector('[data-testid^="tweetTextarea_"], [data-testid="toolBar"], [data-testid="tweetButtonInline"]'));
  }

  function isEmptySpacer(el) {
    return el.matches('div, hr, [role="separator"]') &&
      !el.textContent.trim() &&
      !el.querySelector('button, a, img, svg, [role="button"], [role="progressbar"]');
  }

  // Follow only the seam between the sticky tabs and the feed; X leaves
  // empty siblings around the composer even after its controls disappear.
  function markBoundary(bar, feed) {
    if (!bar && !feed && marked.size === 0) return;
    const next = new Map();
    const markSpacer = el => {
      if (isComposerSibling(el) || isEmptySpacer(el)) next.set(el, 'spacer');
    };
    const pos = bar && feed ? bar.compareDocumentPosition(feed) : 0;
    if ((pos & Node.DOCUMENT_POSITION_FOLLOWING) && !(pos & Node.DOCUMENT_POSITION_DISCONNECTED)) {
      let common = bar.parentElement;
      while (common && !common.contains(feed)) common = common.parentElement;
      if (common) {
        for (let el = bar; el !== common; el = el.parentElement) {
          next.set(el, el === bar ? 'tabs' : 'header');
          if (el.parentElement === common) break;
          for (let sib = el.nextElementSibling; sib; sib = sib.nextElementSibling) markSpacer(sib);
        }
        for (let el = feed; el !== common; el = el.parentElement) {
          next.set(el, 'feed');
          for (let sib = el.previousElementSibling; sib && !sib.contains(bar); sib = sib.previousElementSibling) {
            markSpacer(sib);
          }
        }
      }
    }
    for (const el of marked.keys()) {
      if (!next.has(el)) el.removeAttribute('data-x-boundary');
    }
    for (const [el, part] of next) {
      if (marked.get(el) !== part) el.setAttribute('data-x-boundary', part);
    }
    marked = next;
  }

  // X renders all previews in the same portal. Check the trigger, not just
  // the author, since the same account can also appear in a reply.
  let trigger;
  let triggerPath;
  let previousCards;
  let preview;
  const cards = '[data-testid="hoverCardParent"]';
  function clearPreview() {
    preview?.removeAttribute('data-x-author-card');
    preview = trigger = triggerPath = previousCards = undefined;
  }

  document.addEventListener('pointerover', event => {
    if (!root.hasAttribute('data-x-reading') || !(event.target instanceof Element) ||
        event.target.closest(cards)) return;
    const link = event.target.closest('[data-testid="Tweet-User-Avatar"] a, [data-testid="User-Name"] a');
    const crossingGapToPreview = preview?.isConnected && !event.target.closest('a, button, [role="link"]');
    if (trigger && (trigger === link || crossingGapToPreview)) return;
    if (trigger) clearPreview();
    const post = link?.closest('article[data-testid="tweet"]');
    const path = location.pathname;
    if (!post || post !== detailPost(post.closest('[data-testid="primaryColumn"]')) ||
        !STATUS_PATH.test(path) ||
        link.pathname.toLowerCase() !== path.split('/status/')[0].toLowerCase() ||
        link.parentElement?.closest('[role="link"]')) return;
    trigger = link;
    triggerPath = path;
    // Previous previews can stay mounted while X animates them out.
    previousCards = new Set(document.querySelectorAll(cards));
  }, true);

  function updatePreview() {
    if (!trigger) return;
    if (!trigger.isConnected || triggerPath !== location.pathname ||
        trigger.closest('article[data-testid="tweet"]') !==
          detailPost(trigger.closest('[data-testid="primaryColumn"]'))) {
      clearPreview();
      return;
    }
    if (preview?.isConnected) return;
    preview = Array.from(document.querySelectorAll(cards)).find(card => !previousCards.has(card) &&
      [...card.querySelectorAll('a')].some(a => a.pathname.toLowerCase() === trigger.pathname.toLowerCase()));
    preview?.setAttribute('data-x-author-card', '');
  }

  // Thread pages include ancestors and replies. Only the expanded post links
  // to the current status, including when it is a long post with a quote.
  // Edited posts link their timestamp to /history and views to /analytics.
  function statusLink(post, path) {
    const target = path.replace(/\/$/, '').toLowerCase();
    const links = [...post.querySelectorAll('time')]
      .map(time => time.closest('a[href]'))
      .filter(link => link && link.closest('article[data-testid="tweet"]') === post);
    links.push(...[...post.querySelectorAll('a[href]')]
      .filter(link => link.closest('article[data-testid="tweet"]') === post));
    return links.find(link => {
      try {
        const linkPath = new URL(link.href, location.href).pathname.replace(/\/$/, '').toLowerCase();
        if (linkPath === target) return true;
        if (!linkPath.startsWith(`${target}/`)) return false;
        return /^(?:history|analytics|photo\/\d+|video\/\d+)$/.test(linkPath.slice(target.length + 1));
      } catch {
        return false;
      }
    });
  }

  function detailPost(column) {
    const path = location.pathname;
    if (!root.hasAttribute('data-x-reading') || !STATUS_PATH.test(path)) return;
    const known = column?.querySelector('article[data-testid="tweet"][data-x-detail]');
    if (known && statusLink(known, path)) return known;
    for (const post of column?.querySelectorAll('article[data-testid="tweet"]') ?? []) {
      if (statusLink(post, path)) return post;
    }
  }

  function markDetail(column) {
    const post = detailPost(column);
    for (const el of document.querySelectorAll('[data-x-detail]')) {
      if (el !== post) el.removeAttribute('data-x-detail');
    }
    if (post && !post.hasAttribute('data-x-detail')) post.setAttribute('data-x-detail', '');
  }

  let autoTranslatedPath;
  function translateDetail(column) {
    const path = location.pathname;
    if (autoTranslatedPath === path) return;
    autoTranslatedPath = undefined;
    const post = detailPost(column);
    if (!post) return;
    const hasManualOriginalToggle = Boolean(
      post.querySelector('button[aria-label="원본 보기"], button[aria-label="Show original"]')
    );
    if (hasManualOriginalToggle) {
      autoTranslatedPath = path;
      return;
    }
    const translate = post.querySelector('button[aria-label="번역 보기"], button[aria-label="Show translation"]');
    if (!translate || translate.disabled || translate.getAttribute('aria-disabled') === 'true' ||
        translate.closest('[role="link"], [data-testid="tweetText"]')) return;
    autoTranslatedPath = path;
    translate.click();
  }

  const clickedShowMoreButtons = new WeakSet();
  function expandPosts(column) {
    if (!column || !readerActive()) return;
    if (!STATUS_PATH.test(location.pathname) && !homeWithTabs()) return;
    for (const more of column.querySelectorAll('button[data-testid="tweet-text-show-more-link"]')) {
      if (clickedShowMoreButtons.has(more) || more.disabled || more.ariaDisabled === 'true' ||
          more.closest('a, [role="link"]') || !more.checkVisibility()) continue;
      const post = more.closest('article[data-testid="tweet"]');
      const text = post?.querySelector('[data-testid="tweetText"]');
      if (!text || post.parentElement.closest('article') || text.closest('article') !== post ||
          text.closest('a, [role="link"]')) continue;
      clickedShowMoreButtons.add(more);
      more.click();
    }
  }

  // Keep the button outside the scrolling tablist and its keyboard navigation.
  function mount() {
    const isHome = HOME_PATH.test(location.pathname);
    root.toggleAttribute('data-x-home', isHome);
    const column = document.querySelector('[data-testid="primaryColumn"]');
    const tabs = column?.querySelector('[role="tablist"]:has([role="tab"])');
    const bar = tabs?.closest('nav') || tabs?.parentElement;
    if (bar && button.parentElement !== bar) {
      bar.append(button);
    }
    if (!root.hasAttribute('data-x-reading')) {
      markBoundary(null, null);
      return;
    }
    updatePreview();
    markDetail(column);
    translateDetail(column);
    const post = isHome && column?.querySelector('article[data-testid="tweet"]');
    const feed = post && (post.closest('section') || post.closest('[data-testid="cellInnerDiv"]')?.parentElement || post);
    markBoundary(bar, feed);
    expandPosts(column);
  }
  mount();
  new MutationObserver(mount).observe(document.body, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ['aria-label', 'disabled', 'aria-disabled', 'tabindex']
  });

  function readerActive() {
    return root.hasAttribute('data-x-reading') && !document.querySelector('[role="dialog"], [role="menu"]');
  }

  function homeWithTabs() {
    return HOME_PATH.test(location.pathname) && button.isConnected;
  }

  function onReaderHome() {
    return readerActive() && homeWithTabs();
  }

  function newPostsButton(column) {
    // X keeps an invisible notification pill mounted even with no updates.
    const pill = column.querySelector('[data-testid="pillLabel"]')?.closest('button');
    if (pill && pill.ariaHidden !== 'true' && !pill.disabled &&
        getComputedStyle(pill).pointerEvents !== 'none' && pill.checkVisibility()) return pill;
    for (const row of column.querySelectorAll('section :is(button, [role="button"])')) {
      if (row.closest('article, [aria-hidden="true"]') || row.disabled || row.ariaDisabled === 'true') continue;
      const label = row.textContent.trim().replace(/\s+/g, ' ');
      if (/^(?:(?:새(?:로운)?\s*|[\d,]+\s*(?:개\s*)?)게시물 보기|show (?:new|[\d,]+) posts?)$/i.test(label) &&
          row.checkVisibility()) return row;
    }
  }

  let pendingBack;
  function backToLatest() {
    clearTimeout(pendingBack);
    const column = button.closest('[data-testid="primaryColumn"]');
    const tab = button.parentElement.querySelector('[role="tab"][aria-selected="true"]');
    const deadline = performance.now() + 1200;
    function showLatest(first) {
      if (!onReaderHome() || !column?.isConnected || (tab && (!tab.isConnected || tab.ariaSelected !== 'true'))) return;
      if (!first && (window.scrollY !== 0 || performance.now() > deadline)) return;
      const update = newPostsButton(column);
      if (update) update.click();
      if (first || update) window.scrollTo({top: 0, behavior: 'instant'});
      // Virtualized rows reappear after the scroll, sometimes several frames later.
      if (!update) pendingBack = setTimeout(showLatest, 100);
    }
    showLatest(true);
  }

  window.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey ||
        !(event.key === 'BrowserBack' || (event.altKey && event.key === 'ArrowLeft')) || !onReaderHome()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) backToLatest();
  }, true);

  for (const type of ['mousedown', 'mouseup', 'auxclick']) {
    window.addEventListener(type, event => {
      if (event.button !== 3 || !onReaderHome()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (type === 'mouseup') backToLatest();
    }, true);
  }

  window.addEventListener('keydown', event => {
    if (!root.hasAttribute('data-x-reading') || event.ctrlKey || event.metaKey ||
        event.altKey || event.isComposing || event.target?.isContentEditable ||
        event.target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    if (BLOCKED_POST_SHORTCUTS.has(event.key.toLowerCase())) {
      event.stopImmediatePropagation();
    }
  }, true);
})();
