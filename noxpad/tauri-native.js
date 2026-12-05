/* NoxPad desktop bridge (Tauri 2): always-on-top, global hotkeys, VB-Cable setup.
   Подключается автоматически из app.js и работает только внутри Tauri. */
(function () {
  'use strict';

  const NP = window.NP;
  const API = window.__TAURI__;
  const isTauri = () => !!(window.isTauri && window.isTauri());

  if (!NP || !isTauri() || !API || !API.core) return;

  const invoke = (cmd, args) => API.core.invoke(cmd, args);
  const listen = API.event && API.event.listen ? API.event.listen : null;

  const LS_ONTOP = 'noxpad.alwaysOnTop';
  const LS_HOTKEYS = 'noxpad.globalHotkeys';
  const LS_VBCABLE = 'noxpad.vbcableChoice';

  let hotkeysEnabled = localStorage.getItem(LS_HOTKEYS) === '1';
  let registeredCount = 0;

  /* ------------------------- hotkeys ------------------------- */
  // Pad key -> Tauri shortcut name: '1' -> Digit1, 'q' -> KeyQ, 'F5' -> F5
  function toShortcut(key) {
    if (!key) return '';
    if (key.length === 1) {
      if (key >= '0' && key <= '9') return 'Digit' + key;
      if (/[a-z]/i.test(key)) return 'Key' + key.toUpperCase();
    }
    if (key === 'Space' || key === ' ') return 'Space';
    return key; // Escape, Backspace, F1..F12
  }

  function padKeys() {
    const keys = [];
    NP.pads.forEach((pad) => {
      if (pad.hidden || !pad.hotkey) return;
      const mapped = toShortcut(pad.hotkey);
      if (mapped && keys.indexOf(mapped) === -1) keys.push(mapped);
    });
    return keys;
  }

  async function syncHotkeys() {
    if (!hotkeysEnabled) {
      try { await invoke('set_global_shortcuts', { keys: [] }); } catch (e) { /* noop */ }
      registeredCount = 0;
      updateHotkeyHint();
      return;
    }
    try {
      registeredCount = await invoke('set_global_shortcuts', { keys: padKeys() });
    } catch (e) {
      registeredCount = 0;
    }
    updateHotkeyHint();
  }

  function updateHotkeyHint() {
    const hint = document.getElementById('nativeHotkeyHint');
    if (!hint) return;
    hint.textContent = hotkeysEnabled
      ? 'Активно клавиш: ' + registeredCount + ' · работают даже в игре'
      : 'Выключено — пады срабатывают только в окне NoxPad';
  }

  /* app-extra перерисовывает список хоткеев сам, поэтому отслеживаем изменения */
  let signature = '';
  function padSignature() {
    return NP.pads.map((p) => (p.hidden ? '' : p.id + ':' + (p.hotkey || ''))).join('|');
  }

  function startHotkeyWatcher() {
    signature = padSignature();
    setInterval(() => {
      if (!hotkeysEnabled) return;
      const next = padSignature();
      if (next !== signature) {
        signature = next;
        syncHotkeys();
      }
    }, 2000);
  }

  if (listen) {
    listen('noxpad-global-hotkey', (event) => {
      if (!hotkeysEnabled) return;
      const pressed = String((event && event.payload) || '').toLowerCase();
      const pad = NP.pads.find(
        (p) => !p.hidden && p.hotkey && toShortcut(p.hotkey).toLowerCase() === pressed
      );
      if (!pad) return;
      const el = document.querySelector('[data-pad-id="' + pad.id + '"]');
      if (NP.playPad) NP.playPad(pad, el || document.createElement('div'));
    });
  }

  /* -------------------------- settings ------------------------ */
  const settings = document.getElementById('tab-settings');
  if (!settings) return;

  const section = document.createElement('section');
  section.className = 'card panel-card';
  section.innerHTML =
    '<h3 class="group-title"><span class="dot"></span>Десктопная версия</h3>' +
    '<div class="settings-list">' +
      '<div class="setting-card"><div class="setting-row"><div>' +
        '<div class="setting-name">Поверх всех окон</div>' +
        '<div class="setting-desc">Окно NoxPad остаётся поверх игры и Discord</div>' +
      '</div><label class="toggle"><input type="checkbox" id="nativeOnTop"><span class="toggle-ui"></span></label></div></div>' +
      '<div class="setting-card"><div class="setting-row"><div>' +
        '<div class="setting-name">Глобальные хоткеи (в фоне)</div>' +
        '<div class="setting-desc" id="nativeHotkeyHint">Пады срабатывают, даже когда окно свёрнуто</div>' +
      '</div><label class="toggle"><input type="checkbox" id="nativeHotkeys"><span class="toggle-ui"></span></label></div></div>' +
      '<div class="setting-card"><div class="setting-row"><div>' +
        '<div class="setting-name">Виртуальный кабель (VB-Cable)</div>' +
        '<div class="setting-desc" id="nativeVbcableHint">Проверяем…</div>' +
      '</div><button class="btn btn-ghost btn-small" id="nativeVbcableBtn" type="button">Проверить</button></div></div>' +
    '</div>';
  settings.appendChild(section);

  const onTop = document.getElementById('nativeOnTop');
  const hotkeysToggle = document.getElementById('nativeHotkeys');
  const vbcableBtn = document.getElementById('nativeVbcableBtn');

  /* always on top */
  const savedTop = localStorage.getItem(LS_ONTOP) === '1';
  onTop.checked = savedTop;
  invoke('set_always_on_top', { value: savedTop }).catch(() => {});

  onTop.addEventListener('change', () => {
    const value = onTop.checked;
    localStorage.setItem(LS_ONTOP, value ? '1' : '0');
    invoke('set_always_on_top', { value }).catch(() => {
      NP.toast('Не удалось изменить режим окна');
      onTop.checked = !value;
    });
  });

  /* global hotkeys */
  hotkeysToggle.checked = hotkeysEnabled;
  hotkeysToggle.addEventListener('change', async () => {
    hotkeysEnabled = hotkeysToggle.checked;
    localStorage.setItem(LS_HOTKEYS, hotkeysEnabled ? '1' : '0');
    signature = padSignature();
    await syncHotkeys();
    NP.toast(hotkeysEnabled ? 'Глобальные хоткеи включены' : 'Глобальные хоткеи выключены');
  });
  if (hotkeysEnabled) syncHotkeys(); else updateHotkeyHint();
  startHotkeyWatcher();

  /* VB-Cable */
  async function vbcableFlow(force) {
    const hint = document.getElementById('nativeVbcableHint');
    if (hint) hint.textContent = 'Проверяем…';
    let present = false;
    try {
      present = await invoke('check_vbcable');
    } catch (e) {
      if (hint) hint.textContent = 'Проверка недоступна';
      return;
    }
    if (present) {
      if (hint) hint.textContent = 'Найден: CABLE Input доступен в настройках вывода';
      return;
    }
    if (hint) hint.textContent = 'Не найден';

    const choice = localStorage.getItem(LS_VBCABLE);
    if (!force && choice) return;

    try {
      const result = await invoke('ask_install_vbcable');
      localStorage.setItem(LS_VBCABLE, result);
      if (hint) {
        hint.textContent = result === 'installed'
          ? 'Установщик запущен — перезагрузи ПК'
          : 'Установка отменена';
      }
    } catch (e) {
      if (hint) hint.textContent = 'Не удалось запустить установщик';
    }
  }

  if (vbcableBtn) vbcableBtn.addEventListener('click', () => vbcableFlow(true));

  // Один раз при старте: предложить установку, если ещё не спрашивали.
  setTimeout(() => vbcableFlow(false), 1200);
})();