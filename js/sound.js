/*
 * Chess Wrapped - music and sound effects, all synthesized with the Web Audio API.
 * No audio files: the music is an original loop generated note by note, so there is
 * nothing to license and nothing to download.
 *
 * The music: A minor, 88 BPM, Am9 - Fmaj9 - Cmaj9 - G6/9, one chord a bar. A soft pad
 * comes in first, then a plucked arpeggio with an echo, then bass and a light kick,
 * then hats. Every 32 bars the drums drop out for four bars.
 *
 * Browsers only allow sound after a tap or key press, so nothing plays until unlock()
 * runs inside one. The choice to mute is remembered on this device.
 */
(function (root) {
  'use strict';
  const CW = root.CW = root.CW || {};
  const KEY = 'cw-sound';
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);

  const PROG = [
    { bass: 45, pad: [60, 64, 67, 71] }, // Am9
    { bass: 41, pad: [57, 60, 64, 67] }, // Fmaj9
    { bass: 48, pad: [55, 59, 62, 64] }, // Cmaj9
    { bass: 43, pad: [59, 62, 64, 69] }  // G6/9
  ];
  const BPM = 88;
  const STEP = 60 / BPM / 2; // an eighth note
  const ARPS = [[0, 2, 1, 3, 2, 1, 3, 2], [0, 1, 2, 3, 2, 3, 1, 2], [3, 2, 1, 0, 1, 2, 3, 1]];
  const MUSIC_VOL = 0.5;

  function impulse(ctx, seconds, decay) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  function Engine(ctx) {
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.25;
    comp.connect(ctx.destination);
    this.master = ctx.createGain(); this.master.gain.value = 0.9; this.master.connect(comp);
    this.music = ctx.createGain(); this.music.gain.value = 0; this.music.connect(this.master);
    this.sfx = ctx.createGain(); this.sfx.gain.value = 0.8; this.sfx.connect(this.master);
    // shared reverb
    this.verb = ctx.createConvolver(); this.verb.buffer = impulse(ctx, 2.6, 2.4);
    const wet = ctx.createGain(); wet.gain.value = 0.3;
    this.verb.connect(wet); wet.connect(this.master);
    this.musicVerb = ctx.createGain(); this.musicVerb.gain.value = 1; this.musicVerb.connect(this.verb);
    this.musicVerbMix = ctx.createGain(); this.musicVerbMix.gain.value = 0; this.musicVerbMix.connect(this.musicVerb);
    // the arpeggio's echo: a dotted eighth, darkened on each repeat
    this.delay = ctx.createDelay(1); this.delay.delayTime.value = STEP * 1.5;
    const fb = ctx.createGain(); fb.gain.value = 0.32;
    const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 2400;
    this.delay.connect(tone); tone.connect(fb); fb.connect(this.delay);
    tone.connect(this.music); tone.connect(this.musicVerbMix);
    // one second of white noise for clicks, hats and swooshes
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = this.noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.playing = false;
    this.token = 0;
  }
  const E = Engine.prototype;

  E.env = function (g, t, peak, attack, hold, release) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    if (hold > 0) g.gain.setValueAtTime(peak, t + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
    return t + attack + hold + release + 0.05;
  };
  E.osc = function (type, freq, t, end, dest, detune) {
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (detune) o.detune.setValueAtTime(detune, t);
    o.connect(dest); o.start(t); o.stop(end);
    return o;
  };
  E.noiseHit = function (t, filterType, freq, q, peak, decay, dest) {
    const src = this.ctx.createBufferSource(); src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter(); f.type = filterType; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    const g = this.ctx.createGain();
    src.connect(f); f.connect(g); g.connect(dest || this.sfx);
    const end = this.env(g, t, peak, 0.002, 0, decay);
    src.start(t, Math.random() * 0.5); src.stop(end);
    return { f: f, g: g };
  };

  /* ---------- music ---------- */
  E.pad = function (chord, t, dur) {
    const ctx = this.ctx;
    chord.pad.forEach(m => {
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.6;
      f.frequency.setValueAtTime(700, t); f.frequency.linearRampToValueAtTime(1350, t + dur * 0.55); f.frequency.linearRampToValueAtTime(850, t + dur + 0.9);
      const g = ctx.createGain();
      f.connect(g); g.connect(this.music); g.connect(this.musicVerbMix);
      const end = this.env(g, t, 0.034, 0.7, dur - 0.7, 1.4);
      this.osc('sawtooth', hz(m), t, end, f, -7);
      this.osc('sawtooth', hz(m), t, end, f, 7);
    });
  };
  E.pluck = function (m, t, vel) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.connect(this.music); g.connect(this.delay); g.connect(this.musicVerbMix);
    const end = this.env(g, t, 0.055 * vel, 0.004, 0, 0.42);
    this.osc('triangle', hz(m), t, end, g);
    const g2 = ctx.createGain(); g2.gain.value = 0.25; g2.connect(g);
    this.osc('sine', hz(m) * 2, t, end, g2);
  };
  E.bass = function (m, t, dur) {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
    const g = ctx.createGain();
    f.connect(g); g.connect(this.music);
    const end = this.env(g, t, 0.085, 0.02, dur - 0.25, 0.3);
    this.osc('sine', hz(m), t, end, f);
    const g2 = ctx.createGain(); g2.gain.value = 0.18; g2.connect(f);
    this.osc('triangle', hz(m + 12), t, end, g2);
  };
  E.kick = function (t, vel) {
    const ctx = this.ctx;
    const g = ctx.createGain(); g.connect(this.music);
    const end = this.env(g, t, 0.28 * vel, 0.003, 0, 0.28);
    const o = this.osc('sine', 140, t, end, g);
    o.frequency.exponentialRampToValueAtTime(46, t + 0.12);
  };
  E.hat = function (t, vel) { this.noiseHit(t, 'highpass', 7500, 0.7, 0.024 * vel, 0.045, this.music); };

  E.scheduleStep = function (i, t) {
    const bar = Math.floor(i / 8), s = i % 8;
    const chord = PROG[bar % 4];
    const breakdown = bar >= 32 && bar % 32 >= 28;
    if (s === 0) this.pad(chord, t, STEP * 8);
    if (bar >= 2) {
      const pat = ARPS[Math.floor(bar / 16) % ARPS.length];
      this.pluck(chord.pad[pat[s]] + 12, t, s % 2 ? 0.7 : 1);
    }
    if (bar >= 4 && (s === 0 || s === 4)) this.bass(chord.bass, t, STEP * 4);
    if (bar >= 4 && !breakdown) {
      if (s === 0 || s === 4) this.kick(t, 1);
      else if (s === 5 && bar % 2 === 1) this.kick(t, 0.45);
    }
    if (bar >= 8 && !breakdown) this.hat(t, s % 2 ? 1 : 0.35);
  };
  E.startMusic = function () {
    const ctx = this.ctx, now = ctx.currentTime;
    // coming back during a fade-out: cancel the stop and bring the volume back
    if (this.stopT) { clearTimeout(this.stopT); this.stopT = null; }
    [this.music.gain, this.musicVerbMix.gain].forEach((p, k) => { p.cancelScheduledValues(now); p.setValueAtTime(p.value, now); p.linearRampToValueAtTime(k ? 0.6 : MUSIC_VOL, now + (this.playing ? 0.6 : 1.5)); });
    if (this.playing) return;
    this.playing = true;
    const token = ++this.token;
    this.step = 0;
    this.next = now + 0.12;
    const tick = () => {
      if (token !== this.token) return;
      while (this.next < ctx.currentTime + 0.3) { this.scheduleStep(this.step, this.next); this.step++; this.next += STEP; }
    };
    tick();
    this.timer = setInterval(tick, 40);
  };
  E.stopMusic = function (fade) {
    if (!this.playing) return;
    const ctx = this.ctx, now = ctx.currentTime;
    fade = fade == null ? 1.2 : fade;
    [this.music.gain, this.musicVerbMix.gain].forEach(p => { p.cancelScheduledValues(now); p.setValueAtTime(p.value, now); p.linearRampToValueAtTime(0, now + fade); });
    clearTimeout(this.stopT);
    this.stopT = setTimeout(() => { this.stopT = null; clearInterval(this.timer); this.playing = false; this.token++; }, fade * 1000 + 60);
  };
  E.duck = function (on) {
    const now = this.ctx.currentTime, p = this.music.gain;
    if (!this.playing) return;
    p.cancelScheduledValues(now); p.setValueAtTime(p.value, now); p.linearRampToValueAtTime(on ? MUSIC_VOL * 0.3 : MUSIC_VOL, now + 0.4);
  };

  /* ---------- effects ---------- */
  E.move = function (mv) {
    const t = this.ctx.currentTime + 0.005;
    const cap = !!(mv && mv.cap);
    // a wooden click: a short bright noise burst plus a falling body tone
    this.noiseHit(t, 'bandpass', cap ? 1500 : 2300, 1.2, cap ? 0.5 : 0.36, 0.05);
    const g = this.ctx.createGain(); g.connect(this.sfx);
    const end = this.env(g, t, cap ? 0.34 : 0.26, 0.002, 0, cap ? 0.12 : 0.08);
    const o = this.osc('sine', cap ? 250 : 330, t, end, g);
    o.frequency.exponentialRampToValueAtTime(cap ? 150 : 230, t + 0.07);
    if (cap) this.noiseHit(t + 0.028, 'bandpass', 1900, 1.4, 0.18, 0.04);
    if (mv && mv.check && !mv.mate) {
      const p = this.ctx.createGain(); p.connect(this.sfx); p.connect(this.verb);
      this.osc('sine', hz(88), t + 0.03, this.env(p, t + 0.03, 0.045, 0.004, 0, 0.3), p);
    }
    if (mv && mv.mate) this.chime(t + 0.09);
  };
  E.bell = function (m, t, peak, decay) {
    [[1, 1], [2.76, 0.32], [5.4, 0.1]].forEach(([ratio, amp]) => {
      const g = this.ctx.createGain(); g.connect(this.sfx); g.connect(this.verb);
      this.osc('sine', hz(m) * ratio, t, this.env(g, t, peak * amp, 0.003, 0, decay / ratio), g);
    });
  };
  E.chime = function (t) {
    t = t || this.ctx.currentTime + 0.01;
    [81, 84, 88, 93].forEach((m, k) => this.bell(m, t + k * 0.07, 0.07, 2.2));
  };
  E.swipe = function () {
    const t = this.ctx.currentTime + 0.005;
    const h = this.noiseHit(t, 'bandpass', 900, 1.1, 0.05, 0.2);
    h.f.frequency.exponentialRampToValueAtTime(3400, t + 0.18);
  };
  E.reveal = function () {
    const t = this.ctx.currentTime + 0.02;
    [76, 81, 84].forEach((m, k) => {
      const g = this.ctx.createGain(); g.connect(this.sfx); g.connect(this.verb);
      this.osc('triangle', hz(m), t + k * 0.075, this.env(g, t + k * 0.075, 0.035, 0.004, 0, 0.6), g);
    });
  };
  E.finale = function () {
    const t = this.ctx.currentTime + 0.02;
    [45, 57, 64, 71, 76].forEach(m => {
      const g = this.ctx.createGain(); g.connect(this.sfx); g.connect(this.verb);
      const end = this.env(g, t, m < 50 ? 0.09 : 0.03, 0.9, 1.2, 2.4);
      this.osc(m < 50 ? 'sine' : 'triangle', hz(m), t, end, g, m < 50 ? 0 : -5);
      if (m >= 50) this.osc('triangle', hz(m), t, end, g, 5);
    });
    this.chime(t + 0.25);
  };

  /* ---------- the page-facing switch ---------- */
  let ctx = null, eng = null, wantMusic = false;
  const stored = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  let on = stored() !== 'off';
  const live = () => on && eng && ctx.state === 'running';
  const listeners = [];

  const api = {
    supported: !!(root.AudioContext || root.webkitAudioContext),
    enabled: () => on,
    setEnabled(v) {
      on = !!v;
      try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) { /* private mode */ }
      if (!on && eng) eng.stopMusic(0.3);
      if (on) { api.unlock(); if (wantMusic && eng) eng.startMusic(); }
      listeners.forEach(f => f(on));
    },
    onChange(f) { listeners.push(f); },
    // call from inside a tap, click or key press
    unlock() {
      if (!api.supported || !on) return;
      try {
        if (!ctx) { ctx = new (root.AudioContext || root.webkitAudioContext)(); eng = new Engine(ctx); }
        const go = () => { if (wantMusic && on && !document.hidden) eng.startMusic(); };
        if (ctx.state === 'suspended') ctx.resume().then(go, () => {}); else go();
      } catch (e) { /* no sound, no problem */ }
    },
    music(play) {
      wantMusic = !!play;
      if (!eng) return;
      if (play && on && ctx.state === 'running') eng.startMusic();
      else if (!play) eng.stopMusic();
    },
    duck(v) { if (live()) eng.duck(v); },
    move(mv) { if (live()) eng.move(mv); },
    chime() { if (live()) eng.chime(); },
    swipe() { if (live()) eng.swipe(); },
    reveal() { if (live()) eng.reveal(); },
    finale() { if (live()) eng.finale(); },
    // for tests and the curious: is the audio running, and is music playing?
    status: () => ({ enabled: on, context: ctx ? ctx.state : 'none', music: !!(eng && eng.playing) }),
    Engine: Engine,
    STEP: STEP
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (document.hidden) ctx.suspend().catch(() => {});
      else if (on) ctx.resume().catch(() => {});
    });
  }
  CW.sound = api;
})(typeof window !== 'undefined' ? window : globalThis);
