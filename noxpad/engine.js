/* NoxPad audio engine — Web Audio synthesis, playback, output routing, voice FX.
   Exposed as window.NoxPadAudio (classic script, no modules). */
window.NoxPadAudio = (function () {
  'use strict';

  let ctx = null;
  let master = null;
  let limiter = null;
  let analyser = null;
  let reverbBuf = null;
  const active = new Map();

  const BUILTINS = [
    { preset: 'vineboom', name: 'Bruh / Vine Boom', tags: ['memes'] },
    { preset: 'airhorn', name: 'Airhorn', tags: ['memes'] },
    { preset: 'sadtrombone', name: 'Sad Trombone', tags: ['memes'] },
    { preset: 'badumtss', name: 'Ba Dum Tss', tags: ['memes'] },
    { preset: 'error', name: 'Error (XP Fail)', tags: ['memes', 'ui'] },
    { preset: 'victory', name: 'Victory Fanfare', tags: ['memes', 'ui'] },
    { preset: 'applause', name: 'Applause', tags: ['memes'] },
    { preset: 'laser', name: 'Laser Shot', tags: ['effects'] },
    { preset: 'glitch', name: 'Glitch / Zap', tags: ['effects'] },
    { preset: 'alarm', name: 'Alert / Alarm', tags: ['effects'] },
    { preset: 'pop', name: 'Pop / Bubble', tags: ['effects', 'ui'] },
    { preset: 'whoosh', name: 'Whoosh', tags: ['effects'] },
    { preset: 'subdrop', name: 'Sub Drop', tags: ['effects'] },
    { preset: 'boing', name: 'Boing', tags: ['effects'] },
    { preset: 'coin', name: 'Coin', tags: ['ui'] },
    { preset: 'levelup', name: 'Level Up', tags: ['ui'] },
    { preset: 'bell', name: 'Bell / Ding', tags: ['ui'] },
    { preset: 'deephit', name: 'Deep Hit', tags: ['effects'] },
    { preset: 'click', name: 'Click', tags: ['ui'] },
    { preset: 'rise', name: 'Rise', tags: ['effects'] },
    { preset: 'noise', name: 'Noise', tags: ['effects'] },
  ];
  function makeBuiltinPad(def) {
    return {
      id: 'builtin-' + def.preset, name: def.name, kind: 'builtin', preset: def.preset,
      tags: def.tags.slice(), hotkey: '', gain: 1, hidden: false, builtin: true, createdAt: 0,
    };
  }
  function allBuiltins() { return BUILTINS.map(makeBuiltinPad); }

  function ensure() {
    if (!ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      ctx = new Ctx();
      master = ctx.createGain();
      master.gain.value = 0.8;
      limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -8;
      limiter.knee.value = 6;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.25;
      analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      rebuildRouting(true);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(function () {});
    return ctx;
  }
  function rebuildRouting(useLimiter) {
    if (!ctx) return;
    try { master.disconnect(); } catch (e) { /* noop */ }
    let node = master;
    if (useLimiter) { node.connect(limiter); node = limiter; } else { try { limiter.disconnect(); } catch (e) {} }
    node.connect(analyser);
    analyser.connect(ctx.destination);
    if (monDest) { try { master.connect(monDest); } catch (e) { /* noop */ } }
  }

  /* duplicate output (headphones monitor) */
  let monDest = null;
  let monEl = null;
  let monOn = false;
  function setMonitor(on) {
    ensure();
    monOn = !!on;
    if (on) {
      if (!monDest) {
        monDest = ctx.createMediaStreamDestination();
        master.connect(monDest);
      }
      if (!monEl) {
        monEl = new Audio();
        monEl.autoplay = true;
        monEl.srcObject = monDest.stream;
        monEl.play().catch(function () {});
      }
    } else {
      if (monEl) { try { monEl.pause(); } catch (e) {} monEl.srcObject = null; monEl = null; }
      if (monDest) { try { master.disconnect(monDest); } catch (e) {} monDest = null; }
    }
    return monOn;
  }
  function isMonitor() { return monOn; }
  function setVolume(v) { if (master) master.gain.value = v; }
  function setLimiter(on) { rebuildRouting(!!on); }
  function supportsSink() { return !!ctx && typeof ctx.setSinkId === 'function'; }
  function setSink(id) {
    if (!supportsSink()) return Promise.resolve(false);
    return ctx.setSinkId(id || '').then(function () { return true; }).catch(function () { return false; });
  }
  function listOutputs() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return Promise.resolve([]);
    return navigator.mediaDevices.enumerateDevices().then(function (d) {
      return d.filter(function (x) { return x.kind === 'audiooutput'; });
    });
  }
  function getAnalyser() { return analyser; }
  function getContext() { return ctx; }

  function noiseBuffer(seconds) {
    const sr = ctx.sampleRate;
    const len = Math.max(1, Math.floor(sr * seconds));
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }
  function reverb() {
    if (reverbBuf) return reverbBuf;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 2.2);
    const buf = ctx.createBuffer(2, len, sr);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        d[i] = (Math.random() * 2 - 1) * Math.pow(Math.max(0, 1 - t / 2.2), 2.6);
      }
    }
    reverbBuf = buf;
    return buf;
  }
  function makeCurve(amount) {
    const n = 1024;
    const curve = new Float32Array(n);
    const k = amount * 60;
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
    }
    return curve;
  }
  function makeShaper(amount) {
    const ws = ctx.createWaveShaper();
    ws.curve = makeCurve(amount);
    ws.oversample = '4x';
    return ws;
  }
  function env(g, t0, a, d, peak) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
    return g;
  }
  function osc(type, freq, t0, tEnd) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    o.start(t0);
    o.stop(tEnd);
    return o;
  }

  const SYNTHS = {
    deephit: function (t0) {
      const g = env(ctx.createGain(), t0, 0.01, 0.5, 0.7);
      const o = osc('sine', 90, t0, t0 + 0.6);
      o.frequency.exponentialRampToValueAtTime(60, t0 + 0.4);
      o.connect(g); g.connect(master);
      return [o];
    },
    click: function (t0) {
      const g = env(ctx.createGain(), t0, 0.001, 0.07, 0.6);
      const o = osc('square', 1400, t0, t0 + 0.09);
      o.frequency.exponentialRampToValueAtTime(800, t0 + 0.07);
      o.connect(g); g.connect(master);
      return [o];
    },
    rise: function (t0) {
      const g = env(ctx.createGain(), t0, 0.02, 0.55, 0.5);
      const o = osc('sawtooth', 200, t0, t0 + 0.6);
      o.frequency.exponentialRampToValueAtTime(900, t0 + 0.55);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
      o.connect(lp); lp.connect(g); g.connect(master);
      return [o];
    },
    noise: function (t0) {
      const g = env(ctx.createGain(), t0, 0.005, 0.3, 0.5);
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(0.35);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.9;
      src.connect(bp); bp.connect(g); g.connect(master);
      src.start(t0); src.stop(t0 + 0.35);
      return [src];
    },
    vineboom: function (t0) {
      const g = env(ctx.createGain(), t0, 0.01, 1.3, 1);
      const o = osc('sine', 85, t0, t0 + 1.5);
      o.frequency.exponentialRampToValueAtTime(34, t0 + 0.95);
      const sh = makeShaper(0.55);
      o.connect(sh); sh.connect(g);
      const rev = ctx.createConvolver(); rev.buffer = reverb();
      const rg = ctx.createGain(); rg.gain.value = 0.25;
      g.connect(rg); rg.connect(rev); rev.connect(master);
      g.connect(master);
      const n = ctx.createBufferSource();
      n.buffer = noiseBuffer(0.25);
      const nf = ctx.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 1100;
      const ng = env(ctx.createGain(), t0, 0.002, 0.22, 0.5);
      n.connect(nf); nf.connect(ng); ng.connect(master);
      n.start(t0); n.stop(t0 + 0.3);
      return [o, n];
    },
    airhorn: function (t0) {
      const out = [];
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 480; bp.Q.value = 1.4;
      const sh = makeShaper(0.35);
      const bus = ctx.createGain(); bus.gain.value = 0.0001;
      bus.connect(bp); bp.connect(sh); sh.connect(master);
      [0, 0.16, 0.32, 0.48].forEach(function (off) {
        const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 233;
        const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 235;
        o1.connect(bus); o2.connect(bus);
        o1.start(t0 + off); o2.start(t0 + off);
        o1.stop(t0 + off + 0.14); o2.stop(t0 + off + 0.14);
        out.push(o1, o2);
      });
      bus.gain.setValueAtTime(0.9, t0);
      bus.gain.setValueAtTime(0.9, t0 + 0.6);
      bus.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.72);
      return out;
    },
    sadtrombone: function (t0) {
      const out = [];
      const g = ctx.createGain(); g.gain.value = 0.0001; g.connect(master);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; lp.connect(g);
      [233, 207, 185, 165].forEach(function (f, i) {
        const st = t0 + i * 0.26;
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(f * 1.02, st);
        o.frequency.exponentialRampToValueAtTime(f * 0.985, st + 0.24);
        const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f;
        o.connect(lp); o2.connect(lp);
        o.start(st); o2.start(st);
        o.stop(st + 0.26); o2.stop(st + 0.26);
        out.push(o, o2);
      });
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.5, t0 + 0.05);
      g.gain.setValueAtTime(0.5, t0 + 0.9);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.25);
      return out;
    },
    badumtss: function (t0) {
      const out = [];
      function tom(st, f) {
        const g = env(ctx.createGain(), st, 0.002, 0.18, 0.7);
        const o = osc('sine', f * 1.4, st, st + 0.25);
        o.frequency.exponentialRampToValueAtTime(f, st + 0.12);
        o.connect(g); g.connect(master);
        out.push(o);
      }
      tom(t0, 150); tom(t0 + 0.16, 120);
      const n = ctx.createBufferSource(); n.buffer = noiseBuffer(0.9);
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 5000;
      const ng = env(ctx.createGain(), t0 + 0.34, 0.004, 0.7, 0.5);
      n.connect(hp); hp.connect(ng); ng.connect(master);
      n.start(t0 + 0.34); n.stop(t0 + 1.3);
      out.push(n);
      return out;
    },
    error: function (t0) {
      const out = [];
      const g = env(ctx.createGain(), t0, 0.004, 0.55, 0.5);
      g.connect(master);
      [880, 934].forEach(function (f) {
        const o = osc('square', f, t0, t0 + 0.6);
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3000;
        o.connect(lp); lp.connect(g);
        out.push(o);
      });
      return out;
    },
    victory: function (t0) {
      const out = [];
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach(function (f, i) {
        const st = t0 + i * 0.12;
        const last = i === notes.length - 1;
        const g = env(ctx.createGain(), st, 0.01, last ? 0.7 : 0.2, 0.45);
        const o = osc('sawtooth', f, st, st + (last ? 0.9 : 0.25));
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4500;
        o.connect(lp); lp.connect(g); g.connect(master);
        out.push(o);
      });
      return out;
    },
    applause: function (t0) {
      const out = [];
      const g = ctx.createGain(); g.gain.value = 0.0001; g.connect(master);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2200; bp.Q.value = 0.6; bp.connect(g);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.5, t0 + 0.08);
      g.gain.setValueAtTime(0.5, t0 + 0.6);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.6);
      for (let i = 0; i < 34; i++) {
        const st = t0 + Math.random() * 1.2;
        const clap = ctx.createBufferSource();
        clap.buffer = noiseBuffer(0.03);
        const cg = ctx.createGain(); cg.gain.value = 0.3 + Math.random() * 0.4;
        clap.connect(cg); cg.connect(bp);
        clap.start(st); clap.stop(st + 0.035);
        out.push(clap);
      }
      return out;
    },
    laser: function (t0) {
      const g = env(ctx.createGain(), t0, 0.001, 0.28, 0.6);
      const o = osc('sawtooth', 1900, t0, t0 + 0.3);
      o.frequency.exponentialRampToValueAtTime(180, t0 + 0.26);
      const dly = ctx.createDelay(0.4); dly.delayTime.value = 0.11;
      const fb = ctx.createGain(); fb.gain.value = 0.35;
      o.connect(g); g.connect(master);
      g.connect(dly); dly.connect(fb); fb.connect(dly); dly.connect(master);
      return [o];
    },
    glitch: function (t0) {
      const out = [];
      const sh = makeShaper(0.9);
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 400;
      sh.connect(hp); hp.connect(master);
      for (let i = 0; i < 12; i++) {
        const st = t0 + i * 0.045;
        const o = ctx.createOscillator();
        o.type = 'square';
        o.frequency.value = 200 + Math.random() * 3000;
        const g = env(ctx.createGain(), st, 0.001, 0.04, 0.4);
        o.connect(g); g.connect(sh);
        o.start(st); o.stop(st + 0.05);
        out.push(o);
      }
      return out;
    },
    alarm: function (t0) {
      const g = ctx.createGain(); g.gain.value = 0.0001; g.connect(master);
      const o = ctx.createOscillator(); o.type = 'square'; o.connect(g);
      const dur = 0.9;
      for (let i = 0; i * 0.25 < dur; i++) {
        o.frequency.setValueAtTime(i % 2 === 0 ? 880 : 620, t0 + i * 0.25);
      }
      o.start(t0); o.stop(t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.35, t0 + 0.02);
      g.gain.setValueAtTime(0.35, t0 + dur - 0.1);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      return [o];
    },
    pop: function (t0) {
      const g = env(ctx.createGain(), t0, 0.002, 0.09, 0.6);
      const o = osc('sine', 220, t0, t0 + 0.11);
      o.frequency.exponentialRampToValueAtTime(900, t0 + 0.05);
      o.connect(g); g.connect(master);
      return [o];
    },
    whoosh: function (t0) {
      const src = ctx.createBufferSource(); src.buffer = noiseBuffer(0.8);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.1;
      bp.frequency.setValueAtTime(300, t0);
      bp.frequency.exponentialRampToValueAtTime(2600, t0 + 0.5);
      bp.frequency.exponentialRampToValueAtTime(500, t0 + 0.75);
      const g = env(ctx.createGain(), t0, 0.05, 0.7, 0.6);
      src.connect(bp); bp.connect(g); g.connect(master);
      src.start(t0); src.stop(t0 + 0.8);
      return [src];
    },
    subdrop: function (t0) {
      const g = env(ctx.createGain(), t0, 0.02, 1.1, 0.95);
      const o = osc('sine', 140, t0, t0 + 1.3);
      o.frequency.exponentialRampToValueAtTime(28, t0 + 1.1);
      o.connect(g); g.connect(master);
      return [o];
    },
    boing: function (t0) {
      const g = env(ctx.createGain(), t0, 0.005, 0.55, 0.6);
      const o = osc('sine', 420, t0, t0 + 0.6);
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 11;
      const lg = ctx.createGain(); lg.gain.value = 150;
      lfo.connect(lg); lg.connect(o.frequency);
      o.connect(g); g.connect(master);
      lfo.start(t0); lfo.stop(t0 + 0.6);
      return [o, lfo];
    },
    coin: function (t0) {
      const out = [];
      [[988, 0], [1319, 0.09]].forEach(function (pair) {
        const st = t0 + pair[1];
        const g = env(ctx.createGain(), st, 0.002, 0.14, 0.45);
        const o = osc('square', pair[0], st, st + 0.16);
        o.connect(g); g.connect(master);
        out.push(o);
      });
      return out;
    },
    levelup: function (t0) {
      const out = [];
      [659.25, 830.61, 987.77, 1318.5].forEach(function (f, i) {
        const st = t0 + i * 0.09;
        const g = env(ctx.createGain(), st, 0.005, 0.22, 0.4);
        const o = osc('triangle', f, st, st + 0.24);
        o.connect(g); g.connect(master);
        out.push(o);
      });
      return out;
    },
    bell: function (t0) {
      const carrier = ctx.createOscillator(); carrier.type = 'sine'; carrier.frequency.value = 880;
      const mod = ctx.createOscillator(); mod.type = 'sine'; mod.frequency.value = 1320;
      const modGain = ctx.createGain(); modGain.gain.value = 440;
      mod.connect(modGain); modGain.connect(carrier.frequency);
      const g = env(ctx.createGain(), t0, 0.004, 1.6, 0.5);
      const rev = ctx.createConvolver(); rev.buffer = reverb();
      const rg = ctx.createGain(); rg.gain.value = 0.5;
      carrier.connect(g); g.connect(master);
      g.connect(rg); rg.connect(rev); rev.connect(master);
      carrier.start(t0); carrier.stop(t0 + 1.8);
      mod.start(t0); mod.stop(t0 + 1.8);
      return [carrier, mod];
    },
  };

  function isActive(id) { return active.has(id); }
  function stopPad(id, fadeMs) {
    const entry = active.get(id);
    if (!entry) return false;
    const fade = fadeMs == null ? 300 : fadeMs;
    try {
      const now = ctx.currentTime;
      entry.gain.gain.cancelScheduledValues(now);
      entry.gain.gain.setValueAtTime(entry.gain.gain.value, now);
      if (fade > 0) entry.gain.gain.exponentialRampToValueAtTime(0.0001, now + fade / 1000);
      else entry.gain.gain.setValueAtTime(0.0001, now);
    } catch (e) { /* noop */ }
    const stopAt = (ctx ? ctx.currentTime : 0) + fade / 1000 + 0.02;
    entry.sources.forEach(function (s) { try { s.stop(stopAt); } catch (e) { /* noop */ } });
    if (entry.el) entry.el.classList.remove('playing');
    active.delete(id);
    return true;
  }
  function stopAll(fadeMs) {
    Array.from(active.keys()).forEach(function (id) { stopPad(id, fadeMs); });
  }

  function play(pad, el, handlers) {
    ensure();
    const h = handlers || {};
    if (active.has(pad.id)) { stopPad(pad.id); return false; }
    const gain = ctx.createGain();
    gain.gain.value = (pad.gain == null ? 1 : pad.gain);
    gain.connect(master);
    if (pad.kind === 'builtin' && SYNTHS[pad.preset]) {
      let sources = [];
      try { sources = SYNTHS[pad.preset](ctx.currentTime + 0.01) || []; }
      catch (e) { console.error(e); return false; }
      if (el) el.classList.add('playing');
      active.set(pad.id, { sources: sources, gain: gain, el: el, h: h });
      const onEnd = function () {
        const entry = active.get(pad.id);
        if (!entry) return;
        if (!entry.sources.some(function (s) { return s.playbackState === 'playing'; })) {
          if (el) el.classList.remove('playing');
          active.delete(pad.id);
          if (h.onEnd) h.onEnd();
        }
      };
      sources.forEach(function (s) { s.onended = onEnd; });
      return true;
    }
    if (pad.buffer) { playBuffer(pad, el, gain, h); return true; }
    return false;
  }

  function playBuffer(pad, el, gain, h) {
    ctx.decodeAudioData(pad.buffer.slice(0)).then(function (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(gain);
      const rate = pad.rate || 1;
      try { src.playbackRate.value = rate; } catch (e) { /* noop */ }
      const tr = pad.trim;
      const start = tr && tr.start ? tr.start : 0;
      const end = tr && tr.end ? tr.end : buf.duration;
      const len = Math.max(0.02, (end - start));
      if (el) el.classList.add('playing');
      active.set(pad.id, { sources: [src], gain: gain, el: el, h: h });
      src.onended = function () {
        if (active.get(pad.id) && active.get(pad.id).sources[0] === src) {
          if (el) el.classList.remove('playing');
          active.delete(pad.id);
          if (h.onEnd) h.onEnd();
        }
      };
      src.start(0, start, len);
      if (h.onStart) h.onStart();
    }).catch(function (e) {
      console.error('decode failed', e);
      if (h.onError) h.onError();
    });
  }

  let micStream = null;
  let chain = null;
  let micAnalyser = null;

  function buildChain(src, cfg) {
    const input = ctx.createGain();
    input.gain.value = cfg.gain;
    src.connect(input);
    const gainNode = ctx.createGain();
    gainNode.gain.value = 1;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = cfg.toneVal || 12000;
    const delay = ctx.createDelay(0.08); delay.delayTime.value = 0.02;
    const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 4;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 0;
    lfo.connect(lfoGain); lfoGain.connect(delay.delayTime);
    const dry = ctx.createGain(); dry.gain.value = 1;
    const wet = ctx.createGain(); wet.gain.value = 0;
    input.connect(tone); tone.connect(gainNode); tone.connect(delay);
    delay.connect(wet); wet.connect(gainNode); gainNode.connect(dry);
    const dist = makeShaper(0); dist.connect(gainNode); tone.connect(dist);
    const echoDelay = ctx.createDelay(1.0); echoDelay.delayTime.value = 0.28;
    const echoFb = ctx.createGain(); echoFb.gain.value = 0;
    const echoMix = ctx.createGain(); echoMix.gain.value = 0;
    dry.connect(echoDelay); echoDelay.connect(echoFb); echoFb.connect(echoDelay);
    echoDelay.connect(echoMix); echoMix.connect(dry);
    const rev = ctx.createConvolver(); rev.buffer = reverb();
    const revMix = ctx.createGain(); revMix.gain.value = 0;
    dry.connect(rev); rev.connect(revMix); revMix.connect(dry);
    const out = ctx.createGain(); out.gain.value = cfg.monitor ? 0.9 : 0;
    dry.connect(out);
    out.connect(ctx.destination);
    micAnalyser = ctx.createAnalyser(); micAnalyser.fftSize = 512;
    out.connect(micAnalyser);
    lfo.start();
    chain = {
      input: input, gainNode: gainNode, tone: tone, delay: delay, lfo: lfo, lfoGain: lfoGain,
      wet: wet, dist: dist, echoDelay: echoDelay, echoFb: echoFb, echoMix: echoMix,
      revMix: revMix, out: out, lfoNode: lfo,
    };
    return chain;
  }

  function applyVoice(cfg) {
    if (!chain) return;
    chain.input.gain.value = cfg.gain;
    chain.tone.frequency.value = cfg.toneVal || 12000;
    const depth = Math.abs(cfg.pitch) * 0.0009;
    chain.lfoGain.gain.value = depth;
    chain.wet.gain.value = depth > 0 ? 0.6 : 0;
    chain.lfo.frequency.value = 4 + Math.abs(cfg.pitch) * 0.3;
    const echoAmt = cfg.echo / 100;
    chain.echoMix.gain.value = echoAmt * 0.6;
    chain.echoFb.gain.value = echoAmt * 0.55;
    chain.revMix.gain.value = (cfg.reverb / 100) * 0.7;
    chain.dist.curve = makeCurve(cfg.distortion);
    chain.out.gain.value = cfg.monitor ? 0.9 : 0;
  }

  function listMics() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return Promise.resolve([]);
    return navigator.mediaDevices.enumerateDevices().then(function (d) {
      return d.filter(function (x) { return x.kind === 'audioinput'; });
    });
  }

  function startMic(cfg) {
    ensure();
    const constraints = { audio: cfg.deviceId ? { deviceId: { exact: cfg.deviceId } } : true, video: false };
    return navigator.mediaDevices.getUserMedia(constraints).then(function (stream) {
      micStream = stream;
      const src = ctx.createMediaStreamSource(stream);
      buildChain(src, cfg);
      applyVoice(cfg);
      return true;
    }).catch(function (e) {
      return { error: (e && e.name) || 'Error' };
    });
  }

  function stopMic() {
    if (micStream) { micStream.getTracks().forEach(function (t) { t.stop(); }); micStream = null; }
    if (chain) {
      try { chain.lfoNode.stop(); } catch (e) { /* noop */ }
      try { chain.out.disconnect(); } catch (e) { /* noop */ }
      chain = null;
    }
  }

  function getMicAnalyser() { return micAnalyser; }

  return {
    BUILTINS: BUILTINS,
    makeBuiltinPad: makeBuiltinPad,
    allBuiltins: allBuiltins,
    ensure: ensure,
    setVolume: setVolume,
    setLimiter: setLimiter,
    supportsSink: supportsSink,
    setSink: setSink,
    setMonitor: setMonitor,
    isMonitor: isMonitor,
    listOutputs: listOutputs,
    getAnalyser: getAnalyser,
    getContext: getContext,
    isActive: isActive,
    play: play,
    stopPad: stopPad,
    stopAll: stopAll,
    listMics: listMics,
    startMic: startMic,
    stopMic: stopMic,
    applyVoice: applyVoice,
    getMicAnalyser: getMicAnalyser,
  };
})();