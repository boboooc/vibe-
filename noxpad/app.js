/* NoxPad UI core — пады, воспроизведение, настройки, хоткеи, сетка, drag&drop.
 Грузит engine.js, затем app-extra.js, pad-editor.js, browse.js. */
(function () {
 'use strict';

 // Tauri (desktop) detection: модули используют его, чтобы отключить SW и звать нативный IPC.
 window.isTauri = window.isTauri || function () { return Boolean(window.__TAURI_INTERNALS__); };

 function boot() {
  const A = window.NoxPadAudio;
  if (!A) return;
  const $ = (id) => document.getElementById(id);
  const padsGrid = $('padsGrid');
  const padTemplate = $('padTemplate');
  const fileInput = $('fileInput');
  const stopAllBtn = $('stopAllBtn');
  const volumeRange = $('volumeRange');
  const volumeValue = $('volumeValue');
  const padCount = $('padCount');
  const statusText = $('statusText');
  const installBtn = $('installBtn');
  const installHint = $('installHint');
  const tabs = Array.from(document.querySelectorAll('.tab[data-tab]'));
  const panels = Array.from(document.querySelectorAll('.tab-panel'));
  const contentEl = document.querySelector('.content');
  const tabsEl = document.querySelector('.tabs');
  const searchInput = $('searchInput');
  const catChips = Array.from(document.querySelectorAll('.chip[data-cat]'));
  const resetBuiltinsBtn = $('resetBuiltinsBtn');
  const showHiddenToggle = $('showHiddenToggle');
  const toastWrap = $('toastWrap');
  const defaultVolumeRange = $('defaultVolumeRange');
  const defaultVolumeLabel = $('defaultVolumeLabel');
  const polyphonyToggle = $('polyphonyToggle');
  const fadeOutSelect = $('fadeOutSelect');
  const limiterToggle = $('limiterToggle');
  const outputDeviceSelect = $('outputDeviceSelect');
  const outputHint = $('outputHint');
  const testOutputBtn = $('testOutputBtn');
  const hotkeysToggle = $('hotkeysToggle');
  const stopAllKeySelect = $('stopAllKeySelect');
  const gridSizeGroup = $('gridSizeGroup');
  const accentGroup = $('accentGroup');
  const visualizerToggle = $('visualizerToggle');
  const DB_NAME = 'noxpad-db';
  const DB_VERSION = 3;
  const PAD_STORE = 'pads';
  const SET_STORE = 'settings';
  const SETTINGS_KEY = 'app';
  const TAGS = { memes: 'Мемы', effects: 'Эффекты', ui: 'UI', user: 'Мои' };
  const ACCENTS = {
   violet: { a: '#8b5cf6', a2: '#c084fc', deep: '#5b21b6', glow: '139, 92, 246' },
   cyber: { a: '#ff3d9a', a2: '#ff8ccf', deep: '#9d174d', glow: '255, 61, 154' },
   emerald: { a: '#10b981', a2: '#6ee7b7', deep: '#065f46', glow: '16, 185, 129' },
   blue: { a: '#3b82f6', a2: '#93c5fd', deep: '#1e40af', glow: '59, 130, 246' },
   amber: { a: '#f59e0b', a2: '#fcd34d', deep: '#b45309', glow: '245, 158, 11' },
  };
  const DEFAULT_SETTINGS = {
   volume: 0.8, defaultVolume: 0.8, polyphonic: true, fadeOut: 300, limiter: true,
   outputDeviceId: '', hotkeysEnabled: true, stopAllKey: 'Escape',
   gridSize: 'standard', accent: 'violet', visualizer: true, showHidden: false,
   monitorDup: false,
   voice: { deviceId: '', preset: 'clean', gain: 1, pitch: 0, echo: 15, reverb: 20, distortion: 0, monitor: false, toneVal: 12000 },
  };
  let settings = loadSettings();
  let pads = [];
  const playing = new Set();
  let vizRAF = 0;
  let filterCat = 'all';
  let filterText = '';
  let limiterApplied = null;
  /* helpers */
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  function setStatus(t) {
   statusText.textContent = t;
   statusText.classList.add('flash');
   setTimeout(() => statusText.classList.remove('flash'), 500);
  }
  function toast(msg) {
   const t = document.createElement('div');
   t.className = 'toast';
   t.textContent = msg;
   toastWrap.appendChild(t);
   requestAnimationFrame(() => t.classList.add('show'));
   setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2600);
  }
  function fmtDuration(sec) {
   if (!isFinite(sec) || sec <= 0) return 'Звук';
   const s = Math.round(sec);
   return s < 60 ? s + ' сек' : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  /* settings */
  function loadSettings() {
   let saved = {};
   try { saved = JSON.parse(localStorage.getItem('noxpad-settings-v2') || '{}') || {}; } catch (e) { /* noop */ }
   const m = Object.assign({}, DEFAULT_SETTINGS, saved);
   m.voice = Object.assign({}, DEFAULT_SETTINGS.voice, saved.voice || {});
   return m;
  }
  function saveSettings() {
   try { localStorage.setItem('noxpad-settings-v2', JSON.stringify(settings)); } catch (e) { /* noop */ }
   idbPut(SET_STORE, { key: SETTINGS_KEY, value: settings }).catch(() => {});
  }
  /* IndexedDB */
  let dbPromise = null;
  function openDB() {
   if (dbPromise) return dbPromise;
   dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
     const db = req.result;
     if (!db.objectStoreNames.contains(PAD_STORE)) db.createObjectStore(PAD_STORE, { keyPath: 'id' });
     if (!db.objectStoreNames.contains(SET_STORE)) db.createObjectStore(SET_STORE, { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
   });
   return dbPromise;
  }
  function tx(store, mode, fn) {
   return openDB().then((db) => new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => res(r && 'result' in r ? r.result : undefined);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
   }));
  }
  const idbAll = (s) => tx(s, 'readonly', (st) => st.getAll());
  const idbPut = (s, v) => tx(s, 'readwrite', (st) => st.put(v));
  const idbDelete = (s, k) => tx(s, 'readwrite', (st) => st.delete(k));
  const idbClear = (s) => tx(s, 'readwrite', (st) => st.clear());
  /* playback */
  function prepAudio() {
   A.ensure();
   A.setVolume(settings.volume);
   if (limiterApplied !== settings.limiter) {
    A.setLimiter(settings.limiter);
    limiterApplied = settings.limiter;
   }
  }
  function padDuration(p) {
   if (p.kind === 'builtin') return 0;
   const base = p.trim ? Math.max(0, p.trim.end - p.trim.start) : (p.duration || 0);
   return base / (p.rate || 1);
  }
  function playPad(pad, el) {
   prepAudio();
   if (A.isActive(pad.id)) { A.stopPad(pad.id); playing.delete(pad.id); setStatus('Готово'); return; }
   if (!settings.polyphonic) { A.stopAll(0); playing.clear(); }
   const ok = A.play(pad, el, {
    onStart: () => { playing.add(pad.id); startViz(); setStatus('Играет: ' + pad.name); },
    onEnd: () => {
     playing.delete(pad.id);
     if (playing.size === 0) { stopViz(); setStatus('Готово'); }
    },
    onError: () => setStatus('Формат не поддерживается'),
   });
   if (!ok) { setStatus('Нет данных звука'); return; }
   if (pad.kind === 'builtin') { playing.add(pad.id); startViz(); setStatus('Играет: ' + pad.name); }
  }
  function stopAll(fade) {
   A.stopAll(fade == null ? settings.fadeOut : fade);
   playing.clear();
   stopViz();
   setStatus('Стоп');
  }
  /* visualizer */
  function startViz() {
   if (!settings.visualizer || vizRAF) return;
   const analyser = A.getAnalyser();
   if (!analyser) return;
   const data = new Uint8Array(analyser.fftSize);
   const loop = () => {
    vizRAF = requestAnimationFrame(loop);
    analyser.getByteTimeDomainData(data);
    playing.forEach((id) => {
     const el = padsGrid.querySelector('[data-pad-id="' + id + '"]');
     const cv = el && el.querySelector('canvas.pad-viz');
     if (!cv) return;
     const c = cv.getContext('2d');
     const w = cv.width, h = cv.height;
     c.clearRect(0, 0, w, h);
     c.lineWidth = 2;
     c.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent-2') || '#c084fc';
     c.beginPath();
     for (let i = 0; i < data.length; i++) {
      const x = (i / data.length) * w;
      const y = h / 2 + ((data[i] - 128) / 128) * (h / 2);
      if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
     }
     c.stroke();
    });
   };
   vizRAF = requestAnimationFrame(loop);
  }
  function stopViz() {
   if (vizRAF) cancelAnimationFrame(vizRAF);
   vizRAF = 0;
   document.querySelectorAll('canvas.pad-viz').forEach((cv) => {
    cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
   });
  }
  /* render */
  const EDIT_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l10-10-4-4L4 16v4Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="m14.5 5.5 4 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
  function visiblePads() {
   const q = filterText.trim().toLowerCase();
   return pads.filter((p) => {
    if (p.hidden && !settings.showHidden) return false;
    if (filterCat !== 'all' && !(p.tags || []).includes(filterCat)) return false;
    if (q && !p.name.toLowerCase().includes(q)) return false;
    return true;
   });
  }
  function buildCard(pad) {
   const frag = padTemplate.content.cloneNode(true);
   const el = frag.querySelector('.pad');
   el.dataset.padId = pad.id;
   const playBtn = frag.querySelector('.pad-play');
   const actions = frag.querySelector('.pad-actions');
   const tagEl = frag.querySelector('.pad-tag');
   const hkEl = frag.querySelector('.pad-hotkey');
   const nameEl = frag.querySelector('.pad-name');
   const metaEl = frag.querySelector('.pad-meta');
   const delBtn = frag.querySelector('.pad-delete');
   const dupBtn = frag.querySelector('.pad-duplicate');
   const hideBtn = frag.querySelector('.pad-hide');
   /* header: tag + actions, never overlapping */
   const head = document.createElement('div');
   head.className = 'pad-head';
   if (pad.tags && TAGS[pad.tags[0]]) tagEl.textContent = TAGS[pad.tags[0]];
   else tagEl.textContent = 'Мои';
   head.appendChild(tagEl);
   const editBtn = document.createElement('button');
   editBtn.type = 'button';
   editBtn.className = 'pad-action pad-edit';
   editBtn.title = 'Редактировать: имя, категория, громкость, скорость, обрезка';
   editBtn.setAttribute('aria-label', 'Редактировать звук');
   editBtn.innerHTML = EDIT_ICON;
   actions.insertBefore(editBtn, actions.firstChild);
   if (pad.kind !== 'builtin' && hideBtn) hideBtn.remove();
   head.appendChild(actions);
   el.insertBefore(head, el.firstChild);
   nameEl.textContent = pad.name;
   metaEl.textContent = pad.kind === 'builtin' ? 'Встроенный · синтез' : fmtDuration(padDuration(pad));
   if (pad.hotkey) hkEl.textContent = pad.hotkey.toUpperCase(); else hkEl.remove();
   playBtn.addEventListener('click', () => playPad(pad, el));
   editBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (window.NP && window.NP.openEditor) window.NP.openEditor(pad);
    else toast('Редактор ещё загружается…');
   });
   delBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    A.stopPad(pad.id, 0); playing.delete(pad.id);
    pads = pads.filter((p) => p.id !== pad.id);
    try { await idbDelete(PAD_STORE, pad.id); } catch (err) { /* noop */ }
    render(); refreshHotkeys(); setStatus('Звук удалён');
   });
   dupBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    const copy = Object.assign({}, pad, { id: uid(), name: pad.name + ' (копия)', hotkey: '', createdAt: Date.now() });
    if (pad.buffer) copy.buffer = pad.buffer.slice(0);
    if (pad.peaks) copy.peaks = pad.peaks.slice();
    pads.push(copy);
    try { await idbPut(PAD_STORE, copy); } catch (err) { /* noop */ }
    render(); refreshHotkeys(); toast('Дублировано: ' + pad.name);
   });
   if (hideBtn) {
    hideBtn.addEventListener('click', async (e) => {
     e.stopPropagation();
     pad.hidden = true;
     try { await idbPut(PAD_STORE, pad); } catch (err) { /* noop */ }
     render(); refreshHotkeys(); toast('Скрыто. Верни кнопкой «Сбросить дефолтные».');
    });
   }
   return frag;
  }
  function render() {
   padsGrid.innerHTML = '';
   const list = visiblePads();
   padCount.textContent = list.length + ' / ' + pads.length;
   if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.innerHTML = '<strong>Ничего не найдено</strong>Измени фильтр или добавь свои mp3/wav/ogg.';
    padsGrid.appendChild(empty);
    return;
   }
   list.forEach((pad) => padsGrid.appendChild(buildCard(pad)));
  }
  function refreshHotkeys() {
   if (window.NP && window.NP.renderHotkeyList) window.NP.renderHotkeyList();
  }
  /* hotkeys */
  function normalizeKey(e) {
   if (e.key === ' ' || e.code === 'Space') return 'Space';
   if (e.key && e.key.length === 1) return e.key.toLowerCase();
   return e.key;
  }
  window.addEventListener('keydown', (e) => {
   const tag = (document.activeElement && document.activeElement.tagName) || '';
   if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
   if (!settings.hotkeysEnabled) return;
   const key = normalizeKey(e);
   if (key === settings.stopAllKey) { stopAll(); e.preventDefault(); return; }
   const pad = pads.find((p) => p.hotkey === key && !p.hidden);
   if (pad) {
    const el = padsGrid.querySelector('[data-pad-id="' + pad.id + '"]');
    playPad(pad, el || document.createElement('div'));
    e.preventDefault();
   }
  });
  /* files (loaded lazily from pads-data.js) */
  const pendingFiles = [];
  function queueFiles(files) {
   if (window.NP && window.NP.handleFiles) window.NP.handleFiles(files);
   else pendingFiles.push(files);
  }
  function flushPending() {
   while (pendingFiles.length && window.NP.handleFiles) window.NP.handleFiles(pendingFiles.shift());
  }
  /* controls */
  function paintRange(range, pct, v) {
   const c = getComputedStyle(document.documentElement).getPropertyValue(v).trim() || '#8b5cf6';
   range.style.background = 'linear-gradient(90deg,' + c + ' 0%,' + c + ' ' + pct + '%,rgba(255,255,255,0.12) ' + pct + '%)';
  }
  function markGroup(g, attr, val) {
   if (!g) return;
   Array.from(g.children).forEach((b) => b.classList.toggle('active', b.dataset[attr] === val));
  }
  function applyGrid() { document.documentElement.setAttribute('data-grid', settings.gridSize); }
  function applyAccent() {
   const ac = ACCENTS[settings.accent] || ACCENTS.violet;
   const r = document.documentElement.style;
   r.setProperty('--accent', ac.a); r.setProperty('--accent-2', ac.a2);
   r.setProperty('--accent-deep', ac.deep); r.setProperty('--accent-glow', ac.glow);
   paintRange(volumeRange, Math.round(settings.volume * 100), '--accent');
   paintRange(defaultVolumeRange, Math.round(settings.defaultVolume * 100), '--accent');
  }
  function syncControlUI() {
   const pct = Math.round(settings.volume * 100);
   volumeValue.textContent = pct + '%';
   volumeRange.value = String(pct);
   paintRange(volumeRange, pct, '--accent');
   const dv = Math.round(settings.defaultVolume * 100);
   defaultVolumeLabel.textContent = dv + '%';
   defaultVolumeRange.value = String(dv);
   paintRange(defaultVolumeRange, dv, '--accent');
   polyphonyToggle.checked = settings.polyphonic;
   fadeOutSelect.value = String(settings.fadeOut);
   limiterToggle.checked = settings.limiter;
   hotkeysToggle.checked = settings.hotkeysEnabled;
   stopAllKeySelect.value = settings.stopAllKey;
   visualizerToggle.checked = settings.visualizer;
   showHiddenToggle.checked = settings.showHidden;
   markGroup(gridSizeGroup, 'size', settings.gridSize);
   markGroup(accentGroup, 'accent', settings.accent);
  }
  /* output devices */
  async function listOutputs() {
   A.ensure();
   if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
    outputHint.textContent = 'Браузер не поддерживает выбор устройства вывода.';
    outputDeviceSelect.disabled = true;
    return;
   }
   const outs = await A.listOutputs();
   outputDeviceSelect.innerHTML = '';
   const def = document.createElement('option');
   def.value = ''; def.textContent = 'По умолчанию';
   outputDeviceSelect.appendChild(def);
   outs.forEach((d, i) => {
    const o = document.createElement('option');
    o.value = d.deviceId;
    o.textContent = d.label || ('Устройство вывода ' + (i + 1));
    outputDeviceSelect.appendChild(o);
   });
   outputDeviceSelect.value = settings.outputDeviceId || '';
   if (!A.supportsSink()) {
    outputHint.textContent = 'Выбор устройства доступен в Chrome/Edge. В этом браузере — недоступен.';
   } else if (!outs.length || !outs[0].label) {
    outputHint.textContent = 'Разрешите доступ к микрофону (вкладка «Голос»), чтобы увидеть названия устройств.';
   } else {
    outputHint.textContent = 'Выберите устройство (например, CABLE Input для Discord/игр).';
   }
  }
  async function applySink() {
   A.ensure();
   const ok = await A.setSink(settings.outputDeviceId);
   if (ok) outputHint.textContent = settings.outputDeviceId ? 'Звук направляется в выбранное устройство.' : 'Активно устройство по умолчанию.';
   else outputHint.textContent = 'Браузер не разрешил переключить устройство вывода.';
  }
  /* persist */
  async function persistBuiltins() {
   for (const p of pads.filter((x) => x.kind === 'builtin')) {
    try { await idbPut(PAD_STORE, p); } catch (e) { /* noop */ }
   }
  }
  async function resetBuiltins() {
   const map = new Map(pads.filter((p) => p.kind === 'builtin').map((p) => [p.preset, p]));
   for (const def of A.BUILTINS) {
    const ex = map.get(def.preset);
    if (ex) { ex.hidden = false; try { await idbPut(PAD_STORE, ex); } catch (e) { /* noop */ } }
    else { const np = A.makeBuiltinPad(def); pads.push(np); try { await idbPut(PAD_STORE, np); } catch (e) { /* noop */ } }
   }
   render(); refreshHotkeys(); toast('Дефолтные звуки восстановлены');
  }
  /* tabs */
  function registerTab(name, iconSvg, label) {
   if (!tabsEl || !contentEl) return null;
   if (tabs.some((t) => t.dataset.tab === name)) return document.getElementById('tab-' + name);
   const btn = document.createElement('button');
   btn.type = 'button';
   btn.className = 'tab';
   btn.dataset.tab = name;
   btn.innerHTML = (iconSvg || '') + '<span></span>';
   btn.querySelector('span').textContent = label;
   btn.addEventListener('click', () => switchTab(name));
   tabsEl.appendChild(btn);
   tabs.push(btn);
   const sec = document.createElement('section');
   sec.className = 'tab-panel';
   sec.id = 'tab-' + name;
   sec.hidden = true;
   const hint = contentEl.querySelector('.install-hint');
   if (hint) contentEl.insertBefore(sec, hint); else contentEl.appendChild(sec);
   panels.push(sec);
   return sec;
  }
  function switchTab(name) {
   tabs.forEach((t) => {
    const on = t.dataset.tab === name;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', on ? 'true' : 'false');
   });
   panels.forEach((p) => {
    const on = p.id === 'tab-' + name;
    p.hidden = !on;
    p.classList.toggle('active', on);
   });
   const N = window.NP;
   if (name === 'settings' && N) {
    listOutputs().catch(() => {});
    if (N.updateStorage) N.updateStorage();
    if (N.renderHotkeyList) N.renderHotkeyList();
   }
   if (name === 'voice' && N && N.listMics) N.listMics().catch(() => {});
   if (N && N.onTab) N.onTab(name);
  }
  async function registerSW() {
   if (window.isTauri && window.isTauri()) {
    // В Tauri файлы локальные, кэш SW только мешает обновлениям.
    try { (await navigator.serviceWorker.getRegistrations()).forEach((r) => r.unregister()); } catch (e) { /* noop */ }
    return;
   }
   if (!('serviceWorker' in navigator)) return;
   try { await navigator.serviceWorker.register('./sw.js'); } catch (e) { console.warn(e); }
  }
  async function init() {
   applyAccent(); applyGrid(); syncControlUI(); registerSW();
   if (window.NP && window.NP.syncVoiceUI) window.NP.syncVoiceUI();
   let stored = [];
   try { stored = await idbAll(PAD_STORE); } catch (e) { console.warn(e); }
   pads = stored.map((p) => {
    const pad = Object.assign({}, p);
    if (!pad.kind) pad.kind = pad.builtin ? 'builtin' : 'user';
    if (!pad.tags) pad.tags = pad.builtin ? [] : ['user'];
    if (pad.gain == null) pad.gain = 1;
    if (pad.hotkey == null) pad.hotkey = '';
    if (pad.hidden == null) pad.hidden = false;
    if (pad.rate == null) pad.rate = 1;
    if (pad.trim === undefined) pad.trim = pad.duration ? { start: 0, end: pad.duration } : null;
    return pad;
   });
   const have = new Set(pads.filter((p) => p.kind === 'builtin').map((p) => p.preset));
   let seeded = false;
   for (const def of A.BUILTINS) {
    if (!have.has(def.preset)) { pads.push(A.makeBuiltinPad(def)); seeded = true; }
   }
   if (seeded) await persistBuiltins();
   render(); refreshHotkeys(); setStatus('Готово');
   if (window.NP && window.NP.updateStorage) window.NP.updateStorage();
  }
  /* shared context */
  window.NP = {
   A: A,
   get settings() { return settings; },
   set settings(v) { settings = v; },
   get pads() { return pads; },
   set pads(v) { pads = v; },
   playing: playing,
   toast: toast,
   setStatus: setStatus,
   render: render,
   refreshHotkeys: refreshHotkeys,
   paintRange: paintRange,
   syncControlUI: syncControlUI,
   applyAccent: applyAccent,
   applyGrid: applyGrid,
   persistBuiltins: persistBuiltins,
   saveSettings: saveSettings,
   loadSettings: loadSettings,
   idbPut: idbPut,
   idbDelete: idbDelete,
   idbClear: idbClear,
   idbAll: idbAll,
   fmtDuration: fmtDuration,
   padDuration: padDuration,
   uid: uid,
   fmtBytes: null,
   computePeaks: null,
   decodeInfo: null,
   handleFiles: null,
   flushFiles: flushPending,
   registerTab: registerTab,
   switchTab: switchTab,
   listOutputs: listOutputs,
   applySink: applySink,
   prepAudio: prepAudio,
   stopAll: stopAll,
   playPad: playPad,
   stopViz: stopViz,
   DEFAULT_SETTINGS: DEFAULT_SETTINGS,
   TAGS: TAGS,
   ACCENTS: ACCENTS,
   PAD_STORE: PAD_STORE,
   SET_STORE: SET_STORE,
   updateStorage: null,
   renderHotkeyList: null,
   listMics: null,
   syncVoiceUI: null,
   install: null,
   openEditor: null,
   onTab: null,
  };
  tabs.forEach((t) => {
   const clone = t;
   clone.addEventListener('click', () => switchTab(clone.dataset.tab));
  });
  fileInput.addEventListener('change', (e) => { queueFiles(e.target.files); fileInput.value = ''; });
  stopAllBtn.addEventListener('click', () => stopAll());
  volumeRange.addEventListener('input', (e) => {
   settings.volume = Number(e.target.value) / 100;
   saveSettings(); syncControlUI(); A.setVolume(settings.volume);
  });
  defaultVolumeRange.addEventListener('input', (e) => {
   settings.defaultVolume = Number(e.target.value) / 100;
   settings.volume = settings.defaultVolume;
   saveSettings(); syncControlUI(); A.setVolume(settings.volume);
  });
  searchInput.addEventListener('input', (e) => { filterText = e.target.value; render(); });
  catChips.forEach((c) => c.addEventListener('click', () => {
   filterCat = c.dataset.cat;
   catChips.forEach((x) => x.classList.toggle('active', x === c));
   render();
  }));
  resetBuiltinsBtn.addEventListener('click', resetBuiltins);
  showHiddenToggle.addEventListener('change', (e) => { settings.showHidden = e.target.checked; saveSettings(); render(); });
  polyphonyToggle.addEventListener('change', (e) => { settings.polyphonic = e.target.checked; saveSettings(); });
  fadeOutSelect.addEventListener('change', (e) => { settings.fadeOut = Number(e.target.value); saveSettings(); });
  limiterToggle.addEventListener('change', (e) => {
   settings.limiter = e.target.checked; saveSettings();
   A.setLimiter(settings.limiter); limiterApplied = settings.limiter;
  });
  outputDeviceSelect.addEventListener('change', (e) => {
   settings.outputDeviceId = e.target.value; saveSettings(); applySink();
  });
  testOutputBtn.addEventListener('click', () => {
   prepAudio();
   const c = A.getContext();
   const t0 = c.currentTime + 0.02;
   const g = c.createGain();
   g.gain.setValueAtTime(0.0001, t0);
   g.gain.exponentialRampToValueAtTime(0.4, t0 + 0.01);
   g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
   g.connect(c.destination);
   const o = c.createOscillator();
   o.type = 'sine'; o.frequency.setValueAtTime(660, t0);
   o.frequency.setValueAtTime(880, t0 + 0.12);
   o.connect(g); o.start(t0); o.stop(t0 + 0.32);
   toast('Тестовый сигнал отправлен');
  });
  hotkeysToggle.addEventListener('change', (e) => { settings.hotkeysEnabled = e.target.checked; saveSettings(); });
  stopAllKeySelect.addEventListener('change', (e) => { settings.stopAllKey = e.target.value; saveSettings(); });
  gridSizeGroup.addEventListener('click', (e) => {
   const b = e.target.closest('button[data-size]'); if (!b) return;
   settings.gridSize = b.dataset.size; saveSettings(); applyGrid(); markGroup(gridSizeGroup, 'size', settings.gridSize);
  });
  accentGroup.addEventListener('click', (e) => {
   const b = e.target.closest('button[data-accent]'); if (!b) return;
   settings.accent = b.dataset.accent; saveSettings(); applyAccent(); markGroup(accentGroup, 'accent', settings.accent);
  });
  visualizerToggle.addEventListener('change', (e) => {
   settings.visualizer = e.target.checked; saveSettings();
   if (settings.visualizer && playing.size) startViz(); else stopViz();
  });
  if (installBtn) installBtn.addEventListener('click', () => { if (window.NP && window.NP.install) window.NP.install(); });
  ['pointerdown', 'touchstart'].forEach((evt) => {
   window.addEventListener(evt, () => { try { A.ensure(); } catch (e) { /* noop */ } }, { passive: true });
  });
  /* load feature modules */
  ['pads-data.js', 'app-extra.js', 'pad-editor.js', 'browse.js', 'tauri-native.js'].forEach((src) => {
   const s = document.createElement('script');
   s.src = src;
   s.onload = () => {
    if (window.NP && window.NP.syncVoiceUI) window.NP.syncVoiceUI();
    if (window.NP && window.NP.renderHotkeyList) window.NP.renderHotkeyList();
    if (window.NP && window.NP.updateStorage) window.NP.updateStorage();
    if (window.NP && window.NP.flushFiles) window.NP.flushFiles();
   };
   document.head.appendChild(s);
  });
  init();
 }
 if (window.NoxPadAudio) {
  boot();
 } else {
  const s = document.createElement('script');
  s.src = 'engine.js';
  s.onload = boot;
  s.onerror = () => {
   const st = document.getElementById('statusText');
   if (st) st.textContent = 'Ошибка загрузки движка';
  };
  document.head.appendChild(s);
 }
})();