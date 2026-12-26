(() => {
  const TARGET_LANGUAGE = 'ko';
  const LANGUAGES = [
    {code: 'en', label: '영어 (English)'},
    {code: 'ja', label: '일본어 (日本語)'},
    {code: 'zh', label: '중국어 (中文)'}
  ];
  const STATUS_TEXT = {
    available: '사용 가능',
    downloadable: '다운로드 필요',
    downloading: '다운로드 중',
    unavailable: '지원 안 됨'
  };
  const PACK_TIMEOUT_MS = 180000;

  const toggle = document.getElementById('enabled');
  const support = document.getElementById('support');
  const languagesEl = document.getElementById('languages');
  const messageEl = document.getElementById('message');
  const hasTranslator = 'Translator' in window;
  const rows = new Map();
  let enabled = false;
  let pollTimer;

  function scheduleDownloadPoll() {
    clearTimeout(pollTimer);
    pollTimer = undefined;
    const downloading = [...rows.values()].filter(row => row.availability === 'downloading');
    if (!downloading.length) return;
    pollTimer = setTimeout(async () => {
      let becameAvailable = false;
      for (const entry of downloading) {
        const before = entry.availability;
        await refreshAvailability(entry);
        if (before === 'downloading' && entry.availability === 'available') {
          becameAvailable = true;
        }
      }
      if (becameAvailable) {
        try {
          await chrome.storage.local.set({articleTranslationPacksUpdatedAt: Date.now()});
        } catch {}
      }
      scheduleDownloadPoll();
    }, 2000);
  }
  window.addEventListener('pagehide', () => clearTimeout(pollTimer));

  function setMessage(text, error = false) {
    messageEl.textContent = text;
    messageEl.classList.toggle('error', error);
  }

  function availabilityText(value) {
    return STATUS_TEXT[value] || '확인 불가';
  }

  function updateToggleState() {
    const anyUsable = hasTranslator && [...rows.values()].some(row => row.availability !== 'unavailable');
    toggle.disabled = !anyUsable;
    if (!hasTranslator) {
      support.textContent = '지원되지 않음: Chrome 138+ 데스크톱 Chrome에서만 사용할 수 있습니다.';
      support.classList.add('error');
    } else if (!anyUsable) {
      support.textContent = '지원되지 않음: 이 브라우저에서는 한국어 번역 언어팩을 사용할 수 없습니다.';
      support.classList.add('error');
    } else {
      support.textContent = '지원됨: Chrome 내장 번역 엔진을 사용할 수 있습니다.';
      support.classList.remove('error');
    }
  }

  function renderLanguages() {
    languagesEl.textContent = '';
    for (const language of LANGUAGES) {
      const row = document.createElement('div');
      row.className = 'language-row';
      const info = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'language-name';
      name.textContent = language.label;
      const status = document.createElement('span');
      status.className = 'language-status';
      status.textContent = '상태 확인 중…';
      info.append(name, status);
      const actions = document.createElement('div');
      actions.className = 'language-actions';
      const progress = document.createElement('progress');
      progress.max = 1;
      progress.value = 0;
      progress.hidden = true;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = '번역 팩 준비';
      button.disabled = !hasTranslator;
      actions.append(progress, button);
      row.append(info, actions);
      languagesEl.append(row);
      const entry = {language, row, status, button, progress, availability: 'unavailable'};
      rows.set(language.code, entry);
      button.addEventListener('click', () => preparePack(entry));
    }
  }

  async function refreshAvailability(entry) {
    if (!hasTranslator) {
      entry.availability = 'unavailable';
      entry.status.textContent = availabilityText('unavailable');
      entry.button.disabled = true;
      updateToggleState();
      return;
    }
    try {
      entry.availability = await Translator.availability({
        sourceLanguage: entry.language.code,
        targetLanguage: TARGET_LANGUAGE
      });
    } catch {
      entry.availability = 'unavailable';
    }
    entry.status.textContent = availabilityText(entry.availability);
    entry.button.disabled = entry.availability === 'available' ||
      entry.availability === 'unavailable' ||
      entry.availability === 'downloading';
    entry.button.textContent = entry.availability === 'available' ? '준비됨' : '번역 팩 준비';
    updateToggleState();
  }

  function createWithWatchdog(entry, progress) {
    return new Promise((resolve, reject) => {
      const controller = new AbortController();
      let settled = false;
      let timer;
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(value);
      };
      const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          controller.abort();
          finish(reject, new Error('pack-timeout'));
        }, PACK_TIMEOUT_MS);
      };
      arm();
      Translator.create({
        sourceLanguage: entry.language.code,
        targetLanguage: TARGET_LANGUAGE,
        signal: controller.signal,
        monitor(monitor) {
          monitor.addEventListener('downloadprogress', event => {
            arm();
            progress.hidden = false;
            progress.value = Math.max(0, Math.min(1, event.loaded || 0));
          });
        }
      }).then(
        translator => finish(resolve, translator),
        error => finish(reject, error)
      );
    });
  }

  async function preparePack(entry) {
    if (!hasTranslator || entry.button.disabled) return;
    entry.button.disabled = true;
    entry.button.textContent = '준비 중…';
    entry.status.textContent = '번역 팩 다운로드 중…';
    entry.progress.hidden = false;
    entry.progress.value = 0;
    setMessage('');
    try {
      const translator = await createWithWatchdog(entry, entry.progress);
      translator?.destroy?.();
      entry.progress.value = 1;
      entry.progress.hidden = true;
      await refreshAvailability(entry);
      await chrome.storage.local.set({articleTranslationPacksUpdatedAt: Date.now()});
      setMessage(`${entry.language.label} → 한국어 번역 팩을 준비했습니다.`);
    } catch (error) {
      entry.progress.hidden = true;
      await refreshAvailability(entry);
      scheduleDownloadPoll();
      const reason = error?.message === 'pack-timeout'
        ? '다운로드가 응답하지 않습니다. 다시 시도해 주세요.'
        : error?.name === 'NotAllowedError'
          ? '다운로드를 시작하려면 버튼을 다시 눌러 주세요.'
          : error?.name === 'NotSupportedError'
            ? '이 언어쌍은 지원되지 않습니다.'
            : '번역 팩을 준비하지 못했습니다. 다시 시도해 주세요.';
      setMessage(reason, true);
    }
  }

  async function init() {
    renderLanguages();
    try {
      const saved = await chrome.storage.local.get('articleTranslation');
      enabled = saved.articleTranslation?.enabled === true;
    } catch {
      enabled = false;
    }
    toggle.checked = enabled;
    toggle.addEventListener('change', async () => {
      enabled = toggle.checked;
      try {
        await chrome.storage.local.set({articleTranslation: {enabled}});
        setMessage(enabled ? '아티클 번역 버튼을 표시합니다.' : '아티클 번역 버튼을 숨깁니다.');
      } catch {
        setMessage('설정을 저장하지 못했습니다.', true);
      }
    });
    await Promise.all([...rows.values()].map(refreshAvailability));
    scheduleDownloadPoll();
  }

  init();
})();
