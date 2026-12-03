/* NoxPad pad editor — rename, category, volume, rate, waveform trim. */
(function () {
  'use strict';
  const NP = window.NP;
  if (!NP) return;
  const A = NP.A;

  let modal = null;
  let state = null;

  const MODAL_HTML =
    '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="peTitle">' +
      '<div class="modal-head">' +
        '<div><h3 id="peTitle">Настройка звука</h3><div class="modal-sub" id="peSub"></div></div>' +
        '<button class="modal-close" type="button" data-close aria-label="Закрыть">✕</button>' +
      '</div>' +
      '<div class="field"><div class="field-label"><span>Название</span></div>' +
        '<input type="text" id="peName" maxlength="40" placeholder="Название пада"></div>' +
      '<div class="field"><div class="field-label"><span>Категория</span></div>' +
        '<select id="peCat"><option value="memes">Мемы</option><option value="effects">Эффекты</option><option value="ui">UI</option><option value="user">Мои</option></select></div>' +
      '<div class="field"><div class="field-label"><span>Громкость пада</span><span id="peVolVal">100%</span></div>' +
        '<input type="range" id="peVol" class="volume-range" min="0" max="150" value="100"></div>' +
      '<div class="field" id="peRateField"><div class="field-label"><span>Скорость / тон</span><span id="peRateVal">1.00×</span></div>' +
        '<input type="range" id="peRate" class="volume-range" min="0.5" max="2" step="0.05" value="1"></div>' +
      '<div class="field" id="peTrimField">' +
        '<div class="field-label"><span>Обрезка</span><span id="peTrimVal">—</span></div>' +
        '<div class="wave-wrap"><canvas class="wave" id="peWave" width="600" height="96"></canvas>' +
          '<div class="wave-legend"><span id="peStart">0.00</span><span id="peEnd">0.00</span></div></div>' +
      '</div>' +
      '<div class="modal-actions">' +
        '<button class="btn btn-ghost btn-small" type="button" id="pePreview">▶ Прослушать</button>' +
        '<button class="btn btn-ghost btn-small" type="button" data-close>Отмена</button>' +
        '<button class="btn btn-primary btn-small" type="button" id="peSave">Сохранить</button>' +
      '</div>' +
    '</div>';

  function el(tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

  function close() {
    stopPreview();
    if (modal) { modal.remove(); modal = null; }
    state = null;
    window.removeEventListener('keydown', onKey);
  }
  function onKey(e) { if (e.key === 'Escape') close(); }

  async function openEditor(pad) {
    close();
    const ctx = A.ensure();
    let peaks = pad.peaks || null;
    let dur = pad.duration || 0;
    if (pad.kind !== 'builtin' && pad.buffer && (!peaks || !dur)) {
      try {
        const buf = await ctx.decodeAudioData(pad.buffer.slice(0));
        dur = buf.duration;
        peaks = NP.computePeaks(buf, 200);
        pad.peaks = peaks;
        pad.duration = dur;
        if (!pad.trim) pad.trim = { start: 0, end: dur };
      } catch (e) { /* noop */ }
    }
    const isUser = pad.kind !== 'builtin';
    const start = pad.trim ? Math.max(0, pad.trim.start || 0) : 0;
    const end = pad.trim ? Math.min(dur || (pad.trim.end || 0), pad.trim.end || dur) : dur;
    state = { pad: pad, start: start, end: end, dur: dur || 0, peaks: peaks, preview: null };

    modal = el('div', 'modal-backdrop');
    modal.innerHTML = MODAL_HTML;
    document.body.appendChild(modal);

    const q = (s) => modal.querySelector(s);
    q('#peSub').textContent = pad.kind === 'builtin'
      ? 'Встроенный синтез · ' + pad.name
      : 'Аудиофайл · ' + NP.fmtDuration(dur) + (pad.mime ? ' · ' + pad.mime.replace('audio/', '') : '');
    q('#peName').value = pad.name;
    const cat = (pad.tags && pad.tags[0]) || 'user';
    q('#peCat').value = ['memes', 'effects', 'ui', 'user'].indexOf(cat) >= 0 ? cat : 'user';
    const vol = Math.round((pad.gain == null ? 1 : pad.gain) * 100);
    q('#peVol').value = String(vol);
    q('#peVolVal').textContent = vol + '%';
    paint(q('#peVol'), Math.min(100, vol / 1.5));
    const rate = pad.rate || 1;
    q('#peRate').value = String(rate);
    q('#peRateVal').textContent = rate.toFixed(2) + '×';
    paint(q('#peRate'), ((rate - 0.5) / 1.5) * 100);

    if (!isUser) {
      q('#peTrimField').style.display = 'none';
      q('#peRateField').style.display = 'none';
    }

    q('#peVol').addEventListener('input', (e) => {
      const v = Number(e.target.value);
      q('#peVolVal').textContent = v + '%';
      paint(e.target, Math.min(100, v / 1.5));
    });
    q('#peRate').addEventListener('input', (e) => {
      const v = Number(e.target.value);
      q('#peRateVal').textContent = v.toFixed(2) + '×';
      paint(e.target, ((v - 0.5) / 1.5) * 100);
      updateTrimLabel();
    });
    q('#pePreview').addEventListener('click', preview);
    q('#peSave').addEventListener('click', save);
    modal.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    window.addEventListener('keydown', onKey);

    const wave = q('#peWave');
    if (isUser) {
      requestAnimationFrame(() => drawWave());
      bindTrim(wave);
      updateTrimLabel();
    }
    setTimeout(() => q('#peName').focus(), 50);
  }

  function paint(range, pct) {
    const c = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#8b5cf6';
    range.style.background = 'linear-gradient(90deg,' + c + ' 0%,' + c + ' ' + pct + '%,rgba(255,255,255,0.12) ' + pct + '%)';
  }

  function updateTrimLabel() {
    if (!modal || !state) return;
    const rate = Number(modal.querySelector('#peRate').value) || 1;
    const len = Math.max(0, state.end - state.start) / rate;
    modal.querySelector('#peStart').textContent = state.start.toFixed(2) + ' с';
    modal.querySelector('#peEnd').textContent = state.end.toFixed(2) + ' с';
    modal.querySelector('#peTrimVal').textContent = 'длина ' + len.toFixed(2) + ' с';
  }

  function drawWave() {
    if (!modal || !state) return;
    const cv = modal.querySelector('#peWave');
    const rect = cv.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.max(200, Math.round(rect.width * dpr));
    cv.height = Math.round(96 * dpr);
    const c = cv.getContext('2d');
    const w = cv.width, h = cv.height;
    c.clearRect(0, 0, w, h);

    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent-2').trim() || '#c084fc';
    const accent2 = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#8b5cf6';
    const peaks = state.peaks;
    const dur = state.dur || 1;

    if (!peaks || !peaks.length) {
      c.strokeStyle = 'rgba(255,255,255,0.25)';
      c.beginPath(); c.moveTo(0, h / 2); c.lineTo(w, h / 2); c.stroke();
      return;
    }

    const barW = Math.max(1, w / peaks.length);
    const sx = (state.start / dur) * w;
    const ex = (state.end / dur) * w;

    for (let i = 0; i < peaks.length; i++) {
      const x = i * barW;
      const amp = Math.max(0.02, peaks[i] / 100);
      const bh = amp * (h * 0.42);
      const inside = x >= sx && x <= ex;
      c.fillStyle = inside ? accent : 'rgba(255,255,255,0.14)';
      c.fillRect(x, h / 2 - bh, Math.max(1, barW - 0.6), bh * 2);
    }

    c.fillStyle = 'rgba(139,92,246,0.12)';
    c.fillRect(sx, 0, Math.max(0, ex - sx), h);

    [sx, ex].forEach((x) => {
      c.fillStyle = accent;
      c.fillRect(x - 1, 0, 2, h);
      c.beginPath();
      c.arc(x, h / 2, 6 * (window.devicePixelRatio || 1), 0, Math.PI * 2);
      c.fillStyle = accent;
      c.fill();
      c.fillStyle = 'rgba(255,255,255,0.9)';
      c.beginPath();
      c.arc(x, h / 2, 2.5 * (window.devicePixelRatio || 1), 0, Math.PI * 2);
      c.fill();
    });

    c.fillStyle = accent2;
    c.fillRect(0, h - 2, w, 2);
  }

  function bindTrim(cv) {
    let dragging = null;
    const timeAt = (clientX) => {
      const r = cv.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
      return p * state.dur;
    };
    const pick = (t) => {
      const ds = Math.abs(t - state.start), de = Math.abs(t - state.end);
      return ds <= de ? 'start' : 'end';
    };
    const move = (e) => {
      if (!dragging) return;
      const t = timeAt(e.clientX);
      const gap = Math.min(0.05, state.dur / 2);
      if (dragging === 'start') state.start = Math.min(t, state.end - gap);
      else state.end = Math.max(t, state.start + gap);
      state.start = Math.max(0, state.start);
      state.end = Math.min(state.dur, state.end);
      drawWave(); updateTrimLabel();
      e.preventDefault();
    };
    const up = () => { dragging = null; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    cv.addEventListener('pointerdown', (e) => {
      if (!state.dur) return;
      dragging = pick(timeAt(e.clientX));
      if (cv.setPointerCapture) cv.setPointerCapture(e.pointerId);
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      e.preventDefault();
    });
    window.addEventListener('resize', () => { if (modal) drawWave(); });
  }

  function stopPreview() {
    if (state && state.preview) {
      try { state.preview.src.stop(); } catch (e) { /* noop */ }
      try { state.preview.gain.disconnect(); } catch (e) { /* noop */ }
      state.preview = null;
    }
  }

  async function preview() {
    if (!modal || !state) return;
    stopPreview();
    const pad = state.pad;
    const rate = Number(modal.querySelector('#peRate').value) || 1;
    const gainVal = Number(modal.querySelector('#peVol').value) / 100 || 1;
    const ctx = A.ensure();
    const gain = ctx.createGain();
    gain.gain.value = gainVal;
    gain.connect(ctx.destination);

    if (pad.kind === 'builtin') {
      const p = Object.assign({}, pad, { gain: gainVal });
      A.play(p, null, { onEnd: () => { try { gain.disconnect(); } catch (e) {} } });
      return;
    }
    try {
      const buf = await ctx.decodeAudioData(pad.buffer.slice(0));
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate;
      src.connect(gain);
      const len = Math.max(0.02, state.end - state.start);
      src.start(0, state.start, len);
      state.preview = { src: src, gain: gain };
      src.onended = () => { try { gain.disconnect(); } catch (e) {} if (state) state.preview = null; };
      modal.querySelector('#pePreview').textContent = '▶ Играет…';
      setTimeout(() => {
        if (modal && modal.querySelector('#pePreview')) modal.querySelector('#pePreview').textContent = '▶ Прослушать';
      }, Math.min(4000, (len / rate) * 1000 + 200));
    } catch (e) {
      NP.toast('Не удалось проиграть звук');
    }
  }

  async function save() {
    if (!modal || !state) return;
    const pad = state.pad;
    const name = (modal.querySelector('#peName').value || '').trim().slice(0, 40) || pad.name;
    const cat = modal.querySelector('#peCat').value;
    const vol = Number(modal.querySelector('#peVol').value) / 100;
    const rate = Number(modal.querySelector('#peRate').value) || 1;

    pad.name = name;
    pad.tags = [cat];
    pad.gain = vol;
    if (pad.kind !== 'builtin') {
      pad.rate = rate;
      if (state.dur) pad.trim = { start: state.start, end: state.end };
    }
    try { await NP.idbPut(NP.PAD_STORE, pad); } catch (e) { /* noop */ }
    const idx = NP.pads.findIndex((p) => p.id === pad.id);
    if (idx >= 0) NP.pads[idx] = pad;
    NP.render(); NP.refreshHotkeys();
    if (NP.updateStorage) NP.updateStorage();
    NP.toast('Сохранено: ' + pad.name);
    close();
  }

  NP.openEditor = openEditor;
})();