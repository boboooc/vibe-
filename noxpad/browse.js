/* NoxPad sound browser — real search: Tauri IPC / local /search / Wikimedia+MyInstants. */
(function () {
  'use strict';
  const NP = window.NP;
  if (!NP) return;

  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m20 20-3.5-3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

  const TAURI = (window.isTauri && window.isTauri() && window.__TAURI__) ? window.__TAURI__ : null;
  const invoke = TAURI && TAURI.core ? TAURI.core.invoke : null;

  const LOCAL = !invoke && (location.protocol === 'http:' || location.protocol === 'https:') &&
    (location.hostname === '127.0.0.1' || location.hostname === 'localhost');
  const WM = 'https://commons.wikimedia.org/w/api.php';
  const MI = 'https://www.myinstants.com';
  const PROXY = 'https://api.allorigins.win/raw?url=';
  const TRENDING = 'meme';

  const QUICK = [
    { q: 'meme', label: 'Топ мемов' },
    { q: 'anime', label: 'Аниме' },
    { q: 'game', label: 'Игры' },
    { q: 'boom', label: 'Громкие' },
    { q: 'fail', label: 'Фейлы' },
    { q: 'notification', label: 'Уведомления' },
  ];

  const panel = NP.registerTab('browse', ICON, 'Браузер звуков');
  if (!panel) return;

  let reqToken = 0;
  let ctrl = null;
  let results = [];
  let query = '';
  let source = 'all';
  let started = false;
  let audioEl = null;
  let objectUrl = null;
  let playingUrl = null;

  panel.innerHTML =
    '<section class="card panel-card">' +
      '<p class="eyebrow">Браузер звуков</p>' +
      '<h2 class="panel-title">Найди и добавь</h2>' +
      '<p class="panel-text">Поиск по Wikimedia Commons и Myinstants. Найденный звук сохраняется в NoxPad и работает офлайн.</p>' +
      '<div class="browse-top">' +
        '<div class="search-wrap"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m20 20-3.5-3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>' +
          '<input id="brSearch" type="search" placeholder="Например: vine boom, anime, fail…" aria-label="Поиск звуков"></div>' +
        '<div class="source-row"><select id="brSource" class="mini-select" aria-label="Источник">' +
          '<option value="all">Все источники</option>' +
          '<option value="myinstants">Myinstants (мемы)</option>' +
          '<option value="wikimedia">Wikimedia Commons</option>' +
        '</select></div>' +
        '<div class="chips" id="brTags"></div>' +
        '<div class="browse-status" id="brStatus"></div>' +
        '<div class="browse-grid" id="brGrid"></div>' +
      '</div>' +
    '</section>';

  const q = (s) => panel.querySelector(s);
  const grid = q('#brGrid');
  const statusEl = q('#brStatus');
  const input = q('#brSearch');
  const sourceSel = q('#brSource');
  const tagBar = q('#brTags');

  QUICK.forEach((tag) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.dataset.q = tag.q;
    b.textContent = tag.label;
    b.addEventListener('click', () => {
      Array.from(tagBar.children).forEach((x) => x.classList.toggle('active', x === b));
      input.value = tag.q;
      search(tag.q, source);
    });
    tagBar.appendChild(b);
  });

  let typing = null;
  input.addEventListener('input', () => {
    const value = input.value.trim();
    clearTimeout(typing);
    typing = setTimeout(() => {
      Array.from(tagBar.children).forEach((x) => x.classList.remove('active'));
      search(value || TRENDING, source);
    }, 400);
  });

  sourceSel.addEventListener('change', () => {
    source = sourceSel.value;
    search(query || TRENDING, source);
  });

  /* ------------------------- helpers ------------------------- */
  function status(text) { statusEl.textContent = text || ''; }

  function revokeUrl() {
    if (objectUrl) {
      try { URL.revokeObjectURL(objectUrl); } catch (e) { /* noop */ }
      objectUrl = null;
    }
  }

  function stopAudio() {
    if (audioEl) {
      try { audioEl.pause(); } catch (e) { /* noop */ }
      audioEl = null;
    }
    revokeUrl();
    playingUrl = null;
    grid.querySelectorAll('.res-card').forEach((c) => c.classList.remove('playing'));
    grid.querySelectorAll('.res-actions .btn').forEach((b) => {
      if (b.textContent === '■ Stop') b.textContent = '▶ Play';
    });
  }

  function skeletons() {
    grid.innerHTML = '';
    for (let i = 0; i < 8; i++) {
      const s = document.createElement('div');
      s.className = 'skeleton';
      grid.appendChild(s);
    }
  }

  function note(text, retry) {
    grid.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'offline-note';
    box.textContent = text;
    const row = document.createElement('div');
    row.style.marginTop = '10px';
    if (retry) {
      const again = document.createElement('button');
      again.type = 'button';
      again.className = 'btn btn-ghost btn-small';
      again.textContent = 'Повторить';
      again.addEventListener('click', () => search(query || TRENDING, source));
      row.appendChild(again);
    }
    const mine = document.createElement('button');
    mine.type = 'button';
    mine.className = 'btn btn-ghost btn-small';
    mine.textContent = 'К моим звукам';
    mine.style.marginLeft = retry ? '8px' : '0';
    mine.addEventListener('click', () => NP.switchTab('sounds'));
    row.appendChild(mine);
    box.appendChild(row);
    grid.appendChild(box);
  }

  function stripTags(s) { return String(s || '').replace(/<[^>]+>/g, ''); }
  function unescapeHtml(s) {
    return String(s || '')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');
  }
  function nameFromSlug(path) {
    const slug = path.split('/').pop().replace(/\.mp3$/i, '');
    return slug.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
      .replace(/^\w/, (c) => c.toUpperCase()) || 'Sound';
  }
  function dedupe(list) {
    const seen = {};
    return list.filter((it) => {
      if (!it || !it.url || seen[it.url]) return false;
      seen[it.url] = 1;
      return true;
    });
  }
  function base64ToBlob(b64, mime) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime || 'audio/mpeg' });
  }

  /* --------------------------- search --------------------------- */
  async function tauriSearch(text, src) {
    const data = await invoke('search_sounds', { query: text, source: src });
    return data && Array.isArray(data.results) ? data.results : [];
  }

  async function localSearch(text, src, signal) {
    const res = await fetch('/search?q=' + encodeURIComponent(text) + '&source=' + encodeURIComponent(src), { signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    return Array.isArray(data.results) ? data.results : [];
  }

  async function wikiSearch(text, signal) {
    const params = new URLSearchParams({
      action: 'query', format: 'json', origin: '*',
      generator: 'search', gsrsearch: text + ' filetype:audio',
      gsrnamespace: '6', gsrlimit: '40',
      prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata',
    });
    const res = await fetch(WM + '?' + params.toString(), { signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const pages = (data.query && data.query.pages) || {};
    const out = [];
    Object.keys(pages).forEach((key) => {
      const page = pages[key];
      const info = (page.imageinfo || [])[0] || {};
      let url = info.url || '';
      if (!url) return;
      url = url.split('?')[0];
      const ext = url.split('.').pop().toLowerCase();
      if (['mp3', 'ogg', 'oga', 'wav', 'flac', 'opus', 'm4a', 'aac', 'webm'].indexOf(ext) === -1) return;
      let duration = info.duration;
      if (!duration && info.extmetadata && info.extmetadata.Duration) {
        duration = parseFloat(info.extmetadata.Duration.value);
      }
      out.push({
        name: String(page.title || 'Sound').split(':').pop().replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ').slice(0, 80),
        url: url,
        source: 'wikimedia',
        mime: info.mime || 'audio/ogg',
        duration: duration || null,
      });
    });
    const playable = out.filter((it) => !it.duration || it.duration <= 60);
    playable.sort((a, b) => (a.duration || 999) - (b.duration || 999));
    return playable.slice(0, 25);
  }

  function parseMyInstants(html) {
    const out = [];
    const seen = {};
    const re = /play\(\s*['"](\/media\/sounds\/[^'"]+\.mp3)['"]\s*,\s*['"]([^'"]*)['"]/g;
    let m;
    while ((m = re.exec(html))) {
      const path = m[1];
      if (seen[path]) continue;
      seen[path] = 1;
      let name = unescapeHtml(stripTags(m[2])).trim();
      if (!name || /^loader-/i.test(name)) {
        const tail = html.slice(re.lastIndex, re.lastIndex + 600);
        const link = tail.match(/instant-link[^>]*>\s*([^<]+?)\s*</i);
        if (link) name = unescapeHtml(link[1]).trim();
      }
      if (!name || /^loader-/i.test(name)) name = nameFromSlug(path);
      out.push({
        name: name.slice(0, 80),
        url: MI + path,
        source: 'myinstants',
        mime: 'audio/mpeg',
        duration: null,
      });
    }
    return out;
  }

  async function miSearch(text, signal) {
    const target = MI + '/en/search/?name=' + encodeURIComponent(text);
    const res = await fetch(PROXY + encodeURIComponent(target), { signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return parseMyInstants(await res.text());
  }

  async function remoteSearch(text, src, signal) {
    const jobs = [];
    if (src !== 'myinstants') jobs.push(wikiSearch(text, signal).catch(() => []));
    if (src !== 'wikimedia') jobs.push(miSearch(text, signal).catch(() => []));
    const parts = await Promise.all(jobs);
    const merged = [];
    const max = parts.reduce((n, p) => Math.max(n, p.length), 0);
    for (let i = 0; i < max; i++) {
      parts.forEach((part) => { if (part[i]) merged.push(part[i]); });
    }
    return dedupe(merged).slice(0, 40);
  }

  async function search(text, src) {
    const token = ++reqToken;
    if (ctrl) ctrl.abort();
    ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const signal = ctrl ? ctrl.signal : undefined;

    query = text;
    source = src || 'all';
    stopAudio();

    if (!navigator.onLine) {
      status('');
      note('Нет интернета — новые звуки не скачать. Сохранённые работают офлайн.', false);
      return;
    }

    skeletons();
    status(invoke ? 'Ищу в NoxPad…' : LOCAL ? 'Ищу на сервере…' : 'Ищу на Wikimedia и Myinstants…');

    try {
      const list = invoke
        ? await tauriSearch(text, source)
        : LOCAL
          ? await localSearch(text, source, signal)
          : await remoteSearch(text, source, signal);
      if (token !== reqToken) return;
      results = list;
      render();
      status(list.length
        ? 'Найдено: ' + list.length + (LOCAL || invoke ? '' : ' · источник: ' + (source === 'all' ? 'все' : source))
        : 'Ничего не найдено — попробуй другой запрос');
    } catch (e) {
      if (token !== reqToken || (e && e.name === 'AbortError')) return;
      results = [];
      status('');
      note('Не удалось получить звуки: ' + (e && e.message ? e.message : 'сеть') + '. Проверь интернет и повтори.', true);
    }
  }

  /* --------------------------- render --------------------------- */
  function meta(entry) {
    const bits = [];
    bits.push(entry.source === 'wikimedia' ? 'Wikimedia' : 'Myinstants');
    if (entry.duration) bits.push(NP.fmtDuration(entry.duration));
    else if (entry.mime) bits.push(String(entry.mime).replace('audio/', '').replace('application/', ''));
    return bits.join(' · ');
  }

  function render() {
    grid.innerHTML = '';
    if (!results.length) { note('Ничего не найдено. Попробуй другой запрос.', true); return; }
    results.forEach((entry) => {
      const card = document.createElement('div');
      card.className = 'res-card';

      const top = document.createElement('div');
      top.className = 'res-top';
      const name = document.createElement('div');
      name.className = 'res-name';
      name.textContent = entry.name;
      const src = document.createElement('span');
      src.className = 'res-src';
      src.textContent = entry.source === 'wikimedia' ? 'WIKI' : 'MYINST';
      top.appendChild(name);
      top.appendChild(src);

      const info = document.createElement('div');
      info.className = 'res-meta';
      info.textContent = meta(entry);

      const actions = document.createElement('div');
      actions.className = 'res-actions';

      const play = document.createElement('button');
      play.type = 'button';
      play.className = 'btn btn-ghost btn-small';
      play.textContent = '▶ Play';
      play.addEventListener('click', () => toggle(entry, play, card));

      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'btn btn-primary btn-small';
      add.textContent = '+ В саундпад';
      add.addEventListener('click', () => save(entry, add));

      actions.appendChild(play);
      actions.appendChild(add);
      card.appendChild(top);
      card.appendChild(info);
      card.appendChild(actions);
      grid.appendChild(card);
    });
  }

  /* --------------------------- playback ------------------------- */
  function candidates(entry) {
    const list = [];
    const proxy = '/proxy?url=' + encodeURIComponent(entry.url);
    if (entry.source === 'myinstants') {
      if (LOCAL) list.push(proxy);
      list.push(entry.url);
      if (!LOCAL) list.push(PROXY + encodeURIComponent(entry.url));
    } else {
      list.push(entry.url);
      if (LOCAL) list.push(proxy);
    }
    return list;
  }

  function tryAudio(url, timeout) {
    return new Promise((resolve, reject) => {
      const a = new Audio();
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        try { a.pause(); } catch (e) { /* noop */ }
        reject(new Error('timeout'));
      }, timeout || 5000);
      a.addEventListener('playing', () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(a);
      });
      a.addEventListener('error', () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(new Error('error'));
      });
      a.preload = 'auto';
      a.volume = NP.settings.volume;
      a.src = url;
      a.play().catch(() => { /* handled by error/timeout */ });
    });
  }

  async function playViaTauri(entry, btn, card) {
    const old = btn.textContent;
    btn.textContent = '…';
    try {
      const blob = await download(entry);
      const url = URL.createObjectURL(blob);
      const a = new Audio(url);
      a.volume = NP.settings.volume;
      audioEl = a;
      objectUrl = url;
      playingUrl = entry.url;
      card.classList.add('playing');
      btn.textContent = '■ Stop';
      a.addEventListener('ended', () => stopAudio());
      await a.play();
    } catch (e) {
      revokeUrl();
      btn.textContent = old;
      NP.toast('Не удалось воспроизвести — попробуй другой звук');
    }
  }

  async function toggle(entry, btn, card) {
    if (playingUrl === entry.url) { stopAudio(); return; }
    stopAudio();
    if (invoke) { await playViaTauri(entry, btn, card); return; }

    const old = btn.textContent;
    btn.textContent = '…';
    for (const url of candidates(entry)) {
      try {
        const a = await tryAudio(url, 5000);
        audioEl = a;
        playingUrl = entry.url;
        card.classList.add('playing');
        btn.textContent = '■ Stop';
        a.addEventListener('ended', () => stopAudio());
        return;
      } catch (e) { /* try next */ }
    }
    btn.textContent = old;
    NP.toast('Файл недоступен — попробуй другой звук');
  }

  /* --------------------------- download ------------------------- */
  async function download(entry) {
    if (invoke) {
      const b64 = await invoke('fetch_audio_proxy', { url: entry.url });
      if (!b64) throw new Error('empty');
      return base64ToBlob(b64, entry.mime);
    }

    const tries = candidates(entry).slice();
    if (!LOCAL) tries.push(PROXY + encodeURIComponent(entry.url));
    for (const url of tries) {
      try {
        const res = await fetch(url, { mode: 'cors' });
        if (!res.ok) continue;
        const blob = await res.blob();
        if (blob && blob.size > 200) return blob;
      } catch (e) { /* try next */ }
    }
    throw new Error('download failed');
  }

  async function save(entry, btn) {
    const old = btn.textContent;
    btn.textContent = 'Скачиваю…';
    btn.disabled = true;
    try {
      const blob = await download(entry);
      await NP.addSoundFromUrl(entry.name, blob);
      NP.toast('«' + entry.name + '» добавлен в «Мои»');
      btn.textContent = '✓ Добавлено';
      setTimeout(() => { btn.textContent = old; btn.disabled = false; }, 1600);
    } catch (e) {
      btn.textContent = old;
      btn.disabled = false;
      NP.toast(invoke
        ? 'Не удалось скачать файл — попробуй другой'
        : 'Не удалось скачать. Включи интернет или запусти через Launch NoxPad.bat');
    }
  }

  /* ---------------------------- init ---------------------------- */
  window.addEventListener('online', () => {
    if (started) search(query || TRENDING, source);
  });
  window.addEventListener('offline', () => {
    stopAudio();
    note('Нет интернета — новые звуки недоступны. Сохранённые работают офлайн.', false);
  });

  NP.onTab = (name) => {
    if (name !== 'browse') { stopAudio(); return; }
    if (!started) {
      started = true;
      search(TRENDING, 'all');
    }
  };
})();