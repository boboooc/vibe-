/* NoxPad sound browser — catalog, live search, preview, save offline. */
(function () {
  'use strict';
  const NP = window.NP;
  if (!NP) return;

  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m20 20-3.5-3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

  /* 44 hit sounds: name, direct mp3, source, tags, category */
  const CATALOG = [
    { n: 'Vine Boom', u: 'https://www.myinstants.com/media/sounds/vine-boom.mp3', s: 'myinstants', t: ['top', 'loud', 'fail'], c: 'Мемы' },
    { n: 'Bruh', u: 'https://www.myinstants.com/media/sounds/bruh.mp3', s: 'myinstants', t: ['top', 'fail'], c: 'Мемы' },
    { n: 'Airhorn', u: 'https://www.myinstants.com/media/sounds/airhorn.mp3', s: 'myinstants', t: ['top', 'loud'], c: 'Мемы' },
    { n: 'Taco Bell Bong', u: 'https://www.myinstants.com/media/sounds/taco-bell-bong-sfx.mp3', s: 'myinstants', t: ['top'], c: 'Мемы' },
    { n: 'Among Us Role Reveal', u: 'https://www.myinstants.com/media/sounds/among-us-role-reveal-sound.mp3', s: 'myinstants', t: ['top', 'games'], c: 'Игры' },
    { n: 'Among Us Drip', u: 'https://www.myinstants.com/media/sounds/among-us-drip.mp3', s: 'myinstants', t: ['top', 'games'], c: 'Игры' },
    { n: 'Sus', u: 'https://www.myinstants.com/media/sounds/among-us-role-reveal-sound.mp3', s: 'myinstants', t: ['games', 'fail'], c: 'Игры' },
    { n: 'Windows XP Error', u: 'https://www.myinstants.com/media/sounds/error.mp3', s: 'myinstants', t: ['fail', 'notify'], c: 'Фейлы' },
    { n: 'Windows XP Startup', u: 'https://www.myinstants.com/media/sounds/windows-xp-startup.mp3', s: 'myinstants', t: ['notify'], c: 'Уведомления' },
    { n: 'Minecraft Oof', u: 'https://www.myinstants.com/media/sounds/minecraft-oof.mp3', s: 'myinstants', t: ['games', 'fail'], c: 'Игры' },
    { n: 'Minecraft Eating', u: 'https://www.myinstants.com/media/sounds/minecraft-eating-sound.mp3', s: 'myinstants', t: ['games'], c: 'Игры' },
    { n: 'CS:GO Headshot', u: 'https://www.myinstants.com/media/sounds/csgo-headshot.mp3', s: 'myinstants', t: ['games', 'loud'], c: 'Игры' },
    { n: 'Dota 2 Rampage', u: 'https://www.myinstants.com/media/sounds/dota-2-rampage.mp3', s: 'myinstants', t: ['games', 'loud'], c: 'Игры' },
    { n: 'Mario Coin', u: 'https://www.myinstants.com/media/sounds/coin.mp3', s: 'myinstants', t: ['games', 'notify'], c: 'Игры' },
    { n: 'Mario Jump', u: 'https://www.myinstants.com/media/sounds/super-mario-jump.mp3', s: 'myinstants', t: ['games'], c: 'Игры' },
    { n: 'Sonic Ring', u: 'https://www.myinstants.com/media/sounds/sonic-ring.mp3', s: 'myinstants', t: ['games', 'notify'], c: 'Игры' },
    { n: 'Zelda Secret', u: 'https://www.myinstants.com/media/sounds/zelda-secret.mp3', s: 'myinstants', t: ['games', 'notify'], c: 'Игры' },
    { n: 'Level Up', u: 'https://www.myinstants.com/media/sounds/level-up.mp3', s: 'myinstants', t: ['games', 'notify'], c: 'Уведомления' },
    { n: 'Victory Fanfare', u: 'https://www.myinstants.com/media/sounds/victory.mp3', s: 'myinstants', t: ['games'], c: 'Игры' },
    { n: 'Drum Roll', u: 'https://www.myinstants.com/media/sounds/drum-roll.mp3', s: 'myinstants', t: ['top', 'notify'], c: 'Эффекты' },
    { n: 'Dramatic Dun Dun', u: 'https://www.myinstants.com/media/sounds/dun-dun-dunnn.mp3', s: 'myinstants', t: ['top', 'loud'], c: 'Эффекты' },
    { n: 'Sad Trombone', u: 'https://www.myinstants.com/media/sounds/sadtrombone.mp3', s: 'myinstants', t: ['fail', 'top'], c: 'Фейлы' },
    { n: 'Wrong Buzzer', u: 'https://www.myinstants.com/media/sounds/wrong-buzzer.mp3', s: 'myinstants', t: ['fail', 'notify'], c: 'Фейлы' },
    { n: 'Correct Answer', u: 'https://www.myinstants.com/media/sounds/correct-answer.mp3', s: 'myinstants', t: ['notify'], c: 'Уведомления' },
    { n: 'Explosion', u: 'https://www.myinstants.com/media/sounds/explosion.mp3', s: 'freesound', t: ['loud', 'effect'], c: 'Эффекты' },
    { n: 'Boom', u: 'https://www.myinstants.com/media/sounds/boom.mp3', s: 'freesound', t: ['loud', 'effect'], c: 'Эффекты' },
    { n: 'Laser Pew', u: 'https://www.myinstants.com/media/sounds/pew-pew.mp3', s: 'freesound', t: ['effect', 'games'], c: 'Эффекты' },
    { n: 'Click', u: 'https://www.myinstants.com/media/sounds/click.mp3', s: 'freesound', t: ['notify', 'effect'], c: 'Уведомления' },
    { n: 'Camera Shutter', u: 'https://www.myinstants.com/media/sounds/camera-shutter.mp3', s: 'freesound', t: ['effect'], c: 'Эффекты' },
    { n: 'Doorbell', u: 'https://www.myinstants.com/media/sounds/doorbell.mp3', s: 'freesound', t: ['notify'], c: 'Уведомления' },
    { n: 'Phone Ringing', u: 'https://www.myinstants.com/media/sounds/phone-ringing.mp3', s: 'freesound', t: ['notify'], c: 'Уведомления' },
    { n: 'Cash Register', u: 'https://www.myinstants.com/media/sounds/cash-register.mp3', s: 'freesound', t: ['notify'], c: 'Уведомления' },
    { n: 'Fart With Reverb', u: 'https://www.myinstants.com/media/sounds/fart-with-reverb.mp3', s: 'myinstants', t: ['fail', 'cis'], c: 'Мемы' },
    { n: 'Bonk', u: 'https://www.myinstants.com/media/sounds/bonk.mp3', s: 'myinstants', t: ['fail', 'games'], c: 'Мемы' },
    { n: 'FBI Open Up', u: 'https://www.myinstants.com/media/sounds/fbi-open-up-sfx.mp3', s: 'myinstants', t: ['loud', 'top'], c: 'Мемы' },
    { n: 'Hello There', u: 'https://www.myinstants.com/media/sounds/obi-wan-hello-there.mp3', s: 'myinstants', t: ['anime', 'cis'], c: 'Мемы' },
    { n: 'Imperial March', u: 'https://www.myinstants.com/media/sounds/imperial-march.mp3', s: 'myinstants', t: ['loud'], c: 'Эффекты' },
    { n: 'Lightsaber', u: 'https://www.myinstants.com/media/sounds/lightsaber.mp3', s: 'freesound', t: ['effect'], c: 'Эффекты' },
    { n: 'JoJo To Be Continued', u: 'https://www.myinstants.com/media/sounds/jojo-to-be-continued.mp3', s: 'myinstants', t: ['anime', 'top'], c: 'Аниме' },
    { n: 'Naruto Theme', u: 'https://www.myinstants.com/media/sounds/naruto-theme.mp3', s: 'myinstants', t: ['anime'], c: 'Аниме' },
    { n: 'Anime Wow', u: 'https://www.myinstants.com/media/sounds/anime-wow-sound-effect.mp3', s: 'myinstants', t: ['anime'], c: 'Аниме' },
    { n: 'Thug Life', u: 'https://www.myinstants.com/media/sounds/thug-life.mp3', s: 'myinstants', t: ['top', 'cis'], c: 'Мемы' },
    { n: 'Coffin Dance', u: 'https://www.myinstants.com/media/sounds/coffin-dance.mp3', s: 'myinstants', t: ['cis', 'top'], c: 'СНГ-мемы' },
    { n: 'Hard Bass', u: 'https://www.myinstants.com/media/sounds/hard-bass.mp3', s: 'myinstants', t: ['cis', 'loud'], c: 'СНГ-мемы' },
    { n: 'Sigma Male', u: 'https://www.myinstants.com/media/sounds/sigma-male.mp3', s: 'myinstants', t: ['cis', 'top'], c: 'СНГ-мемы' },
  ];

  const TAGS = [
    { id: 'top', label: 'Топ мемов' },
    { id: 'anime', label: 'Аниме' },
    { id: 'games', label: 'Игры' },
    { id: 'loud', label: 'Громкие' },
    { id: 'fail', label: 'Фейлы' },
    { id: 'notify', label: 'Уведомления' },
  ];

  const panel = NP.registerTab('browse', ICON, 'Браузер звуков');
  if (!panel) return;

  let activeTag = '';
  let source = 'all';
  let query = '';
  let results = [];
  let audioEl = null;
  let playingUrl = null;
  let liveToken = 0;

  panel.innerHTML =
    '<section class="card panel-card">' +
      '<p class="eyebrow">Браузер звуков</p>' +
      '<h2 class="panel-title">Найди и добавь</h2>' +
      '<p class="panel-text">Поиск по открытым базам мемов и эффектов. Понравившийся звук сохраняется в NoxPad и работает офлайн.</p>' +
      '<div class="browse-top">' +
        '<div class="search-wrap"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m20 20-3.5-3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>' +
          '<input id="brSearch" type="search" placeholder="Например: vine boom, anime, fail…" aria-label="Поиск звуков"></div>' +
        '<div class="source-row"><select id="brSource" class="mini-select" aria-label="Источник">' +
          '<option value="all">Все источники</option>' +
          '<option value="myinstants">Myinstants (мемы)</option>' +
          '<option value="freesound">Freesound / эффекты</option>' +
          '<option value="cis">Классика СНГ-мемов</option>' +
        '</select></div>' +
        '<div class="chips" id="brTags"></div>' +
        '<div class="browse-status" id="brStatus"></div>' +
        '<div class="browse-grid" id="brGrid"></div>' +
      '</div>' +
    '</section>';

  const q = (s) => panel.querySelector(s);
  const grid = q('#brGrid');
  const statusEl = q('#brStatus');

  const tagBar = q('#brTags');
  TAGS.forEach((t) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.dataset.tag = t.id;
    b.textContent = t.label;
    b.addEventListener('click', () => {
      activeTag = activeTag === t.id ? '' : t.id;
      Array.from(tagBar.children).forEach((x) => x.classList.toggle('active', x.dataset.tag === activeTag));
      refresh();
    });
    tagBar.appendChild(b);
  });

  q('#brSearch').addEventListener('input', (e) => {
    query = e.target.value.trim();
    refresh();
    clearTimeout(q('#brSearch')._t);
    q('#brSearch')._t = setTimeout(() => { if (query.length >= 2) liveSearch(query); }, 550);
  });
  q('#brSource').addEventListener('change', (e) => {
    source = e.target.value;
    refresh();
  });

  function matches(entry) {
    if (source !== 'all' && entry.s !== source) return false;
    if (activeTag && (entry.t || []).indexOf(activeTag) === -1) return false;
    if (query) {
      const hay = (entry.n + ' ' + (entry.t || []).join(' ') + ' ' + (entry.c || '')).toLowerCase();
      if (hay.indexOf(query.toLowerCase()) === -1) return false;
    }
    return true;
  }

  function refresh() {
    let list = CATALOG.filter(matches);
    if (!query && !activeTag && source === 'all') list = list.slice(0, 24);
    results = list;
    renderResults();
    statusEl.textContent = navigator.onLine
      ? 'Найдено: ' + list.length + (query ? ' по запросу «' + query + '»' : '')
      : 'Офлайн-режим: доступен встроенный каталог, скачивание недоступно.';
  }

  function renderResults() {
    grid.innerHTML = '';
    if (!navigator.onLine) {
      const note = document.createElement('div');
      note.className = 'offline-note';
      note.innerHTML = 'Нет интернета — новые звуки не скачать.<br>Но встроенные и сохранённые звуки работают офлайн.';
      const go = document.createElement('button');
      go.className = 'btn btn-ghost btn-small';
      go.type = 'button';
      go.textContent = 'К моим звукам';
      go.addEventListener('click', () => NP.switchTab('sounds'));
      note.appendChild(document.createElement('br'));
      note.appendChild(go);
      grid.appendChild(note);
      return;
    }
    if (!results.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.innerHTML = '<strong>Ничего не найдено</strong>Попробуй другой запрос или тег.';
      grid.appendChild(empty);
      return;
    }
    results.forEach((entry) => grid.appendChild(card(entry)));
  }

  function card(entry) {
    const c = document.createElement('div');
    c.className = 'res-card';
    const top = document.createElement('div');
    top.className = 'res-top';
    const name = document.createElement('div');
    name.className = 'res-name';
    name.textContent = entry.n;
    const src = document.createElement('span');
    src.className = 'res-src';
    src.textContent = entry.s === 'cis' ? 'СНГ' : entry.s === 'freesound' ? 'FX' : 'MYINST';
    top.appendChild(name);
    top.appendChild(src);

    const meta = document.createElement('div');
    meta.className = 'res-meta';
    meta.textContent = (entry.c || 'Звук') + (entry.live ? ' · найден онлайн' : '');

    const actions = document.createElement('div');
    actions.className = 'res-actions';

    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'btn btn-ghost btn-small';
    play.textContent = '▶ Play';
    play.addEventListener('click', () => togglePlay(entry, play, c));

    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'btn btn-primary btn-small';
    add.textContent = '+ В саундпад';
    add.addEventListener('click', () => saveEntry(entry, add));

    actions.appendChild(play);
    actions.appendChild(add);

    c.appendChild(top);
    c.appendChild(meta);
    c.appendChild(actions);
    return c;
  }

  function stopAudio() {
    if (audioEl) { try { audioEl.pause(); } catch (e) { /* noop */ } audioEl = null; }
    playingUrl = null;
    grid.querySelectorAll('.res-card').forEach((c) => c.classList.remove('playing'));
    grid.querySelectorAll('.res-actions .btn').forEach((b) => { if (b.textContent === '■ Stop') b.textContent = '▶ Play'; });
  }

  async function togglePlay(entry, btn, cardEl) {
    if (playingUrl === entry.u) { stopAudio(); return; }
    stopAudio();
    try {
      audioEl = new Audio(entry.u);
      audioEl.crossOrigin = 'anonymous';
      audioEl.preload = 'auto';
      audioEl.volume = NP.settings.volume;
      audioEl.addEventListener('ended', () => { stopAudio(); });
      audioEl.addEventListener('error', () => { stopAudio(); NP.toast('Не удалось загрузить звук (источник недоступен)'); });
      await audioEl.play();
      playingUrl = entry.u;
      cardEl.classList.add('playing');
      btn.textContent = '■ Stop';
    } catch (e) {
      stopAudio();
      NP.toast('Источник не отвечает — попробуй другой звук');
    }
  }

  async function fetchAudio(url) {
    const tries = [];
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      tries.push('/proxy?url=' + encodeURIComponent(url));
    }
    tries.push('https://api.allorigins.win/raw?url=' + encodeURIComponent(url));
    tries.push(url);
    for (const u of tries) {
      try {
        const r = await fetch(u, { mode: 'cors' });
        if (!r.ok) continue;
        const blob = await r.blob();
        if (blob && blob.size > 200) return blob;
      } catch (e) { /* try next */ }
    }
    throw new Error('fetch failed');
  }

  async function saveEntry(entry, btn) {
    const old = btn.textContent;
    btn.textContent = 'Скачиваю…';
    btn.disabled = true;
    try {
      const blob = await fetchAudio(entry.u);
      await NP.addSoundFromUrl(entry.n, blob);
      NP.toast('«' + entry.n + '» добавлен в «Мои»');
      btn.textContent = '✓ Добавлено';
      setTimeout(() => { btn.textContent = old; btn.disabled = false; }, 1600);
    } catch (e) {
      btn.textContent = old;
      btn.disabled = false;
      NP.toast('Не удалось скачать. Включи интернет или запусти через Launch NoxPad.bat');
    }
  }

  async function liveSearch(text) {
    const token = ++liveToken;
    statusEl.textContent = 'Ищу в сети…';
    const target = 'https://www.myinstants.com/en/search/?name=' + encodeURIComponent(text);
    const url = 'https://api.allorigins.win/raw?url=' + encodeURIComponent(target);
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error('bad');
      const html = await r.text();
      if (token !== liveToken) return;
      const found = [];
      const re = /\/media\/sounds\/([^"'\s>\\]+\.mp3)/g;
      let m;
      const seen = {};
      while ((m = re.exec(html)) && found.length < 24) {
        const file = m[1];
        if (seen[file]) continue;
        seen[file] = 1;
        const nice = file.replace(/\.mp3$/i, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
        found.push({
          n: nice.charAt(0).toUpperCase() + nice.slice(1),
          u: 'https://www.myinstants.com/media/sounds/' + file,
          s: 'myinstants', t: [], c: 'Онлайн', live: true,
        });
      }
      if (token !== liveToken) return;
      const merged = found.concat(results.filter((x) => x.u.indexOf('myinstants') !== 0));
      results = merged.slice(0, 40);
      renderResults();
      statusEl.textContent = found.length ? 'Найдено онлайн: ' + found.length : 'Онлайн ничего не найдено — показан локальный каталог.';
    } catch (e) {
      if (token !== liveToken) return;
      statusEl.textContent = 'Сеть недоступна — показан встроенный каталог.';
    }
  }

  window.addEventListener('online', () => refresh());
  window.addEventListener('offline', () => { stopAudio(); refresh(); });

  NP.onTab = (name) => { if (name !== 'browse') stopAudio(); };

  refresh();
})();