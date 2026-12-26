(() => {
  if (!matchMedia('(display-mode: standalone)').matches) return;

  const root = document.documentElement;
  const SOURCE_LANGUAGES = ['en', 'ja', 'zh'];
  const TARGET_LANGUAGE = 'ko';
  const SETTINGS_KEY = 'articleTranslation';
  const BUTTON_ID = 'x-focus-reader-article-translate';
  const CACHE_TTL_MS = 15 * 60 * 1000;
  const CACHE_MAX_ENTRIES = 800;
  const BLOCK_SELECTOR = [
    '.longform-header-one', '.longform-header-one-narrow',
    '.longform-header-two', '.longform-header-two-narrow',
    '.longform-unstyled', '.longform-unstyled-narrow',
    '.longform-blockquote', '.longform-blockquote-narrow',
    '.longform-unordered-list-item', '.longform-unordered-list-item-narrow',
    '.longform-ordered-list-item', '.longform-ordered-list-item-narrow',
    'section[data-block="true"]',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'blockquote', 'figcaption'
  ].join(', ');
  const RICH_TEXT_SELECTOR = [
    '[data-testid="twitterArticleRichTextView"]',
    '[data-testid="longformRichTextComponent"]',
    '.public-DraftEditor-content'
  ].join(', ');

  let enabled = false;
  let activeRoot;
  let activePath;
  let activeLanguage;
  let button;
  let blocks = [];
  let records = new WeakMap();
  let translationRequested = false;
  let inFlight = false;
  let failed = false;
  let errorMessage = '';
  let requestId = 0;
  const availabilityCache = new Map();
  const pendingAvailability = new Map();
  const memoryTranslationCache = new Map();

  function sendMessage(message) {
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage(message, response => {
          const error = chrome.runtime.lastError;
          if (error) reject(new Error(error.message));
          else resolve(response);
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  function hash(text) {
    let value = 2166136261;
    for (let i = 0; i < text.length; i++) {
      value ^= text.charCodeAt(i);
      value = Math.imul(value, 16777619);
    }
    return (value >>> 0).toString(36);
  }

  function cacheKey(language, html) {
    return `${language}:${html.length}:${hash(html)}`;
  }

  function cacheGet(language, html) {
    const key = cacheKey(language, html);
    const entry = memoryTranslationCache.get(key);
    if (!entry) return undefined;
    if (entry.source !== html || Date.now() - entry.at > CACHE_TTL_MS) {
      if (Date.now() - entry.at > CACHE_TTL_MS) memoryTranslationCache.delete(key);
      return undefined;
    }
    memoryTranslationCache.delete(key);
    memoryTranslationCache.set(key, entry);
    return entry.html;
  }

  function cacheHas(language, html) {
    return cacheGet(language, html) !== undefined;
  }

  function cacheSet(language, html, translated) {
    const key = cacheKey(language, html);
    memoryTranslationCache.delete(key);
    memoryTranslationCache.set(key, {source: html, html: translated, at: Date.now()});
    while (memoryTranslationCache.size > CACHE_MAX_ENTRIES) {
      memoryTranslationCache.delete(memoryTranslationCache.keys().next().value);
    }
  }

  function normalizeLang(value) {
    if (!value) return null;
    const code = value.toLowerCase();
    if (code.startsWith('ko')) return 'ko';
    if (code.startsWith('ja')) return 'ja';
    if (code.startsWith('zh')) return 'zh';
    if (code.startsWith('en')) return 'en';
    return null;
  }

  function detectLanguage(container, blockList) {
    const sampled = blockList.slice(0, 12);
    const explicitCounts = new Map();
    let totalChars = 0;
    for (const block of sampled) {
      const length = (block.originalText || '').trim().length;
      totalChars += length;
      const lang = normalizeLang(block.originalLang);
      if (lang && length > 0) {
        explicitCounts.set(lang, (explicitCounts.get(lang) || 0) + length);
      }
    }
    if (explicitCounts.size > 0 && totalChars > 0) {
      const [topLang, topChars] = [...explicitCounts.entries()].sort((a, b) => b[1] - a[1])[0];
      if (topChars * 2 >= totalChars) return topLang;
    }
    const sample = sampled
      .map(block => block.originalText || '')
      .join(' ').slice(0, 3000);
    const hangul = (sample.match(/[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/g) || []).length;
    const kana = (sample.match(/[\u3040-\u30ff]/g) || []).length;
    const cjk = (sample.match(/[\u4e00-\u9fff]/g) || []).length;
    const latin = (sample.match(/[A-Za-z]/g) || []).length;
    if (hangul > 0 && hangul * 3 >= latin && hangul >= kana && hangul >= cjk) return 'ko';
    if (kana > 0 && (kana + cjk) * 3 >= latin && kana >= hangul && kana * 8 >= cjk) return 'ja';
    if (cjk > 0 && cjk * 3 >= latin && cjk > hangul) return 'zh';
    if (latin > 0) return 'en';
    return normalizeLang(container.getAttribute('lang'));
  }

  function findArticleRoot() {
    const view = document.querySelector('[data-testid="twitterArticleReadView"]');
    if (view) return view;
    const title = document.querySelector('[data-testid="twitter-article-title"]');
    if (title) {
      return title.closest('[data-testid="primaryColumn"], article, [role="article"]') || title.parentElement;
    }
    const heading = [...document.querySelectorAll('article h1, main h1')].find(el => {
      if (!el.textContent.trim()) return false;
      if (String(el.className).includes('font-article')) return true;
      return Boolean(el.closest('article')?.querySelector('[class*="font-article"]'));
    });
    return heading?.closest('article') || null;
  }

  function findTitle(container) {
    return container.querySelector('[data-testid="twitter-article-title"]') ||
      [...container.querySelectorAll('h1')].find(el => el.textContent.trim()) || null;
  }

  function collectBlockElements(container) {
    const title = findTitle(container);
    const rich = container.querySelector(RICH_TEXT_SELECTOR) || container;
    const seen = new Set();
    const candidates = [];
    if (title) {
      seen.add(title);
      candidates.push(title);
    }
    for (const el of rich.querySelectorAll(BLOCK_SELECTOR)) {
      if (!seen.has(el)) {
        seen.add(el);
        candidates.push(el);
      }
    }
    const hasNestedCandidate = new Set();
    for (const el of candidates) {
      for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        if (seen.has(parent)) hasNestedCandidate.add(parent);
        if (parent === container) break;
      }
    }
    return candidates.filter(el => {
      if (!el.isConnected || el.closest(`#${BUTTON_ID}`)) return false;
      if (el.matches('[data-testid="markdown-code-block"], pre, code, button, [role="button"], [translate="no"], .notranslate')) return false;
      if (el.closest('[data-testid="markdown-code-block"], pre, code, [translate="no"], .notranslate, [aria-hidden="true"]')) return false;
      if (el.parentElement?.closest('[data-x-article-translated]')) return false;
      if (el === title) return true;
      if (hasNestedCandidate.has(el)) return false;
      const text = (el.textContent || '').trim();
      return text.length >= 2 && /[A-Za-z\u1100-\u11ff\u3040-\u30ff\u3130-\u318f\u4e00-\u9fff\uac00-\ud7af]/.test(text);
    });
  }

  function restoreBlock(block) {
    if (!block.translated) return;
    block.element.replaceChildren(...block.originalNodes);
    if (block.originalLang === null) block.element.removeAttribute('lang');
    else block.element.setAttribute('lang', block.originalLang);
    if (block.originalDir === null) block.element.removeAttribute('dir');
    else block.element.setAttribute('dir', block.originalDir);
    block.element.removeAttribute('data-x-article-translated');
    block.element.removeAttribute('data-x-article-source-hash');
    block.translated = false;
    block.appliedHtml = '';
  }

  function restoreBlocks() {
    for (const block of blocks) restoreBlock(block);
  }

  function isSafeUrl(value) {
    const cleaned = String(value || '').replace(/[\x00-\x20\x7f]+/g, '');
    if (!cleaned) return false;
    try {
      const protocol = new URL(cleaned, location.href).protocol;
      return protocol === 'http:' || protocol === 'https:' || protocol === 'mailto:';
    } catch {
      return false;
    }
  }

  function sanitizeFragment(html) {
    const template = document.createElement('template');
    template.innerHTML = html;
    template.content.querySelectorAll(
      'script, style, iframe, object, embed, form, input, textarea, select, button, link, meta, base, template'
    ).forEach(el => el.remove());
    for (const el of template.content.querySelectorAll('*')) {
      for (const attr of [...el.attributes]) {
        const name = attr.name.toLowerCase();
        if (/^on/.test(name) || name === 'id' || name === 'srcdoc' || name === 'formaction' ||
            ((name === 'href' || name === 'src' || name === 'xlink:href' || name === 'action') &&
              !isSafeUrl(attr.value))) {
          el.removeAttribute(attr.name);
        }
      }
    }
    return template.content;
  }

  function applyTranslation(block, html) {
    const fragment = sanitizeFragment(html);
    if (!fragment.textContent.trim()) return false;
    block.element.replaceChildren(fragment);
    block.element.setAttribute('lang', TARGET_LANGUAGE);
    block.element.setAttribute('dir', 'auto');
    block.element.setAttribute('data-x-article-translated', '');
    block.element.setAttribute('data-x-article-source-hash', hash(block.originalHtml));
    block.translated = true;
    block.appliedHtml = block.element.innerHTML;
    return true;
  }

  function reconcileBlocks(elements) {
    const next = [];
    for (const element of elements) {
      let record = records.get(element);
      if (!record) {
        record = {
          element,
          originalNodes: Array.from(element.childNodes),
          originalHtml: element.innerHTML,
          originalText: element.textContent,
          originalLang: element.getAttribute('lang'),
          originalDir: element.getAttribute('dir'),
          translated: false,
          appliedHtml: ''
        };
        records.set(element, record);
      } else if (record.translated) {
        const intact = element.hasAttribute('data-x-article-translated') &&
          element.innerHTML === record.appliedHtml;
        if (!intact) {
          element.removeAttribute('data-x-article-translated');
          element.removeAttribute('data-x-article-source-hash');
          if (record.originalLang === null) element.removeAttribute('lang');
          else element.setAttribute('lang', record.originalLang);
          if (record.originalDir === null) element.removeAttribute('dir');
          else element.setAttribute('dir', record.originalDir);
          record.originalNodes = Array.from(element.childNodes);
          record.originalHtml = element.innerHTML;
          record.originalText = element.textContent;
          record.originalLang = element.getAttribute('lang');
          record.originalDir = element.getAttribute('dir');
          record.translated = false;
          record.appliedHtml = '';
        }
      } else if (element.innerHTML !== record.originalHtml) {
        record.originalNodes = Array.from(element.childNodes);
        record.originalHtml = element.innerHTML;
        record.originalText = element.textContent;
        record.originalLang = element.getAttribute('lang');
        record.originalDir = element.getAttribute('dir');
      }
      next.push(record);
    }
    blocks = next;
  }

  function updateButton() {
    if (!button) return;
    button.disabled = inFlight;
    const label = failed ? '번역 실패 · 다시 시도'
      : inFlight ? '번역 중…'
        : translationRequested ? '원본 보기' : '번역 보기';
    const title = failed ? errorMessage : '';
    if (button.textContent !== label) button.textContent = label;
    if (button.title !== title) button.title = title;
  }

  function ensureButton(container, title) {
    if (!button) {
      button = document.createElement('button');
      button.id = BUTTON_ID;
      button.type = 'button';
      button.setAttribute('data-x-article-translate', '');
      button.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        onButtonClick();
      });
    }
    if (title) {
      if (button.previousElementSibling !== title || button.parentElement !== title.parentElement) {
        title.after(button);
      }
    } else if (button.parentElement !== container || container.firstElementChild !== button) {
      container.prepend(button);
    }
  }

  function removeButton() {
    button?.remove();
    button = undefined;
  }

  function resetArticle() {
    requestId++;
    inFlight = false;
    restoreBlocks();
    blocks = [];
    records = new WeakMap();
    translationRequested = false;
    failed = false;
    errorMessage = '';
    activeRoot = undefined;
    activePath = undefined;
    activeLanguage = undefined;
    removeButton();
  }

  async function checkAvailability(language) {
    const cached = availabilityCache.get(language);
    if (cached) return cached;
    if (pendingAvailability.has(language)) return pendingAvailability.get(language);
    const pending = sendMessage({
      type: 'x-reader:article-status',
      sourceLanguage: language,
      targetLanguage: TARGET_LANGUAGE
    }).then(response => {
      const value = response?.ok ? response.availability : 'unavailable';
      availabilityCache.set(language, value);
      pendingAvailability.delete(language);
      scheduleSync();
      return value;
    }, () => {
      availabilityCache.set(language, 'unavailable');
      pendingAvailability.delete(language);
      scheduleSync();
      return 'unavailable';
    });
    pendingAvailability.set(language, pending);
    return pending;
  }

  function pendingBlocks() {
    return blocks.filter(block => !block.translated && !cacheHas(activeLanguage, block.originalHtml));
  }

  async function translatePending() {
    if (inFlight || !translationRequested || !activeLanguage) return;
    const work = pendingBlocks();
    if (work.length === 0) {
      updateButton();
      return;
    }
    inFlight = true;
    updateButton();
    const currentRequest = requestId;
    try {
      for (let offset = 0; offset < work.length; offset += 8) {
        if (currentRequest !== requestId) return;
        if (!translationRequested) {
          inFlight = false;
          updateButton();
          return;
        }
        const chunk = work.slice(offset, offset + 8);
        const toRequest = chunk.filter(block => !cacheHas(activeLanguage, block.originalHtml));
        if (toRequest.length > 0) {
          const response = await sendMessage({
            type: 'x-reader:translate-article',
            sourceLanguage: activeLanguage,
            targetLanguage: TARGET_LANGUAGE,
            fragments: toRequest.map(block => block.originalHtml)
          });
          if (currentRequest !== requestId) return;
          if (!response?.ok) throw new Error(response?.error || 'translation-failed');
          toRequest.forEach((block, index) => {
            const translated = response.fragments?.[index];
            if (typeof translated === 'string') {
              cacheSet(activeLanguage, block.originalHtml, translated);
            }
          });
        }
        if (currentRequest !== requestId) return;
        for (const block of chunk) {
          if (!block.element.isConnected) continue;
          const cached = cacheGet(activeLanguage, block.originalHtml);
          if (typeof cached === 'string') applyTranslation(block, cached);
        }
        updateButton();
      }
      if (currentRequest !== requestId) return;
      inFlight = false;
      failed = false;
      errorMessage = '';
      updateButton();
      scheduleSync();
    } catch (error) {
      if (currentRequest !== requestId) return;
      inFlight = false;
      translationRequested = false;
      failed = true;
      restoreBlocks();
      const reason = error?.message || '';
      errorMessage = reason === 'needs-download'
        ? '번역 팩을 확장 설정 페이지에서 준비해 주세요.'
        : reason === 'unavailable' || reason === 'unsupported' || reason === 'unsupported-language'
          ? '이 언어는 Chrome 내장 번역을 사용할 수 없습니다.'
          : reason === 'disabled'
            ? '확장 설정에서 아티클 번역을 켜 주세요.'
            : '번역하지 못했습니다. 다시 시도해 주세요.';
      updateButton();
    }
  }

  function onButtonClick() {
    if (inFlight) return;
    if (translationRequested) {
      translationRequested = false;
      failed = false;
      errorMessage = '';
      restoreBlocks();
      updateButton();
      return;
    }
    translationRequested = true;
    failed = false;
    errorMessage = '';
    sync();
  }

  function sync() {
    if (!root.hasAttribute('data-x-reading') || !enabled) {
      resetArticle();
      return;
    }
    const container = findArticleRoot();
    if (!container) {
      resetArticle();
      return;
    }
    const path = location.pathname;
    if (path !== activePath) {
      resetArticle();
      activePath = path;
      activeRoot = container;
    } else if (container !== activeRoot) {
      // X remounts long Articles on scroll; preserve translation intent and cache.
      restoreBlocks();
      blocks = [];
      records = new WeakMap();
      activeRoot = container;
    }
    const title = findTitle(container);
    const elements = collectBlockElements(container);
    if (elements.length === 0) {
      blocks = [];
      removeButton();
      return;
    }
    reconcileBlocks(elements);
    const language = detectLanguage(container, blocks);
    if (!SOURCE_LANGUAGES.includes(language)) {
      if (translationRequested) restoreBlocks();
      translationRequested = false;
      failed = false;
      errorMessage = '';
      blocks = [];
      removeButton();
      return;
    }
    if (activeLanguage !== language) {
      restoreBlocks();
      activeLanguage = language;
      translationRequested = false;
      failed = false;
      errorMessage = '';
    }
    if (translationRequested) {
      for (const block of blocks) {
        if (block.translated) continue;
        const cached = cacheGet(activeLanguage, block.originalHtml);
        if (typeof cached === 'string') applyTranslation(block, cached);
      }
    }
    const availability = availabilityCache.get(activeLanguage);
    if (!availability) {
      checkAvailability(activeLanguage);
      if (!translationRequested && !failed) {
        removeButton();
        return;
      }
    } else if (availability !== 'available' && !translationRequested && !failed) {
      removeButton();
      return;
    }
    ensureButton(container, title);
    updateButton();
    if (translationRequested && (!availability || availability === 'available')) {
      const pending = pendingBlocks();
      if (pending.length > 0 && !inFlight && availability === 'available') translatePending();
      else if (pending.length === 0 && !inFlight) updateButton();
    }
  }

  let syncScheduled = false;
  function scheduleSync() {
    if (syncScheduled) return;
    syncScheduled = true;
    requestAnimationFrame(() => {
      syncScheduled = false;
      sync();
    });
  }

  try {
    chrome.storage.local.get(SETTINGS_KEY).then(saved => {
      enabled = saved[SETTINGS_KEY]?.enabled === true;
      sync();
    }, () => {});
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes[SETTINGS_KEY]) {
        enabled = changes[SETTINGS_KEY].newValue?.enabled === true;
        if (!enabled) resetArticle();
        scheduleSync();
      }
      if (changes.articleTranslationPacksUpdatedAt) {
        availabilityCache.clear();
        if (failed) {
          failed = false;
          errorMessage = '';
        }
        scheduleSync();
      }
    });
  } catch {}

  new MutationObserver(scheduleSync).observe(document.body, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ['lang']
  });
  new MutationObserver(scheduleSync).observe(root, {
    attributes: true, attributeFilter: ['data-x-reading']
  });
  sync();
})();
