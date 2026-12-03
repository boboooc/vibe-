/* NoxPad extras — hotkeys UI, export/import, storage, install, voice, monitoring. */
(function () {
  'use strict';
  const NP = window.NP;
  if (!NP) return;
  const A = NP.A;
  const $ = (id) => document.getElementById(id);

  const hotkeyList = $('hotkeyList');
  const exportPackBtn = $('exportPackBtn');
  const importPackInput = $('importPackInput');
  const importPackBtn = $('importPackBtn');
  const importModeSelect = $('importModeSelect');
  const storageUsage = $('storageUsage');
  const clearDataBtn = $('clearDataBtn');
  const installBtn = $('installBtn');
  const installBtnSettings = $('installBtnSettings');
  const installHint = $('installHint');
  const micDeviceSelect = $('micDeviceSelect');
  const voicePresetSelect = $('voicePresetSelect');
  const voiceToggle = $('voiceToggle');
  const monitorToggle = $('monitorToggle');
  const voiceGain = $('voiceGain');
  const voiceGainLabel = $('voiceGainLabel');
  const voicePitch = $('voicePitch');
  const voicePitchLabel = $('voicePitchLabel');
  const voiceEcho = $('voiceEcho');
  const voiceEchoLabel = $('voiceEchoLabel');
  const voiceReverb = $('voiceReverb');
  const voiceReverbLabel = $('voiceReverbLabel');
  const voiceDistortion = $('voiceDistortion');
  const voiceDistortionLabel = $('voiceDistortionLabel');
  const micLevel = $('micLevel');
  const voiceHint = $('voiceHint');

  const HOTKEY_CHOICES = ['', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0',
    'q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p', 'a', 's', 'd', 'f', 'g', 'h',
    'j', 'k', 'l', 'z', 'x', 'c', 'v', 'b', 'n', 'm', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6'];

  let micRAF = 0;
  let deferredPrompt = null;

  /* hotkeys */
  function renderHotkeyList() {
    if (!hotkeyList) return;
    hotkeyList.innerHTML = '';
    const list = NP.pads.filter((p) => !p.hidden);
    if (!list.length) {
      hotkeyList.innerHTML = '<div class="muted-small">Добавь звуки, чтобы назначить клавиши.</div>';
      return;
    }
    list.forEach((pad) => {
      const row = document.createElement('div');
      row.className = 'hotkey-row';
      const label = document.createElement('span');
      label.className = 'hotkey-name';
      label.textContent = pad.name;
      const sel = document.createElement('select');
      sel.className = 'mini-select';
      HOTKEY_CHOICES.forEach((k) => {
        const opt = document.createElement('option');
        opt.value = k;
        opt.textContent = k === '' ? '—' : (k.length === 1 ? k.toUpperCase() : k);
        sel.appendChild(opt);
      });
      sel.value = pad.hotkey || '';
      sel.addEventListener('change', async () => {
        const val = sel.value;
        if (val) {
          const other = list.find((p) => p.hotkey === val && p.id !== pad.id);
          if (other) { other.hotkey = ''; try { await NP.idbPut(NP.PAD_STORE, other); } catch (e) { /* noop */ } }
        }
        pad.hotkey = val;
        try { await NP.idbPut(NP.PAD_STORE, pad); } catch (e) { /* noop */ }
        renderHotkeyList(); NP.render();
      });
      row.appendChild(label);
      row.appendChild(sel);
      hotkeyList.appendChild(row);
    });
  }
  NP.renderHotkeyList = renderHotkeyList;

  /* export / import */
  function abToBase64(ab) {
    const bytes = new Uint8Array(ab);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }
  function base64ToAb(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }
  function exportPack() {
    try {
      const s = NP.settings;
      const packPads = NP.pads.filter((p) => p.kind === 'user').map((p) => ({
        name: p.name, mime: p.mime || 'audio/mpeg', duration: p.duration || 0,
        tags: p.tags || ['user'], hotkey: p.hotkey || '', gain: p.gain == null ? 1 : p.gain,
        data: p.buffer ? abToBase64(p.buffer) : '',
      }));
      const pack = {
        app: 'NoxPad', version: 2, exportedAt: new Date().toISOString(),
        settings: {
          volume: s.volume, defaultVolume: s.defaultVolume, polyphonic: s.polyphonic,
          fadeOut: s.fadeOut, limiter: s.limiter, gridSize: s.gridSize,
          accent: s.accent, visualizer: s.visualizer, stopAllKey: s.stopAllKey,
        },
        pads: packPads,
      };
      const blob = new Blob([JSON.stringify(pack)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'noxpad-pack-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      NP.toast('Пак сохранён (' + packPads.length + ' звуков)');
    } catch (e) { console.error(e); NP.toast('Не удалось экспортировать'); }
  }
  async function importPack(file, mode) {
    try {
      const pack = JSON.parse(await file.text());
      if (!pack || !Array.isArray(pack.pads)) throw new Error('bad pack');
      if (mode === 'replace') {
        await NP.idbClear(NP.PAD_STORE);
        NP.pads = NP.pads.filter((p) => p.kind === 'builtin');
      }
      const added = [];
      for (const p of pack.pads) {
        if (!p.data) continue;
        const pad = {
          id: NP.uid(), name: (p.name || 'Звук').slice(0, 40), kind: 'user',
          mime: p.mime || 'audio/mpeg', buffer: base64ToAb(p.data), duration: p.duration || 0,
          createdAt: Date.now(), tags: p.tags || ['user'], hotkey: p.hotkey || '',
          gain: p.gain == null ? 1 : p.gain, hidden: false,
        };
        NP.pads.push(pad); added.push(pad);
        try { await NP.idbPut(NP.PAD_STORE, pad); } catch (e) { /* noop */ }
      }
      if (pack.settings) {
        NP.settings = Object.assign({}, NP.settings, pack.settings);
        NP.saveSettings(); NP.applyAccent(); NP.applyGrid(); NP.syncControlUI();
        A.setVolume(NP.settings.volume); A.setLimiter(NP.settings.limiter);
      }
      NP.render(); renderHotkeyList(); updateStorage();
      NP.toast('Импортировано: ' + added.length + ' звуков');
    } catch (e) { console.error(e); NP.toast('Файл пака повреждён или неверного формата'); }
  }

  /* storage / clear */
  async function updateStorage() {
    if (!storageUsage) return;
    let used = 0;
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        used = est.usage || 0;
      }
    } catch (e) { /* noop */ }
    const user = NP.pads.reduce((s, p) => s + (p.buffer ? p.buffer.byteLength : 0), 0);
    storageUsage.textContent = 'Пользовательские звуки: ' + NP.fmtBytes(user) + ' · всего: ' + NP.fmtBytes(used);
  }
  NP.updateStorage = updateStorage;

  async function clearData() {
    if (!confirm('Удалить все пользовательские звуки и настройки? Встроенные звуки вернутся.')) return;
    A.stopAll(0); NP.playing.clear(); NP.stopViz();
    try { await NP.idbClear(NP.PAD_STORE); await NP.idbClear(NP.SET_STORE); } catch (e) { /* noop */ }
    try { localStorage.removeItem('noxpad-settings-v2'); localStorage.removeItem('noxpad-settings'); } catch (e) { /* noop */ }
    NP.settings = NP.loadSettings();
    NP.pads = A.allBuiltins();
    await NP.persistBuiltins();
    NP.applyAccent(); NP.applyGrid(); NP.syncControlUI();
    NP.render(); renderHotkeyList(); updateStorage();
    NP.toast('Данные очищены');
  }

  /* install */
  function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }
  function updateInstallUI() {
    const st = isStandalone();
    if (installHint) installHint.style.display = st ? 'none' : 'flex';
    if (installBtn) installBtn.hidden = st || !deferredPrompt;
    if (installBtnSettings) {
      installBtnSettings.textContent = st ? 'Установлено' : 'Установить';
      installBtnSettings.disabled = st;
    }
  }
  async function install() {
    if (isStandalone()) { NP.setStatus('Уже установлено'); return; }
    if (!deferredPrompt) { NP.setStatus('Используй «Установить» в меню браузера'); return; }
    deferredPrompt.prompt();
    try { await deferredPrompt.userChoice; } catch (e) { /* noop */ }
    deferredPrompt = null; updateInstallUI();
  }
  NP.install = install;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; updateInstallUI(); });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; updateInstallUI(); NP.setStatus('NoxPad установлен'); });
  updateInstallUI();

  /* voice */
  function paint(range, pct) {
    const c = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#8b5cf6';
    range.style.background = 'linear-gradient(90deg,' + c + ' 0%,' + c + ' ' + pct + '%,rgba(255,255,255,0.12) ' + pct + '%)';
  }
  function syncVoiceUI() {
    const v = NP.settings.voice;
    if (voiceGain) { voiceGain.value = String(Math.round(v.gain * 100)); voiceGainLabel.textContent = Math.round(v.gain * 100) + '%'; paint(voiceGain, v.gain * 100); }
    if (voicePitch) { voicePitch.value = String(v.pitch); voicePitchLabel.textContent = (v.pitch > 0 ? '+' : '') + v.pitch; paint(voicePitch, ((v.pitch + 12) / 24) * 100); }
    if (voiceEcho) { voiceEcho.value = String(v.echo); voiceEchoLabel.textContent = v.echo + '%'; paint(voiceEcho, v.echo); }
    if (voiceReverb) { voiceReverb.value = String(v.reverb); voiceReverbLabel.textContent = v.reverb + '%'; paint(voiceReverb, v.reverb); }
    if (voiceDistortion) { voiceDistortion.value = String(Math.round(v.distortion * 100)); voiceDistortionLabel.textContent = Math.round(v.distortion * 100) + '%'; paint(voiceDistortion, v.distortion * 100); }
    if (voicePresetSelect) voicePresetSelect.value = v.preset;
    if (monitorToggle) monitorToggle.checked = !!v.monitor;
  }
  NP.syncVoiceUI = syncVoiceUI;

  async function listMics() {
    if (!micDeviceSelect) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      micDeviceSelect.innerHTML = '<option value="">Недоступно</option>';
      return;
    }
    const ins = await A.listMics();
    micDeviceSelect.innerHTML = '';
    const def = document.createElement('option');
    def.value = ''; def.textContent = 'По умолчанию';
    micDeviceSelect.appendChild(def);
    ins.forEach((d, i) => {
      const o = document.createElement('option');
      o.value = d.deviceId;
      o.textContent = d.label || ('Микрофон ' + (i + 1));
      micDeviceSelect.appendChild(o);
    });
    micDeviceSelect.value = NP.settings.voice.deviceId || '';
  }
  NP.listMics = listMics;

  function startMeter() {
    const an = A.getMicAnalyser();
    if (!an) return;
    const data = new Uint8Array(an.fftSize);
    const loop = () => {
      micRAF = requestAnimationFrame(loop);
      an.getByteTimeDomainData(data);
      let peak = 0;
      for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i] - 128) / 128);
      if (micLevel) micLevel.style.width = Math.min(100, peak * 140) + '%';
    };
    micRAF = requestAnimationFrame(loop);
  }
  async function startMic() {
    A.ensure();
    const res = await A.startMic(NP.settings.voice);
    if (res !== true) {
      if (voiceHint) voiceHint.textContent = 'Нет доступа к микрофону: ' + (res && res.error ? res.error : 'ошибка');
      NP.toast('Не удалось получить доступ к микрофону');
      if (voiceToggle) voiceToggle.checked = false;
      return;
    }
    if (voiceHint) {
      voiceHint.textContent = NP.settings.voice.monitor
        ? 'Мониторинг включён — наденьте наушники, иначе будет эхо.'
        : 'Микрофон активен. Включите «Монитор», чтобы услышать эффект.';
    }
    startMeter();
    await listMics().catch(() => {});
  }
  function stopMic() {
    A.stopMic();
    if (micRAF) cancelAnimationFrame(micRAF); micRAF = 0;
    if (micLevel) micLevel.style.width = '0%';
    if (voiceHint) voiceHint.textContent = 'Микрофон выключен.';
  }
  function applyVoicePreset(name) {
    const presets = {
      clean: { gain: 1, pitch: 0, echo: 0, reverb: 0, distortion: 0, tone: 12000 },
      deep: { gain: 1, pitch: -6, echo: 0, reverb: 25, distortion: 0, tone: 3000 },
      robot: { gain: 1, pitch: 0, echo: 0, reverb: 0, distortion: 0.55, tone: 4000 },
      radio: { gain: 1, pitch: 0, echo: 0, reverb: 0, distortion: 0.3, tone: 2600 },
      alien: { gain: 1, pitch: 8, echo: 25, reverb: 30, distortion: 0.15, tone: 6000 },
      cave: { gain: 1, pitch: -2, echo: 45, reverb: 60, distortion: 0, tone: 7000 },
    };
    const cfg = presets[name] || presets.clean;
    const v = NP.settings.voice;
    v.preset = name; v.gain = cfg.gain; v.pitch = cfg.pitch; v.echo = cfg.echo;
    v.reverb = cfg.reverb; v.distortion = cfg.distortion; v.toneVal = cfg.tone;
    NP.saveSettings(); syncVoiceUI(); A.applyVoice(v);
  }

  /* wiring */
  if (exportPackBtn) exportPackBtn.addEventListener('click', exportPack);
  if (importPackBtn && importPackInput) importPackBtn.addEventListener('click', () => importPackInput.click());
  if (importPackInput) importPackInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) importPack(e.target.files[0], importModeSelect.value);
    e.target.value = '';
  });
  if (clearDataBtn) clearDataBtn.addEventListener('click', clearData);
  if (installBtnSettings) installBtnSettings.addEventListener('click', install);

  if (voiceToggle) voiceToggle.addEventListener('change', async (e) => { if (e.target.checked) await startMic(); else stopMic(); });
  if (monitorToggle) monitorToggle.addEventListener('change', (e) => {
    NP.settings.voice.monitor = e.target.checked; NP.saveSettings();
    A.applyVoice(NP.settings.voice);
    if (voiceHint) voiceHint.textContent = e.target.checked ? 'Мониторинг включён — используйте наушники.' : 'Мониторинг выключен.';
  });
  if (micDeviceSelect) micDeviceSelect.addEventListener('change', async (e) => {
    NP.settings.voice.deviceId = e.target.value; NP.saveSettings();
    if (voiceToggle && voiceToggle.checked) { stopMic(); await startMic(); }
  });
  if (voicePresetSelect) voicePresetSelect.addEventListener('change', (e) => applyVoicePreset(e.target.value));
  if (voiceGain) voiceGain.addEventListener('input', (e) => { NP.settings.voice.gain = Number(e.target.value) / 100; NP.saveSettings(); A.applyVoice(NP.settings.voice); syncVoiceUI(); });
  if (voicePitch) voicePitch.addEventListener('input', (e) => { NP.settings.voice.pitch = Number(e.target.value); NP.saveSettings(); A.applyVoice(NP.settings.voice); syncVoiceUI(); });
  if (voiceEcho) voiceEcho.addEventListener('input', (e) => { NP.settings.voice.echo = Number(e.target.value); NP.saveSettings(); A.applyVoice(NP.settings.voice); syncVoiceUI(); });
  if (voiceReverb) voiceReverb.addEventListener('input', (e) => { NP.settings.voice.reverb = Number(e.target.value); NP.saveSettings(); A.applyVoice(NP.settings.voice); syncVoiceUI(); });
  if (voiceDistortion) voiceDistortion.addEventListener('input', (e) => { NP.settings.voice.distortion = Number(e.target.value) / 100; NP.saveSettings(); A.applyVoice(NP.settings.voice); syncVoiceUI(); });

  /* output routing: duplicate to headphones + VB-Cable guide */
  const outSel = document.getElementById('outputDeviceSelect');
  const outPanel = outSel ? outSel.closest('.panel-card') : null;
  if (outPanel) {
    const dup = document.createElement('div');
    dup.className = 'setting-card';
    dup.innerHTML =
      '<div class="setting-row"><div>' +
        '<div class="setting-name">Дублировать звук в наушники</div>' +
        '<div class="setting-desc">Слышать то же, что уходит в CABLE Input (мониторинг)</div>' +
      '</div><label class="toggle"><input type="checkbox" id="monitorDupToggle"><span class="toggle-ui"></span></label></div>';
    outPanel.appendChild(dup);

    const guide = document.createElement('details');
    guide.className = 'guide';
    guide.innerHTML =
      '<summary>Как отправить звук в Discord / игру — 3 шага</summary>' +
      '<ol>' +
        '<li>Установи <code>VB-Cable</code> (бесплатный виртуальный кабель). Лаунчер NoxPad предложит установку сам.</li>' +
        '<li>В NoxPad: <b>Настройки → Устройство вывода звука</b> → выбери <code>CABLE Input</code>.</li>' +
        '<li>В Discord: <b>Настройки → Голос и видео → Устройство ввода</b> → выбери <code>CABLE Output</code>. В Steam/игре — то же самое.</li>' +
      '</ol>' +
      '<p class="guide-note">Хочешь слышать звук сам? Включи «Дублировать звук в наушники» — звук пойдёт и в CABLE Input, и в твои наушники.</p>';
    outPanel.appendChild(guide);

    const dupToggle = dup.querySelector('#monitorDupToggle');
    dupToggle.checked = !!NP.settings.monitorDup;
    dupToggle.addEventListener('change', () => {
      NP.settings.monitorDup = dupToggle.checked;
      NP.saveSettings();
      A.ensure();
      A.setMonitor(dupToggle.checked);
      NP.toast(dupToggle.checked ? 'Звук дублируется в наушники' : 'Дублирование выключено');
    });
    if (NP.settings.monitorDup) {
      const once = () => {
        try { A.ensure(); A.setMonitor(true); } catch (e) { /* noop */ }
        window.removeEventListener('pointerdown', once);
        window.removeEventListener('keydown', once);
      };
      window.addEventListener('pointerdown', once);
      window.addEventListener('keydown', once);
    }
  }

  syncVoiceUI();
  renderHotkeyList();
  updateStorage();
})();