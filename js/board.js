/*
 * Chess Wrapped - boards: static positions, an animated game player, a heat map
 * over the 64 squares, and a canvas renderer used for GIFs and the share image.
 * Positions come from js/replay.js (64-character strings, a1 first); pieces
 * from js/pieces.js.
 */
(function (root) {
  'use strict';
  const CW = root.CW = root.CW || {};
  const NS = 'http://www.w3.org/2000/svg';
  const THEME = { light: '#e1e5ea', dark: '#8593a5', last: 'rgba(250, 204, 21, 0.42)', check: '#ef4444', arrow: 'rgba(16, 185, 129, 0.85)', arrowBad: 'rgba(239, 68, 68, 0.85)' };
  const FILES = 'abcdefgh';
  const START = 'RNBQKBNRPPPPPPPP' + '.'.repeat(32) + 'pppppppprnbqkbnr';

  function el(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs || {}) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function h(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  const sqName = s => FILES[s & 7] + ((s >> 3) + 1);
  const sqIndex = name => (name.charCodeAt(1) - 49) * 8 + (name.charCodeAt(0) - 97);
  const xy = (s, flip) => (flip ? { x: 7 - (s & 7), y: s >> 3 } : { x: s & 7, y: 7 - (s >> 3) });

  // "e4 Nf6 Nc3" or ['e4', ...] -> replay with positions; cached per move string
  const cache = new Map();
  function line(moves) {
    const list = Array.isArray(moves) ? moves : String(moves || '').trim().split(/\s+/).filter(Boolean);
    const key = list.join(' ');
    if (cache.has(key)) return cache.get(key);
    const r = CW.replay(list, { track: true });
    const out = r.ok ? r : Object.assign(CW.replay(list.slice(0, r.plies), { track: true }), { partial: true });
    if (cache.size > 200) cache.clear();
    cache.set(key, out);
    return out;
  }
  // "1.e4 Nf6 2.Nc3 d6" from a SAN list
  function moveText(moves, from) {
    from = from || 0;
    return moves.slice(from).map((m, i) => { const p = from + i; return p % 2 === 0 ? (p / 2 + 1) + '.' + m : (i === 0 ? Math.ceil(p / 2) + '...' + m : m); }).join(' ');
  }
  function plyLabel(moves, p) { // p = number of plies played
    if (!p) return 'Start';
    const m = moves[p - 1];
    return Math.ceil(p / 2) + (p % 2 ? '.' : '...') + m;
  }

  /* ---------------- the DOM board ---------------- */
  function Board(container, opts) {
    opts = opts || {};
    this.flip = !!opts.flip;
    const wrap = h('div', 'cwb' + (opts.small ? ' cwb-sm' : ''));
    wrap.setAttribute('role', 'img');
    this.wrap = wrap;
    const sq = el('svg', { viewBox: '0 0 8 8', class: 'cwb-sq', 'aria-hidden': 'true' }, wrap);
    for (let s = 0; s < 64; s++) {
      const p = xy(s, this.flip);
      el('rect', { x: p.x, y: p.y, width: 1, height: 1, fill: ((s & 7) + (s >> 3)) % 2 ? THEME.light : THEME.dark }, sq);
    }
    this.marks = el('g', {}, sq);
    if (opts.coords !== false) {
      for (let i = 0; i < 8; i++) {
        const fileSq = this.flip ? 63 - i : i;                     // bottom row, left to right
        const rankSq = this.flip ? 7 + i * 8 : (7 - i) * 8;          // left column, top to bottom
        const fp = xy(fileSq, this.flip), rp = xy(rankSq, this.flip);
        const fl = ((fileSq & 7) + (fileSq >> 3)) % 2, rl = ((rankSq & 7) + (rankSq >> 3)) % 2;
        const t1 = el('text', { x: fp.x + 0.94, y: 7.93, 'text-anchor': 'end', class: 'cwb-coord', fill: fl ? THEME.dark : THEME.light }, sq);
        t1.textContent = FILES[fileSq & 7];
        const t2 = el('text', { x: 0.05, y: rp.y + 0.24, class: 'cwb-coord', fill: rl ? THEME.dark : THEME.light }, sq);
        t2.textContent = String((rankSq >> 3) + 1);
      }
    }
    this.pcs = h('div', 'cwb-pcs');
    wrap.appendChild(this.pcs);
    this.ov = el('svg', { viewBox: '0 0 8 8', class: 'cwb-ov', 'aria-hidden': 'true' }, wrap);
    this.els = new Array(64).fill(null);
    this.snap = null;
    container.appendChild(wrap);
  }
  Board.prototype.place = function (node, s) {
    const p = xy(s, this.flip);
    node.style.transform = 'translate(' + p.x * 100 + '%,' + p.y * 100 + '%)';
  };
  Board.prototype.piece = function (ch, s) {
    const d = h('div', 'cwb-pc');
    d.style.backgroundImage = 'url("' + CW.pieceUrl(ch) + '")';
    d._ch = ch;
    this.place(d, s);
    this.pcs.appendChild(d);
    return d;
  };
  Board.prototype.set = function (snap) {
    this.pcs.textContent = '';
    this.els.fill(null);
    for (let s = 0; s < 64; s++) if (snap[s] !== '.') this.els[s] = this.piece(snap[s], s);
    this.snap = snap;
  };
  // Slide one move. Falls back to a redraw if the board is not where we think.
  Board.prototype.move = function (mv, snapAfter, ms) {
    const node = this.els[mv.from];
    if (!node || !this.snap) { this.set(snapAfter); return; }
    this.pcs.style.setProperty('--slide', ms + 'ms');
    if (mv.capSq >= 0 && this.els[mv.capSq]) {
      const gone = this.els[mv.capSq];
      this.els[mv.capSq] = null;
      gone.classList.add('cwb-gone');
      setTimeout(() => gone.remove(), ms);
    }
    this.els[mv.from] = null;
    this.els[mv.to] = node;
    this.place(node, mv.to);
    if (mv.rook) {
      const r = this.els[mv.rook[0]];
      if (r) { this.els[mv.rook[0]] = null; this.els[mv.rook[1]] = r; this.place(r, mv.rook[1]); }
    }
    if (mv.promo) setTimeout(() => { node.style.backgroundImage = 'url("' + CW.pieceUrl(mv.promo) + '")'; }, ms);
    this.snap = snapAfter;
  };
  Board.prototype.highlight = function (list) { // [{ sq, kind: 'last' | 'check' | 'mark' }]
    this.marks.textContent = '';
    (list || []).forEach(m => {
      const p = xy(m.sq, this.flip);
      if (m.kind === 'check') {
        el('rect', { x: p.x, y: p.y, width: 1, height: 1, fill: 'url(#cwb-check)' }, this.marks);
      } else {
        el('rect', { x: p.x, y: p.y, width: 1, height: 1, fill: m.color || THEME.last }, this.marks);
      }
    });
  };
  Board.prototype.arrows = function (list) { // [{ from, to, bad }]
    this.ov.textContent = '';
    (list || []).forEach(a => {
      const f = xy(typeof a.from === 'string' ? sqIndex(a.from) : a.from, this.flip);
      const t = xy(typeof a.to === 'string' ? sqIndex(a.to) : a.to, this.flip);
      const x1 = f.x + 0.5, y1 = f.y + 0.5, x2 = t.x + 0.5, y2 = t.y + 0.5;
      const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
      const w = 0.09, hw = 0.24, hl = 0.42, tip = len - 0.12;
      const P = (d, s) => (x1 + ux * d - uy * s).toFixed(3) + ' ' + (y1 + uy * d + ux * s).toFixed(3);
      el('path', {
        d: 'M' + P(0.18, w) + 'L' + P(tip - hl, w) + 'L' + P(tip - hl, hw) + 'L' + P(tip, 0) + 'L' + P(tip - hl, -hw) + 'L' + P(tip - hl, -w) + 'L' + P(0.18, -w) + 'Z',
        fill: a.bad ? THEME.arrowBad : THEME.arrow
      }, this.ov);
    });
  };
  function ensureDefs() {
    if (document.getElementById('cwb-defs')) return;
    const svg = el('svg', { id: 'cwb-defs', width: 0, height: 0, 'aria-hidden': 'true' });
    svg.style.position = 'absolute';
    const defs = el('defs', {}, svg);
    const g = el('radialGradient', { id: 'cwb-check', cx: 0.5, cy: 0.5, r: 0.5 }, defs);
    el('stop', { offset: '0', 'stop-color': THEME.check, 'stop-opacity': 0.95 }, g);
    el('stop', { offset: '0.55', 'stop-color': THEME.check, 'stop-opacity': 0.55 }, g);
    el('stop', { offset: '1', 'stop-color': THEME.check, 'stop-opacity': 0 }, g);
    document.body.appendChild(svg);
  }
  function kingInCheck(snap, whiteToMove) { return snap.indexOf(whiteToMove ? 'K' : 'k'); }

  // A still position: { moves, ply (default: all), flip, arrows, marks, label }
  function still(container, o) {
    ensureDefs();
    const r = line(o.moves || []);
    const ply = o.ply == null ? r.plies : Math.min(o.ply, r.plies);
    const b = new Board(container, { flip: o.flip, small: o.small, coords: o.coords });
    b.set(r.snaps[ply]);
    const marks = [];
    if (ply && o.last !== false) { const mv = r.moves[ply - 1]; marks.push({ sq: mv.from, kind: 'last' }, { sq: mv.to, kind: 'last' }); if (mv.check) marks.push({ sq: kingInCheck(r.snaps[ply], ply % 2 === 0), kind: 'check' }); }
    (o.marks || []).forEach(m => marks.push(m));
    b.highlight(marks);
    if (o.arrows) b.arrows(o.arrows);
    b.wrap.setAttribute('aria-label', o.label || ('Position after ' + (moveText(r.moves.map(m => m.san).slice(0, ply)) || 'the start')));
    return b;
  }

  /* ---------------- the game player ---------------- */
  // game: { moves (SAN list), color, ... }. opts: { autoplay, speed (ms per move or 'auto'),
  //   totalMs (for 'auto'), from (first ply to show), controls, gif: meta for the GIF button, onEnd,
  //   sound: false to keep it silent (the landing board) }
  function player(container, game, opts) {
    ensureDefs();
    opts = opts || {};
    const r = line(game.moves);
    const n = r.plies;
    const sans = r.moves.map(m => m.san);
    const box = h('div', 'cwb-player interactive');
    container.appendChild(box);
    const b = new Board(box, { flip: game.color === 'black', coords: opts.coords });
    b.wrap.tabIndex = 0;
    const per = opts.speed && opts.speed !== 'auto' ? opts.speed : Math.max(90, Math.min(700, (opts.totalMs || 9000) / Math.max(1, n - (opts.from || 0))));
    let ply = Math.min(n, opts.at != null ? opts.at : opts.from || 0), timer = null, playing = false;

    const bar = h('div', 'cwb-bar');
    const label = h('span', 'cwb-move');
    const btn = (txt, aria, fn) => { const x = h('button', 'cwb-btn', txt); x.type = 'button'; x.setAttribute('aria-label', aria); x.addEventListener('click', ev => { ev.stopPropagation(); fn(); }); return x; };
    const playBtn = btn('', 'Play', () => (playing ? pause() : play()));
    const range = h('input', 'cwb-range');
    range.type = 'range'; range.min = 0; range.max = n; range.value = ply;
    range.setAttribute('aria-label', 'Move');
    range.addEventListener('input', () => { pause(); show(+range.value, false); });
    range.addEventListener('pointerdown', ev => ev.stopPropagation());
    const ctrls = h('div', 'cwb-ctrls');
    if (opts.controls !== 'min') ctrls.appendChild(btn('⏮︎', 'First move', () => { pause(); show(0, false); }));
    ctrls.appendChild(btn('‹', 'Back one move', () => { pause(); show(ply - 1, false); }));
    ctrls.appendChild(playBtn);
    ctrls.appendChild(btn('›', 'Forward one move', () => { pause(); show(ply + 1, true); }));
    if (opts.controls !== 'min') ctrls.appendChild(btn('⏭︎', 'Last move', () => { pause(); show(n, false); }));
    bar.appendChild(label);
    bar.appendChild(ctrls);
    if (opts.controls !== false) { box.appendChild(range); box.appendChild(bar); }
    if (opts.gif) {
      const g = btn('Save GIF', 'Save this game as an animated GIF', () => saveGif(game, opts.gif, g));
      g.classList.add('cwb-gif');
      ctrls.appendChild(g);
    }

    function marks(p) {
      const m = [];
      if (p) {
        const mv = r.moves[p - 1];
        m.push({ sq: mv.from, kind: 'last' }, { sq: mv.to, kind: 'last' });
        if (mv.check) m.push({ sq: kingInCheck(r.snaps[p], p % 2 === 0), kind: 'check' });
      }
      return m;
    }
    function show(p, animate) {
      p = Math.max(0, Math.min(n, p));
      if (animate && p === ply + 1) {
        b.move(r.moves[p - 1], r.snaps[p], Math.min(220, per * 0.6));
        if (opts.sound !== false && CW.sound) CW.sound.move(r.moves[p - 1]);
      } else b.set(r.snaps[p]);
      ply = p;
      b.highlight(marks(p));
      label.textContent = plyLabel(sans, p);
      label.title = p === n && game.result ? plyLabel(sans, p) + ' · ' + resultText(game) : '';
      range.value = p;
      b.wrap.setAttribute('aria-label', 'Board after ' + plyLabel(sans, p));
    }
    function step() {
      if (ply >= n) { pause(); if (opts.onEnd) opts.onEnd(); return; }
      show(ply + 1, true);
      timer = setTimeout(step, ply >= n ? 0 : per);
    }
    function play() { if (ply >= n) show(opts.from || 0, false); playing = true; playBtn.textContent = '❚❚'; playBtn.setAttribute('aria-label', 'Pause'); clearTimeout(timer); timer = setTimeout(step, per); }
    function pause() { playing = false; clearTimeout(timer); playBtn.textContent = '▶︎'; playBtn.setAttribute('aria-label', 'Play'); }
    b.wrap.addEventListener('click', ev => { ev.stopPropagation(); playing ? pause() : play(); });
    b.wrap.addEventListener('keydown', ev => {
      if (ev.key === 'ArrowRight') { ev.preventDefault(); ev.stopPropagation(); pause(); show(ply + 1, true); }
      else if (ev.key === 'ArrowLeft') { ev.preventDefault(); ev.stopPropagation(); pause(); show(ply - 1, false); }
      else if (ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); playing ? pause() : play(); }
    });
    show(ply, false);
    pause();
    if (opts.autoplay) play();
    return { play, pause, show, plies: n, perMove: per, get ply() { return ply; }, node: box, stop: () => { pause(); } };
  }
  function resultText(g) {
    const how = { checkmate: 'checkmate', resign: 'resignation', timeout: 'time', abandon: 'abandonment', stalemate: 'stalemate', repetition: 'repetition', agreement: 'agreement', insufficient: 'insufficient material', '50move': '50-move rule' }[g.how] || g.how;
    return (g.result === 'win' ? 'Won' : g.result === 'loss' ? 'Lost' : 'Drawn') + (how ? ' by ' + how : '');
  }

  /* ---------------- heat map on a board ---------------- */
  // values: 64 numbers in board squares (a1 = 0). ramp: colours few -> many.
  function heat(container, values, opts) {
    opts = opts || {};
    const ramp = opts.ramp, empty = ['#1f2229', '#262a32'];
    const max = Math.max(1, ...values);
    const level = v => (v ? Math.min(ramp.length - 1, Math.floor(Math.sqrt(v / max) * ramp.length - 1e-9)) : -1);
    const wrap = h('div', 'cwb cwb-heat');
    const svg = el('svg', { viewBox: '0 0 8 8', class: 'cwb-sq', role: 'img', 'aria-label': opts.label || 'Squares' }, wrap);
    const cells = [];
    for (let s = 0; s < 64; s++) {
      const p = xy(s, false), v = values[s], lv = level(v);
      const lightSq = ((s & 7) + (s >> 3)) % 2;
      el('rect', { x: p.x + 0.04, y: p.y + 0.04, width: 0.92, height: 0.92, rx: 0.08, fill: lv < 0 ? empty[lightSq] : ramp[lv] }, svg);
      if (v && v >= max * 0.5) {
        const t = el('text', { x: p.x + 0.5, y: p.y + 0.6, 'text-anchor': 'middle', class: 'cwb-heat-n', fill: lv >= ramp.length - 2 ? '#0b0b0b' : '#ffffff' }, svg);
        t.textContent = String(v);
      }
      cells.push({ s, p, v });
    }
    for (let i = 0; i < 8; i++) {
      const t1 = el('text', { x: i + 0.5, y: 8.42, 'text-anchor': 'middle', class: 'cwb-heat-axis' }, svg); t1.textContent = FILES[i];
      const t2 = el('text', { x: -0.22, y: i + 0.6, 'text-anchor': 'middle', class: 'cwb-heat-axis' }, svg); t2.textContent = String(8 - i);
    }
    svg.setAttribute('viewBox', '-0.45 0 8.45 8.55');
    const ring = el('rect', { width: 1, height: 1, rx: 0.1, fill: 'none', stroke: '#ffffff', 'stroke-width': 0.06, visibility: 'hidden' }, svg);
    svg.addEventListener('pointermove', ev => {
      const rc = svg.getBoundingClientRect();
      const x = Math.floor((ev.clientX - rc.left) / rc.width * 8.45 - 0.45), y = Math.floor((ev.clientY - rc.top) / rc.height * 8.55);
      if (x < 0 || x > 7 || y < 0 || y > 7) { ring.setAttribute('visibility', 'hidden'); CW.charts.hideTip(); return; }
      const s = (7 - y) * 8 + x;
      ring.setAttribute('x', x); ring.setAttribute('y', y); ring.setAttribute('visibility', 'visible');
      CW.charts.showTip(ev.clientX, ev.clientY, sqName(s) + (opts.squareNote ? ' ' + opts.squareNote : ''), [{ value: String(values[s]), label: opts.unit || 'times' }]);
    });
    svg.addEventListener('pointerleave', () => { ring.setAttribute('visibility', 'hidden'); CW.charts.hideTip(); });
    container.appendChild(wrap);
    const lg = h('div', 'cw-legend cw-ramp-legend');
    lg.appendChild(document.createTextNode('Fewer'));
    [empty[0]].concat(ramp).forEach(c => { const k = h('span', 'cw-key-box'); k.style.background = c; lg.appendChild(k); });
    lg.appendChild(document.createTextNode('More'));
    container.appendChild(lg);
    return wrap;
  }

  /* ---------------- canvas: GIF frames and the share image ---------------- */
  let piecePromise = null;
  function loadPieces() {
    if (piecePromise) return piecePromise;
    const chars = 'KQRBNPkqrbnp'.split('');
    piecePromise = Promise.all(chars.map(ch => new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res([ch, img]);
      img.onerror = rej;
      img.src = CW.pieceUrl(ch);
    }))).then(list => { const m = {}; list.forEach(([ch, img]) => { m[ch] = img; }); return m; });
    return piecePromise;
  }
  // Draw a position at (x, y), size px square.
  function paint(ctx, imgs, x, y, size, snap, o) {
    o = o || {};
    const q = size / 8;
    for (let s = 0; s < 64; s++) {
      const p = xy(s, o.flip);
      ctx.fillStyle = ((s & 7) + (s >> 3)) % 2 ? THEME.light : THEME.dark;
      ctx.fillRect(x + p.x * q, y + p.y * q, q, q);
    }
    (o.last || []).forEach(s => { const p = xy(s, o.flip); ctx.fillStyle = THEME.last; ctx.fillRect(x + p.x * q, y + p.y * q, q, q); });
    if (o.check != null && o.check >= 0) {
      const p = xy(o.check, o.flip), cx = x + (p.x + 0.5) * q, cy = y + (p.y + 0.5) * q;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, q * 0.5);
      g.addColorStop(0, 'rgba(239,68,68,0.95)'); g.addColorStop(0.55, 'rgba(239,68,68,0.55)'); g.addColorStop(1, 'rgba(239,68,68,0)');
      ctx.fillStyle = g; ctx.fillRect(x + p.x * q, y + p.y * q, q, q);
    }
    if (o.coords !== false) {
      ctx.font = '600 ' + Math.round(q * 0.2) + 'px ' + (o.font || 'system-ui, sans-serif');
      for (let i = 0; i < 8; i++) {
        const fileSq = o.flip ? 63 - i : i, rankSq = o.flip ? 7 + i * 8 : (7 - i) * 8;
        ctx.fillStyle = ((fileSq & 7) + (fileSq >> 3)) % 2 ? THEME.dark : THEME.light;
        ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
        ctx.fillText(FILES[fileSq & 7], x + (i + 0.95) * q, y + size - q * 0.07);
        ctx.fillStyle = ((rankSq & 7) + (rankSq >> 3)) % 2 ? THEME.dark : THEME.light;
        ctx.textAlign = 'left'; ctx.textBaseline = 'top';
        ctx.fillText(String((rankSq >> 3) + 1), x + q * 0.06, y + i * q + q * 0.05);
      }
    }
    for (let s = 0; s < 64; s++) {
      const ch = snap[s];
      if (ch === '.') continue;
      const p = xy(s, o.flip);
      ctx.drawImage(imgs[ch], x + p.x * q, y + p.y * q, q, q);
    }
  }

  // Render a game to an animated GIF. meta: { title, subtitle, footer, font }
  async function gif(game, meta, onProgress) {
    const imgs = await loadPieces();
    const r = line(game.moves);
    const n = r.plies;
    const B = 480, top = 76, bottom = 48, W = B, H = B + top + bottom;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const font = meta.font || 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    const sans = r.moves.map(m => m.san);
    const render = i => {
      ctx.fillStyle = '#0e1014'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#f4f5f7'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.font = '700 19px ' + font; ctx.fillText(meta.title || '', 16, 32, W - 32);
      ctx.fillStyle = '#a3a9b5'; ctx.font = '500 14px ' + font; ctx.fillText(meta.subtitle || '', 16, 56, W - 32);
      const mv = i ? r.moves[i - 1] : null;
      paint(ctx, imgs, 0, top, B, r.snaps[i], {
        flip: game.color === 'black', font: font,
        last: mv ? [mv.from, mv.to] : [],
        check: mv && mv.check ? kingInCheck(r.snaps[i], i % 2 === 0) : null
      });
      ctx.fillStyle = '#f4f5f7'; ctx.font = '700 16px ' + font; ctx.textAlign = 'left';
      ctx.fillText(plyLabel(sans, i) + (i === n && game.result ? '   ' + resultText(game) : ''), 16, top + B + 30);
      ctx.fillStyle = '#7d8492'; ctx.font = '500 13px ' + font; ctx.textAlign = 'right';
      ctx.fillText(meta.footer || 'Chess Wrapped', W - 16, top + B + 30);
      return ctx.getImageData(0, 0, W, H).data;
    };
    // aim for a GIF of roughly 15-30 s whatever the game length: 0.15-0.7 s a move
    const delay = meta.delay || Math.max(15, Math.min(70, Math.round(2200 / Math.max(1, n))));
    return CW.gif.encode({
      width: W, height: H, frames: n + 1, render: render,
      delay: i => (i === 0 ? 100 : i === n ? 400 : delay),
      samples: [0, n >> 1, n],
      onProgress: onProgress
    });
  }
  async function saveGif(game, meta, button) {
    const label = button ? button.textContent : '';
    try {
      if (button) { button.disabled = true; button.textContent = 'Making GIF…'; }
      const bytes = await gif(game, meta, (d, t) => { if (button) button.textContent = 'Making GIF ' + Math.round(d / t * 100) + '%'; });
      const blob = new Blob([bytes], { type: 'image/gif' });
      const name = (meta.file || 'chess-wrapped-game') + '.gif';
      const file = typeof File !== 'undefined' ? new File([blob], name, { type: 'image/gif' }) : null;
      if (file && navigator.canShare && navigator.canShare({ files: [file] }) && /Mobi|Android/i.test(navigator.userAgent)) {
        try { await navigator.share({ files: [file], title: meta.title }); return; } catch (e) { /* fall back to a download */ }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (err) {
      console.error(err);
      alert('Could not make the GIF: ' + err.message);
    } finally {
      if (button) { button.disabled = false; button.textContent = label; }
    }
  }

  CW.board = { THEME, START, line, moveText, plyLabel, still, player, heat, loadPieces, paint, gif, saveGif, sqName, sqIndex, resultText };
})(typeof window !== 'undefined' ? window : globalThis);
