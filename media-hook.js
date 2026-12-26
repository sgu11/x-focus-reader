(() => {
  if (!matchMedia('(display-mode: standalone)').matches) return;

  const DATA_ID = 'x-focus-reader-media-data';
  const MAX_ENTRIES = 500;
  const entries = new Map();
  const xhrUrls = new WeakMap();
  let dirty = false;

  function publish() {
    if (!document.documentElement) return;
    let node = document.getElementById(DATA_ID);
    if (!node) {
      node = document.createElement('script');
      node.type = 'application/json';
      node.id = DATA_ID;
      node.hidden = true;
      (document.head || document.documentElement).append(node);
    }
    node.textContent = JSON.stringify(Object.fromEntries(entries));
  }

  function idCandidates(raw) {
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

  function remember(id, url) {
    if (!id) return;
    if (entries.get(id) === url) return;
    entries.delete(id);
    entries.set(id, url);
    while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value);
    dirty = true;
  }

  function scanMediaObject(object) {
    const variants = object?.video_info?.variants;
    if (!Array.isArray(variants)) return;
    const mp4s = variants.filter(variant => variant && typeof variant.url === 'string' &&
      /^https:\/\/video\.twimg\.com\/[^?#]+\.mp4(?:\?|$)/i.test(variant.url));
    if (!mp4s.length) return;
    mp4s.sort((a, b) => (Number(b.bit_rate) || 0) - (Number(a.bit_rate) || 0));
    const url = mp4s[0].url;
    const ids = new Set();
    for (const candidate of [object.media_url_https, object.preview_image_url, object.original_info?.url, url]) {
      for (const id of idCandidates(candidate)) ids.add(id);
    }
    if (typeof object.media_key === 'string') {
      ids.add(object.media_key);
      const match = object.media_key.match(/_(\d+)$/);
      if (match) ids.add(match[1]);
    }
    if (object.id_str) ids.add(String(object.id_str));
    for (const id of ids) remember(id, url);
  }

  function scanJson(value) {
    if (!value || typeof value !== 'object') return;
    const stack = [value];
    while (stack.length) {
      const current = stack.pop();
      if (!current || typeof current !== 'object') continue;
      if (!Array.isArray(current) && current.video_info) scanMediaObject(current);
      for (const child of Array.isArray(current) ? current : Object.values(current)) {
        if (child && typeof child === 'object') stack.push(child);
      }
    }
    if (dirty) {
      dirty = false;
      publish();
    }
  }

  function scanText(text) {
    if (typeof text !== 'string' || !text.includes('"video_info"')) return;
    try {
      scanJson(JSON.parse(text));
    } catch {}
  }

  const originalFetch = window.fetch;
  if (typeof originalFetch === 'function') {
    window.fetch = function(...args) {
      const result = originalFetch.apply(this, args);
      try {
        const input = args[0];
        const url = typeof input === 'string' ? input : input?.url || '';
        if (/\/i\/api\/graphql\//.test(url)) {
          result.then(response => {
            if (response && response.ok && typeof response.clone === 'function') {
              response.clone().text().then(scanText).catch(() => {});
            }
          }).catch(() => {});
        }
      } catch {}
      return result;
    };
  }

  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function(method, url, ...rest) {
    xhrUrls.set(this, typeof url === 'string' ? url : String(url));
    return originalOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function(...args) {
    if (/\/i\/api\/graphql\//.test(xhrUrls.get(this) || '')) {
      this.addEventListener('load', () => {
        try {
          if (!this.responseType || this.responseType === 'text') scanText(this.responseText);
          else if (this.responseType === 'json') scanJson(this.response);
        } catch {}
      }, {once: true});
    }
    return originalSend.apply(this, args);
  };
})();
