/* NoxPad data module — file import, waveform peaks, drag & drop. */
(function () {
  'use strict';
  const NP = window.NP;
  if (!NP) return;
  const A = NP.A;

  function fmtBytes(b) {
    if (!b || b < 1024) return (b || 0) + ' Б';
    const u = ['КБ', 'МБ', 'ГБ'];
    let v = b / 1024, i = 0;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return v.toFixed(1) + ' ' + u[i];
  }

  function computePeaks(buf, count) {
    const n = count || 200;
    const ch = buf.getChannelData(0);
    const step = Math.max(1, Math.floor(ch.length / n));
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      let max = 0;
      const start = i * step, end = Math.min(ch.length, start + step);
      for (let j = start; j < end; j++) { const v = Math.abs(ch[j]); if (v > max) max = v; }
      out[i] = Math.round(max * 100);
    }
    return out;
  }

  async function decodeInfo(ab) {
    try {
      const c = A.ensure();
      const buf = await c.decodeAudioData(ab.slice(0));
      return { duration: buf.duration, peaks: computePeaks(buf, 200) };
    } catch (e) { return { duration: 0, peaks: null }; }
  }

  function makePad(name, mime, buffer, info) {
    return {
      id: NP.uid(), name: (name || 'Звук').slice(0, 40), kind: 'user',
      mime: mime || 'audio/mpeg', buffer,
      duration: info.duration || 0, peaks: info.peaks || null, rate: 1,
      trim: info.duration ? { start: 0, end: info.duration } : null,
      createdAt: Date.now(), tags: ['user'], hotkey: '', gain: 1, hidden: false,
    };
  }

  async function handleFiles(files) {
    const list = Array.from(files).filter((f) => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(f.name));
    if (!list.length) { NP.setStatus('Выберите аудиофайлы'); return 0; }
    NP.setStatus('Загрузка...');
    let n = 0;
    for (const file of list) {
      const buffer = await file.arrayBuffer();
      const name = file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Звук';
      const info = await decodeInfo(buffer);
      const pad = makePad(name, file.type, buffer, info);
      NP.pads.push(pad);
      try { await NP.idbPut(NP.PAD_STORE, pad); } catch (e) { console.error(e); }
      n++;
    }
    NP.render(); NP.refreshHotkeys();
    NP.setStatus('Добавлено: ' + n);
    if (NP.updateStorage) NP.updateStorage();
    return n;
  }

  async function addSoundFromUrl(name, blob) {
    const buffer = await blob.arrayBuffer();
    const info = await decodeInfo(buffer);
    const pad = makePad(name || 'Найденный звук', blob.type, buffer, info);
    NP.pads.push(pad);
    try { await NP.idbPut(NP.PAD_STORE, pad); } catch (e) { /* noop */ }
    NP.render(); NP.refreshHotkeys();
    if (NP.updateStorage) NP.updateStorage();
    return pad;
  }

  NP.fmtBytes = fmtBytes;
  NP.computePeaks = computePeaks;
  NP.decodeInfo = decodeInfo;
  NP.handleFiles = handleFiles;
  NP.addSoundFromUrl = addSoundFromUrl;

  /* drag & drop anywhere in the app */
  const overlay = document.createElement('div');
  overlay.className = 'drop-overlay';
  overlay.innerHTML = '<div class="drop-box"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4m0 0 4 4m-4-4-4 4"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg><strong>Отпусти, чтобы добавить звуки</strong><span>mp3 · wav · ogg · m4a · flac</span></div>';
  document.body.appendChild(overlay);

  let depth = 0;
  const hasFiles = (e) => !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') !== -1);
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth++;
    overlay.classList.add('show');
  });
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'copy'; } catch (err) { /* noop */ }
  });
  window.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) overlay.classList.remove('show');
  });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    overlay.classList.remove('show');
    if (e.dataTransfer.files && e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
  });

  if (NP.flushFiles) NP.flushFiles();
})();