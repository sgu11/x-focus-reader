(() => {
  const SOURCE_LANGUAGES = new Set(['en', 'ja', 'zh']);
  const TARGET_LANGUAGE = 'ko';
  const VOID_TAGS = new Set([
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'
  ]);
  const translators = new Map();
  let queue = Promise.resolve();
  let activeRequests = 0;
  let idleTimer;

  function cancelClose() {
    clearTimeout(idleTimer);
    idleTimer = undefined;
  }

  function scheduleClose() {
    cancelClose();
    if (activeRequests > 0) return;
    idleTimer = setTimeout(() => {
      if (activeRequests === 0) window.close();
    }, 15000);
  }

  async function getTranslator(sourceLanguage, targetLanguage) {
    const key = `${sourceLanguage}->${targetLanguage}`;
    if (translators.has(key)) return translators.get(key);
    const pending = (async () => {
      if (!('Translator' in self)) throw new Error('unsupported');
      const availability = await Translator.availability({sourceLanguage, targetLanguage});
      if (availability === 'unavailable') throw new Error('unavailable');
      if (availability !== 'available') throw new Error('needs-download');
      return Translator.create({sourceLanguage, targetLanguage});
    })();
    translators.set(key, pending);
    pending.catch(() => {
      if (translators.get(key) === pending) translators.delete(key);
    });
    return pending;
  }

  const CJK_SENTENCE_END = /[。！？\n]/;
  const ASCII_SENTENCE_END = /[.!?]/;
  const TRAILING_CLOSERS = /[。！？.!?"'”’)\]]/;

  function splitSentencesOutsideTags(text) {
    const parts = [];
    let start = 0;
    let tagDepth = 0;
    let i = 0;
    while (i < text.length) {
      const ch = text[i];
      if (ch === '<') {
        const end = text.indexOf('>', i + 1);
        if (end !== -1) {
          const raw = text.slice(i + 1, end).trim();
          const closeMatch = raw.match(/^\/\s*([a-zA-Z0-9-]+)/);
          const openMatch = !closeMatch && raw.match(/^([a-zA-Z0-9-]+)/);
          if (closeMatch) {
            if (tagDepth > 0) tagDepth--;
          } else if (openMatch) {
            const tagName = openMatch[1].toLowerCase();
            if (!raw.endsWith('/') && !VOID_TAGS.has(tagName)) tagDepth++;
          }
          i = end + 1;
          continue;
        }
      }
      if (tagDepth === 0) {
        const isCjkEnd = CJK_SENTENCE_END.test(ch);
        const isAsciiEnd = ASCII_SENTENCE_END.test(ch) &&
          (i + 1 >= text.length || /\s/.test(text[i + 1]));
        if (isCjkEnd || isAsciiEnd) {
          let end = i + 1;
          while (end < text.length && TRAILING_CLOSERS.test(text[end])) end++;
          while (end < text.length && /[ \t]/.test(text[end])) end++;
          parts.push(text.slice(start, end));
          start = end;
          i = end;
          continue;
        }
      }
      i++;
    }
    if (start < text.length) parts.push(text.slice(start));
    return parts.length > 1 ? parts : null;
  }

  async function translateText(translator, text) {
    try {
      return await translator.translate(text);
    } catch (error) {
      if (error?.name !== 'QuotaExceededError') throw error;
      const parts = splitSentencesOutsideTags(text);
      if (!parts) throw error;
      let result = '';
      for (const part of parts) result += await translator.translate(part);
      return result;
    }
  }

  async function handleMessage(message) {
    if (message.type === 'x-reader:article-status') {
      if (!('Translator' in self)) return {availability: 'unavailable'};
      try {
        return {
          availability: await Translator.availability({
            sourceLanguage: message.sourceLanguage,
            targetLanguage: message.targetLanguage || TARGET_LANGUAGE
          })
        };
      } catch {
        return {availability: 'unavailable'};
      }
    }
    if (!SOURCE_LANGUAGES.has(message.sourceLanguage) ||
        (message.targetLanguage || TARGET_LANGUAGE) !== TARGET_LANGUAGE ||
        !Array.isArray(message.fragments)) {
      throw new Error('unsupported-language');
    }
    const translator = await getTranslator(message.sourceLanguage, TARGET_LANGUAGE);
    const fragments = [];
    for (const fragment of message.fragments) {
      fragments.push(await translateText(translator, String(fragment)));
    }
    return {fragments};
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.target !== 'x-reader-offscreen') return;
    if (message.type !== 'x-reader:translate-article' && message.type !== 'x-reader:article-status') return;
    activeRequests++;
    cancelClose();
    queue = queue.then(() => handleMessage(message)).then(
      result => {
        activeRequests--;
        scheduleClose();
        sendResponse({ok: true, ...result});
      },
      error => {
        activeRequests--;
        scheduleClose();
        sendResponse({ok: false, error: error?.message || String(error)});
      }
    );
    return true;
  });
})();
