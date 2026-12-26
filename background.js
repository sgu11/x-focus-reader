const OFFSCREEN_URL = 'offscreen.html';
const DOWNLOAD_HOSTS = new Set(['pbs.twimg.com', 'video.twimg.com']);

function sanitizeFilename(value) {
  const name = String(value || '')
    .normalize('NFKC')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim()
    .replace(/^\.+/, '')
    .replace(/\.+$/, '')
    .trim()
    .slice(0, 120);
  return name || 'x-media';
}

async function downloadMedia(message) {
  let url;
  try {
    url = new URL(message.url);
  } catch {
    throw new Error('invalid-url');
  }
  if (url.protocol !== 'https:' || !DOWNLOAD_HOSTS.has(url.hostname) ||
      url.username || url.password || url.port) {
    throw new Error('disallowed-url');
  }
  const downloadId = await chrome.downloads.download({
    url: url.href,
    filename: sanitizeFilename(message.filename),
    saveAs: false,
    conflictAction: 'uniquify'
  });
  return {downloadId};
}

async function hasOffscreenDocument() {
  if (chrome.runtime.getContexts) {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
      documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)]
    });
    return contexts.length > 0;
  }
  return chrome.offscreen.hasDocument ? chrome.offscreen.hasDocument() : false;
}

let creatingOffscreen;
async function ensureOffscreenDocument() {
  if (await hasOffscreenDocument()) return;
  if (!creatingOffscreen) {
    creatingOffscreen = chrome.offscreen.createDocument({
      url: OFFSCREEN_URL,
      reasons: [chrome.offscreen.Reason.WORKERS],
      justification: 'Host the Chrome built-in Translator API for X article translation'
    }).finally(() => {
      creatingOffscreen = undefined;
    });
  }
  await creatingOffscreen;
}

async function forwardToOffscreen(message) {
  await ensureOffscreenDocument();
  const payload = {...message, target: 'x-reader-offscreen'};
  let response;
  try {
    response = await chrome.runtime.sendMessage(payload);
  } catch (error) {
    if (!/Receiving end does not exist/i.test(error?.message || '')) throw error;
    await ensureOffscreenDocument();
    await new Promise(resolve => setTimeout(resolve, 100));
    await ensureOffscreenDocument();
    response = await chrome.runtime.sendMessage(payload);
  }
  if (!response) throw new Error('translation-unavailable');
  if (!response.ok) throw new Error(response.error || 'translation-failed');
  return response;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.target === 'x-reader-offscreen') return;
  if (message.type === 'x-reader:download-media') {
    downloadMedia(message).then(
      result => sendResponse({ok: true, ...result}),
      error => sendResponse({ok: false, error: error?.message || String(error)})
    );
    return true;
  }
  if (message.type !== 'x-reader:translate-article' && message.type !== 'x-reader:article-status') return;

  (async () => {
    if (message.type === 'x-reader:translate-article') {
      const saved = await chrome.storage.local.get('articleTranslation');
      if (!saved.articleTranslation?.enabled) throw new Error('disabled');
    }
    const response = await forwardToOffscreen(message);
    return response;
  })().then(
    result => sendResponse({ok: true, ...result}),
    error => sendResponse({ok: false, error: error?.message || String(error)})
  );
  return true;
});
