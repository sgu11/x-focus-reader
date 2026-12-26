(() => {
  if (!matchMedia('(display-mode: standalone)').matches) return;

  const GRAPHQL_DATA_ID = 'x-focus-reader-media-data';
  const DOWNLOAD_ITEM = '[data-x-focus-download]';
  const MEDIA_SELECTOR = 'article[data-testid="tweet"]';
  const MEDIA_CONTAINER_SELECTOR = '[data-testid="tweetPhoto"], [data-testid="videoComponent"], [data-testid="videoPlayer"]';

  let pending;

  document.addEventListener('contextmenu', event => {
    const point = {x: event.clientX, y: event.clientY};
    const target = mediaTarget(event.target, point);
    pending = target ? {target, point, time: Date.now()} : undefined;
    setTimeout(syncMenu, 0);
  }, true);

  document.addEventListener('pointerdown', event => {
    if (event.button === 2 || event.target.closest?.(DOWNLOAD_ITEM)) return;
    pending = undefined;
  }, true);

  function mediaAtPoint(point, scope) {
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return null;
    return document.elementsFromPoint?.(point.x, point.y)
      ?.find(el => el instanceof Element && el.matches('img, video') &&
        (!scope || scope.contains(el))) || null;
  }

  function mediaTarget(target, point) {
    if (!(target instanceof Element)) return null;
    const direct = target.closest('img, video');
    if (direct) return direct;
    const container = target.closest(MEDIA_CONTAINER_SELECTOR);
    const article = target.closest(MEDIA_SELECTOR);
    const scope = container || article || target.closest('[role="dialog"]');
    const under = mediaAtPoint(point, scope);
    if (under) return under;
    return container || null;
  }

  function normalizePhotoUrl(raw) {
    let url;
    try {
      url = new URL(raw, location.href);
    } catch {
      return null;
    }
    if (url.protocol !== 'https:' || url.hostname !== 'pbs.twimg.com') return null;
    const match = url.pathname.match(/^\/media\/([^/?#]+)/);
    if (!match) return null;
    url.searchParams.set('name', 'orig');
    const rawExt = (url.searchParams.get('format') ||
      (url.pathname.includes('.') ? url.pathname.split('.').pop() : '') || '').toLowerCase();
    const ext = /^(?:jpe?g|png|webp|gif)$/.test(rawExt) ? (rawExt === 'jpeg' ? 'jpg' : rawExt) : 'jpg';
    return {url: url.href, ext, id: decodeURIComponent(match[1]).replace(/\.[a-z0-9]+$/i, '')};
  }

  function normalizeVideoUrl(raw) {
    let url;
    try {
      url = new URL(raw, location.href);
    } catch {
      return null;
    }
    if (url.protocol !== 'https:' || url.hostname !== 'video.twimg.com') return null;
    if (!/\.mp4$/i.test(url.pathname)) return null;
    const ids = idsFromUrl(url.href);
    return {
      url: url.href,
      ext: 'mp4',
      id: ids[ids.length - 1] || url.pathname.split('/').pop().replace(/\.mp4$/i, '')
    };
  }

  function idsFromUrl(raw) {
    if (typeof raw !== 'string' || !raw) return [];
    try {
      const url = new URL(raw, location.href);
      if (!/(?:^|\.)twimg\.com$/i.test(url.hostname)) return [];
      const match = url.pathname.match(
        /(?:ext_tw_video_thumb|amplify_video_thumb|tweet_video_thumb|ext_tw_video|amplify_video|tweet_video)\/([^/?#]+)/
      );
      if (!match) return [];
      const id = decodeURIComponent(match[1]);
      const out = [id];
      const stripped = id.replace(/\.[a-z0-9]+$/i, '');
      if (stripped && stripped !== id) out.push(stripped);
      return out;
    } catch {
      return [];
    }
  }

  function readVideoMap() {
    try {
      const text = document.getElementById(GRAPHQL_DATA_ID)?.textContent;
      const value = text ? JSON.parse(text) : {};
      return value && typeof value === 'object' ? value : {};
    } catch {
      return {};
    }
  }

  function lookupVideoUrl(ids) {
    if (!ids.length) return null;
    const map = readVideoMap();
    for (const id of ids) {
      const media = normalizeVideoUrl(map[id]);
      if (media) return media;
    }
    return null;
  }

  function videoScope(video) {
    const explicit = video.closest('[data-testid="videoPlayer"], [data-testid="videoComponent"]');
    if (explicit && explicit.querySelectorAll('video').length === 1) return explicit;
    const article = video.closest(MEDIA_SELECTOR);
    let scope = video.parentElement;
    if (!scope || scope.querySelectorAll('video').length > 1) return null;
    while (scope.parentElement &&
           (!article || article.contains(scope.parentElement)) &&
           scope.parentElement.querySelectorAll('video').length === 1) {
      scope = scope.parentElement;
      if (scope === article) break;
    }
    return scope;
  }

  function videoIds(video) {
    const ids = new Set();
    const add = raw => {
      for (const id of idsFromUrl(raw)) ids.add(id);
    };
    add(video.poster);
    add(video.currentSrc);
    add(video.src);
    for (const source of video.querySelectorAll('source')) add(source.src);
    const scope = videoScope(video);
    for (const img of scope?.querySelectorAll('img') ?? []) {
      add(img.currentSrc);
      add(img.src);
    }
    return [...ids];
  }

  function resolveImage(img) {
    const raw = img.currentSrc || img.src;
    const photo = normalizePhotoUrl(raw);
    if (photo) return mediaResult(img, photo.url, photo.ext, photo.id);
    const ids = idsFromUrl(raw);
    const video = lookupVideoUrl(ids);
    return video ? mediaResult(img, video.url, 'mp4', video.id) : null;
  }

  function resolveVideo(video) {
    for (const raw of [video.currentSrc, video.src, ...video.querySelectorAll('source')].map(s => s.src || s)) {
      const direct = normalizeVideoUrl(raw);
      if (direct) return mediaResult(video, direct.url, direct.ext, direct.id);
    }
    const ids = videoIds(video);
    const mapped = lookupVideoUrl(ids);
    if (mapped) return mediaResult(video, mapped.url, mapped.ext, mapped.id);
    const resources = performance.getEntriesByType('resource')
      .map(entry => entry.name)
      .filter(name => /^https:\/\/video\.twimg\.com\/[^?#]+\.mp4(?:\?|$)/i.test(name));
    for (const id of ids) {
      const hit = resources.find(name => name.includes(`/${id}/`) || name.includes(`${id}.mp4`));
      const media = normalizeVideoUrl(hit);
      if (media) return mediaResult(video, media.url, media.ext, media.id);
    }
    return null;
  }

  function resolveMedia(entry) {
    if (!entry || Date.now() - entry.time > 5000) return null;
    const target = entry.target;
    if (!(target instanceof Element) || !target.isConnected) return null;
    let media = target;
    if (!media.matches('img, video')) {
      const container = target.closest(MEDIA_CONTAINER_SELECTOR) || target;
      const under = mediaAtPoint(entry.point, container);
      media = under || [...container.querySelectorAll('img, video')].find(candidate => mediaIdentity(candidate));
    }
    if (!media) return null;
    if (media.matches('img')) return resolveImage(media);
    if (media.matches('video')) return resolveVideo(media);
    return null;
  }

  function mediaIdentity(element) {
    if (!(element instanceof Element)) return null;
    if (element.matches('img')) {
      const raw = element.currentSrc || element.src;
      const photo = normalizePhotoUrl(raw);
      if (photo) return `photo:${photo.id}`;
      const ids = idsFromUrl(raw);
      return ids.length ? `video:${ids[ids.length - 1]}` : null;
    }
    if (element.matches('video')) {
      const ids = videoIds(element);
      if (ids.length) return `video:${ids[0]}`;
      for (const raw of [element.currentSrc, element.src, ...element.querySelectorAll('source')].map(s => s.src || s)) {
        const direct = normalizeVideoUrl(raw);
        if (direct) return `video:${direct.id}`;
      }
    }
    return null;
  }

  function mediaIndex(article, element) {
    if (!article) return 1;
    const seen = new Map();
    let index = 0;
    let found = 1;
    for (const candidate of article.querySelectorAll('img, video')) {
      const key = mediaIdentity(candidate);
      if (!key) continue;
      if (!seen.has(key)) seen.set(key, ++index);
      if (candidate === element) found = seen.get(key);
    }
    return found;
  }

  function statusInfoFromPath(pathname) {
    const match = pathname.match(/^\/([^/]+)\/status\/(\d+)(?:\/(?:photo|video)\/(\d+))?/);
    if (!match) return null;
    return {
      handle: match[1],
      statusId: match[2],
      mediaNum: match[3] ? Number(match[3]) : null
    };
  }

  function buildFilename(element, ext, mediaId) {
    const article = element.closest?.(MEDIA_SELECTOR) || null;
    let info = null;
    if (article) {
      const ownLinks = [
        ...[...article.querySelectorAll('time')]
          .map(time => time.closest('a[href*="/status/"]'))
          .filter(link => link && link.closest(MEDIA_SELECTOR) === article),
        ...[...article.querySelectorAll('a[href*="/status/"]')]
          .filter(link => link.closest(MEDIA_SELECTOR) === article)
      ];
      for (const link of ownLinks) {
        try {
          info = statusInfoFromPath(new URL(link.href, location.href).pathname);
          if (info) break;
        } catch {}
      }
    } else {
      info = statusInfoFromPath(location.pathname);
    }
    const safeHandle = (info?.handle || '').replace(/[^A-Za-z0-9_]/g, '');
    const safeExt = /^[a-z0-9]{2,5}$/i.test(ext) ? ext.toLowerCase() : 'bin';
    if (safeHandle && info?.statusId) {
      const index = article ? mediaIndex(article, element) : (info.mediaNum || 1);
      return `${safeHandle}-${info.statusId}-${index}.${safeExt}`;
    }
    const safeId = String(mediaId || 'media').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60) || 'media';
    return `x-media-${safeId}.${safeExt}`;
  }

  function mediaResult(element, url, ext, mediaId) {
    return {url, filename: buildFilename(element, ext, mediaId)};
  }

  function isVisible(element) {
    if (!element?.isConnected) return false;
    if (element.checkVisibility) return element.checkVisibility();
    return Boolean(element.offsetWidth || element.offsetHeight || element.getClientRects().length);
  }

  function findOpenMenu() {
    const menus = [...document.querySelectorAll('[role="menu"]')].filter(isVisible);
    if (menus.length) return menus[menus.length - 1];
    const dropdowns = [...document.querySelectorAll('[data-testid="Dropdown"]')]
      .filter(menu => isVisible(menu) && menu.querySelector('[role="menuitem"]'));
    return dropdowns[dropdowns.length - 1] || null;
  }

  function createItem(menu, media, entry) {
    const template = [...menu.querySelectorAll('[role="menuitem"]')]
      .find(item => !item.hasAttribute('data-x-focus-download'));
    let item;
    if (template) {
      item = template.cloneNode(true);
      for (const node of [item, ...item.querySelectorAll('*')]) {
        for (const attr of ['id', 'href', 'data-testid', 'aria-label', 'aria-expanded', 'aria-haspopup', 'aria-controls']) {
          node.removeAttribute(attr);
        }
      }
      item.setAttribute('role', 'menuitem');
      item.setAttribute('tabindex', '0');
      item.setAttribute('data-x-focus-download', '');
      item.setAttribute('aria-label', '미디어 다운로드');
      const icon = item.querySelector('svg');
      const path = 'M12 3v12m0 0-4-4m4 4 4-4M5 21h14';
      if (icon) {
        icon.setAttribute('aria-hidden', 'true');
        icon.setAttribute('viewBox', '0 0 24 24');
        icon.setAttribute('fill', 'none');
        icon.setAttribute('stroke', 'currentColor');
        icon.setAttribute('stroke-width', '1.8');
        icon.setAttribute('stroke-linecap', 'round');
        icon.setAttribute('stroke-linejoin', 'round');
        icon.innerHTML = `<path d="${path}"/>`;
      } else {
        item.insertAdjacentHTML('afterbegin', `<svg aria-hidden="true" width="18" height="18"
          viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
          stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`);
      }
      const textNodes = [];
      const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        if (walker.currentNode.nodeValue.trim()) textNodes.push(walker.currentNode);
      }
      if (textNodes.length) {
        textNodes[0].nodeValue = '다운로드';
        for (const node of textNodes.slice(1)) node.nodeValue = '';
      } else {
        const label = document.createElement('span');
        label.textContent = '다운로드';
        item.append(label);
      }
    } else {
      item = document.createElement('div');
      item.setAttribute('role', 'menuitem');
      item.setAttribute('tabindex', '0');
      item.setAttribute('data-x-focus-download', '');
      item.setAttribute('aria-label', '미디어 다운로드');
      item.style.cssText = 'display:flex;align-items:center;gap:12px;padding:12px 16px;cursor:pointer;';
      item.innerHTML = `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 3v12m0 0-4-4m4 4 4-4M5 21h14"/></svg><span>다운로드</span>`;
    }
    const start = event => {
      if (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();
      try {
        if (chrome.runtime?.id) {
          chrome.runtime.sendMessage({
            type: 'x-reader:download-media',
            url: media.url,
            filename: media.filename
          }).then(response => {
            if (response && !response.ok) {
              console.warn('X Focus Reader download failed', response.error);
            }
          }, error => console.warn('X Focus Reader download failed', error));
        }
      } catch (error) {
        console.warn('X Focus Reader download failed', error);
      }
      closeMenu(menu, entry);
    };
    item.addEventListener('click', start);
    item.addEventListener('keydown', start);
    return item;
  }

  function pointerSequence(target, point, includeClick) {
    if (!(target instanceof Element)) return;
    const base = {
      bubbles: true, cancelable: true, composed: true, view: window,
      clientX: point?.x ?? 0, clientY: point?.y ?? 0,
      screenX: point?.x ?? 0, screenY: point?.y ?? 0,
      button: 0, buttons: 1
    };
    const pointer = {...base, pointerId: 1, pointerType: 'mouse', isPrimary: true};
    target.dispatchEvent(new PointerEvent('pointerdown', pointer));
    target.dispatchEvent(new MouseEvent('mousedown', base));
    target.dispatchEvent(new PointerEvent('pointerup', {...pointer, buttons: 0}));
    target.dispatchEvent(new MouseEvent('mouseup', {...base, buttons: 0}));
    if (includeClick) target.dispatchEvent(new MouseEvent('click', {...base, buttons: 0, detail: 1}));
  }

  function outsideTarget(menu, entry) {
    const candidate = entry?.target?.closest?.('[data-testid="primaryColumn"]') ||
      document.querySelector('[data-testid="primaryColumn"]');
    if (candidate instanceof Element && !menu.contains(candidate)) return candidate;
    return document.body;
  }

  function closeMenu(menu, entry) {
    const options = {
      key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true
    };
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    for (const target of [menu, document, window]) {
      target.dispatchEvent(new KeyboardEvent('keydown', options));
      target.dispatchEvent(new KeyboardEvent('keyup', options));
    }
    pointerSequence(outsideTarget(menu, entry), entry?.point, false);
    setTimeout(() => {
      if (menu.isConnected && isVisible(menu) && menu.querySelector(DOWNLOAD_ITEM)) {
        pointerSequence(document.body, entry?.point, true);
      }
    }, 0);
    pending = undefined;
  }

  function syncMenu() {
    if (!pending) return;
    if (Date.now() - pending.time > 5000) {
      pending = undefined;
      return;
    }
    const menu = findOpenMenu();
    if (!menu || menu.querySelector(DOWNLOAD_ITEM)) return;
    const entry = pending;
    const media = resolveMedia(entry);
    if (!media) return;
    menu.append(createItem(menu, media, entry));
  }

  new MutationObserver(syncMenu).observe(document.body, {childList: true, subtree: true});
  syncMenu();
})();
