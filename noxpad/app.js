(() => {
  const padsGrid = document.getElementById('padsGrid');
  const padTemplate = document.getElementById('padTemplate');
  const fileInput = document.getElementById('fileInput');
  const stopAllBtn = document.getElementById('stopAllBtn');
  const volumeRange = document.getElementById('volumeRange');
  const volumeValue = document.getElementById('volumeValue');
  const padCount = document.getElementById('padCount');
  const statusText = document.getElementById('statusText');
  const installBtn = document.getElementById('installBtn');
  const installBtnSettings = document.getElementById('installBtnSettings');
  const installHint = document.getElementById('installHint');
  const tabs = Array.from(document.querySelectorAll('.tab[data-tab]'));
  const panels = Array.from(document.querySelectorAll('.tab-panel'));
  const defaultVolumeRange = document.getElementById('defaultVolumeRange');
  const defaultVolumeLabel = document.getElementById('defaultVolumeLabel');
  const stopOthersToggle = document.getElementById('stopOthersToggle');

  const DB_NAME = 'noxpad-db';
  const DB_VERSION = 1;
  const STORE = 'pads';
  const SETTINGS_KEY = 'noxpad-settings';

  let settings = loadSettings();
  let volume = settings.defaultVolume;
  let pads = [];
  const active = new Map();
  let audioCtx = null;
  let masterGain;
  let deferredInstallPrompt = null;

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return {
        defaultVolume: typeof parsed.defaultVolume === 'number' ? Math.min(1, Math.max(0, parsed.defaultVolume)) : 0.8,
        stopOthers: parsed.stopOthers !== false,
      };
    } catch {
      return { defaultVolume: 0.8, stopOthers: true };
    }
  }
  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {}
  }

  function setStatus(text) { statusText.textContent = text; }

  function ensureAudio() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctx();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = volume;
      masterGain.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }

  function fmtDuration(sec) {
    if (!isFinite(sec) || sec <= 0) return 'Звук';
    const s = Math.round(sec);
    if (s < 60) return `${s} сек`;
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function updateVolumeUI() {
    const pct = Math.round(volume * 100);
    volumeValue.textContent = `${pct}%`;
    volumeRange.value = String(pct);
    volumeRange.style.background = `linear-gradient(90deg, var(--accent) 0%, var(--accent) ${pct}%, rgba(255,255,255,0.12) ${pct}%)`;
    if (masterGain) masterGain.gain.value = volume;
    active.forEach(entry => { if (entry.audio) entry.audio.volume = volume; });
  }

  function updateDefaultVolumeUI() {
    const pct = Math.round(settings.defaultVolume * 100);
    defaultVolumeLabel.textContent = `${pct}%`;
    defaultVolumeRange.value = String(pct);
    defaultVolumeRange.style.background = `linear-gradient(90deg, var(--accent) 0%, var(--accent) ${pct}%, rgba(255,255,255,0.12) ${pct}%)`;
  }

  // Tabs
  function switchTab(tabName) {
    tabs.forEach(t => {
      const active = t.dataset.tab === tabName;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    panels.forEach(p => {
      const active = p.id === `tab-${tabName}`;
      p.hidden = !active;
      p.classList.toggle('active', active);
    });
  }

  // IndexedDB
  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function dbGetAll() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }
  async function dbPut(pad) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(pad);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
  async function dbDelete(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // Demo sounds
  function makeToneBuffer(ctx, freq, duration, type = 'sine', bend = 0) {
    const sr = ctx.sampleRate;
    const len = Math.max(1, Math.floor(sr * duration));
    const buffer = ctx.createBuffer(1, len, sr);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const env = Math.min(1, i / (sr * 0.01)) * Math.min(1, (len - i) / (sr * 0.08));
      const f = freq + bend * t;
      let v = 0;
      if (type === 'sine') v = Math.sin(2 * Math.PI * f * t);
      else if (type === 'square') v = Math.sin(2 * Math.PI * f * t) > 0 ? 0.6 : -0.6;
      else if (type === 'saw') v = 2 * ((f * t) % 1) - 1;
      else if (type === 'noise') v = Math.random() * 2 - 1;
      data[i] = v * env * 0.55;
    }
    return buffer;
  }
  function audioBufferToWav(buffer) {
    const sr = buffer.sampleRate;
    const samples = buffer.getChannelData(0);
    const dataSize = samples.length * 2;
    const ab = new ArrayBuffer(44 + dataSize);
    const view = new DataView(ab);
    const writeStr = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
    writeStr(0, 'RIFF'); view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE'); writeStr(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, sr, true); view.setUint32(28, sr * 2, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    writeStr(36, 'data'); view.setUint32(40, dataSize, true);
    let off = 44;
    for (let i = 0; i < samples.length; i++, off += 2) {
      let s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
    }
    return ab;
  }
  async function createDemoPads() {
    const ctx = ensureAudio();
    const defs = [
      { name: 'Deep Hit', freq: 90, duration: 0.45, type: 'sine', bend: -30 },
      { name: 'Click', freq: 1200, duration: 0.08, type: 'square', bend: -600 },
      { name: 'Rise', freq: 220, duration: 0.6, type: 'saw', bend: 500 },
      { name: 'Noise', freq: 0, duration: 0.35, type: 'noise', bend: 0 },
    ];
    const result = [];
    for (const d of defs) {
      const wav = audioBufferToWav(makeToneBuffer(ctx, d.freq, d.duration, d.type, d.bend));
      result.push({ id: uid(), name: d.name, type: 'audio/wav', buffer: wav, createdAt: Date.now(), builtin: true, duration: d.duration });
    }
    return result;
  }

  // Playback
  function stopPad(id) {
    const entry = active.get(id);
    if (!entry) return;
    try { if (entry.source) { entry.source.onended = null; entry.source.stop(); } } catch {}
    try { if (entry.audio) { entry.audio.pause(); entry.audio.currentTime = 0; } } catch {}
    entry.el.classList.remove('playing');
    active.delete(id);
  }
  function stopAll() { [...active.keys()].forEach(stopPad); setStatus('Остановлено'); }

  async function playPad(pad, el) {
    ensureAudio();
    if (active.has(pad.id)) { stopPad(pad.id); setStatus('Готово'); return; }
    if (settings.stopOthers) stopAll();
    try {
      const ctx = ensureAudio();
      const audioBuffer = await ctx.decodeAudioData(pad.buffer.slice(0));
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(masterGain);
      el.classList.add('playing');
      active.set(pad.id, { source, audio: null, el });
      source.onended = () => {
        if (active.get(pad.id)?.source === source) {
          el.classList.remove('playing');
          active.delete(pad.id);
          if (active.size === 0) setStatus('Готово');
        }
      };
      source.start(0);
      setStatus(`Играет: ${pad.name}`);
    } catch (err) {
      try {
        const blob = new Blob([pad.buffer], { type: pad.type || 'audio/mpeg' });
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.volume = volume;
        el.classList.add('playing');
        active.set(pad.id, { source: null, audio, el });
        audio.onended = () => {
          URL.revokeObjectURL(url);
          if (active.get(pad.id)?.audio === audio) {
            el.classList.remove('playing'); active.delete(pad.id);
            if (active.size === 0) setStatus('Готово');
          }
        };
        await audio.play();
        setStatus(`Играет: ${pad.name}`);
      } catch (e) {
        el.classList.remove('playing'); active.delete(pad.id);
        setStatus('Не удалось воспроизвести'); console.error(e);
      }
    }
  }

  function render() {
    padsGrid.innerHTML = '';
    padCount.textContent = String(pads.length);
    if (pads.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.innerHTML = '<strong>Пока нет звуков</strong>Нажми «Добавить звуки», чтобы загрузить свои mp3/wav/ogg.';
      padsGrid.appendChild(empty);
      return;
    }
    for (const pad of pads) {
      const frag = padTemplate.content.cloneNode(true);
      const el = frag.querySelector('.pad');
      const playBtn = frag.querySelector('.pad-play');
      const nameEl = frag.querySelector('.pad-name');
      const metaEl = frag.querySelector('.pad-meta');
      const delBtn = frag.querySelector('.pad-delete');

      nameEl.textContent = pad.name;
      metaEl.textContent = pad.builtin ? 'Демо' : fmtDuration(pad.duration);

      playBtn.addEventListener('click', () => playPad(pad, el));
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        stopPad(pad.id);
        pads = pads.filter(p => p.id !== pad.id);
        try { await dbDelete(pad.id); } catch {}
        render();
        setStatus('Звук удалён');
      });
      padsGrid.appendChild(frag);
    }
  }

  async function getAudioDuration(buffer) {
    try {
      const ctx = ensureAudio();
      const decoded = await ctx.decodeAudioData(buffer.slice(0));
      return decoded.duration;
    } catch { return 0; }
  }

  async function handleFiles(fileList) {
    const files = [...fileList].filter(f => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(f.name));
    if (files.length === 0) { setStatus('Выберите аудиофайлы'); return; }
    setStatus('Загрузка...');
    for (const file of files) {
      const buffer = await file.arrayBuffer();
      const name = file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Звук';
      const duration = await getAudioDuration(buffer);
      const pad = { id: uid(), name, type: file.type || 'audio/mpeg', buffer, createdAt: Date.now(), builtin: false, duration };
      pads.push(pad);
      try { await dbPut(pad); } catch (e) { console.error('DB save failed', e); }
    }
    render();
    setStatus(`Добавлено: ${files.length}`);
    fileInput.value = '';
  }

  // PWA install
  function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }
  function updateInstallUI() {
    const standalone = isStandalone();
    installHint.style.display = standalone ? 'none' : 'flex';
    const hide = standalone || !deferredInstallPrompt;
    installBtn.hidden = hide;
    installBtnSettings.textContent = standalone ? 'Установлено' : 'Установить';
    installBtnSettings.disabled = standalone;
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    updateInstallUI();
  });
  async function triggerInstall() {
    if (isStandalone()) { setStatus('Уже установлено'); return; }
    if (!deferredInstallPrompt) {
      setStatus('Используй «На экран Домой» в браузере');
      return;
    }
    deferredInstallPrompt.prompt();
    try { await deferredInstallPrompt.userChoice; } catch {}
    deferredInstallPrompt = null;
    updateInstallUI();
  }
  installBtn.addEventListener('click', triggerInstall);
  installBtnSettings.addEventListener('click', triggerInstall);
  window.addEventListener('appinstalled', () => { setStatus('NoxPad установлен'); deferredInstallPrompt = null; updateInstallUI(); });

  async function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    try { await navigator.serviceWorker.register('./sw.js'); } catch (e) { console.warn('SW register failed', e); }
  }

  async function init() {
    updateVolumeUI();
    updateDefaultVolumeUI();
    stopOthersToggle.checked = settings.stopOthers;
    updateInstallUI();
    registerSW();
    try {
      const stored = await dbGetAll();
      stored.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      pads = stored;
    } catch (e) { console.warn('DB load failed', e); pads = []; }
    if (pads.length === 0) {
      try {
        const demos = await createDemoPads();
        pads = demos;
        for (const p of demos) { try { await dbPut(p); } catch {} }
      } catch (e) { console.warn('Demo creation failed', e); }
    }
    render();
    setStatus('Готово');
  }

  tabs.forEach(t => t.addEventListener('click', () => switchTab(t.dataset.tab)));
  fileInput.addEventListener('change', (e) => handleFiles(e.target.files));
  stopAllBtn.addEventListener('click', stopAll);
  volumeRange.addEventListener('input', (e) => { volume = Number(e.target.value) / 100; updateVolumeUI(); });
  defaultVolumeRange.addEventListener('input', (e) => {
    settings.defaultVolume = Number(e.target.value) / 100;
    saveSettings();
    updateDefaultVolumeUI();
  });
  stopOthersToggle.addEventListener('change', (e) => {
    settings.stopOthers = e.target.checked;
    saveSettings();
  });

  ['pointerdown', 'touchstart', 'keydown'].forEach(evt => {
    window.addEventListener(evt, () => { try { ensureAudio(); } catch {} }, { passive: true });
  });

  init();
})();