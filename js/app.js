/*
 * Chess Wrapped - the page: form, loading, the story, the full report, the share image.
 * Anything that came from an API (usernames, opponent names, openings) is set with
 * textContent, never as HTML.
 */
(function () {
  'use strict';
  const CW = window.CW;
  const C = CW.charts;
  const BD = CW.board;
  const $ = id => document.getElementById(id);

  const fmt = n => (n == null ? 'n/a' : Math.round(n).toLocaleString());
  const pct = x => (x == null ? 'n/a' : Math.round(x * 100) + '%');
  const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(Math.round(n)).toLocaleString();
  const fmtDate = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const fmtDay = k => new Date(k + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const monthName = m => CW.monthName(m);
  const plural = (n, one, many) => fmt(n) + ' ' + (Math.round(n) === 1 ? one : (many || one + 's'));
  const howWord = { checkmate: 'checkmate', resign: 'resignation', timeout: 'time', abandon: 'abandonment', agreement: 'agreement', repetition: 'repetition', stalemate: 'stalemate', insufficient: 'insufficient material', '50move': '50-move rule', 'timeout-vs-insufficient': 'timeout vs insufficient material', draw: 'agreement', other: 'other' };
  const PATTERN = { smothered: 'Smothered mate', 'back-rank': 'Back-rank mate', double: 'Double-check mate', discovered: 'Discovered mate', 'en-passant': 'En passant mate', castling: 'Mate by castling', promotion: 'Mate by promotion', pawn: 'Pawn mate', king: 'Mate by a king move' };
  const PATTERN_SHORT = { smothered: 'smothered', 'back-rank': 'back-rank', double: 'double check', discovered: 'discovered', 'en-passant': 'en passant', castling: 'by castling', promotion: 'by promotion', pawn: 'by a pawn', king: 'by a king move' };
  const PATTERN_ORDER = ['en-passant', 'castling', 'king', 'smothered', 'double', 'promotion', 'discovered', 'pawn', 'back-rank'];
  const FONT = 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

  let state = { report: null, cards: [], idx: 0, paused: false, abort: null, timer: null, current: null };

  function h(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function append(parent, ...kids) { kids.flat().forEach(k => k && parent.appendChild(typeof k === 'string' ? document.createTextNode(k) : k)); return parent; }
  // a sentence with **bold** parts, built safely from plain strings
  function rich(cls, parts) {
    const p = h('p', cls);
    parts.flat().forEach(x => { if (x == null || x === '') return; if (typeof x === 'string') p.appendChild(document.createTextNode(x)); else p.appendChild(h('b', null, x.b)); });
    return p;
  }
  const B = s => ({ b: String(s) });
  const capital = s => (s ? s[0].toUpperCase() + s.slice(1) : s);
  const duration = min => (min >= 90 ? (min / 60).toFixed(1) + ' hours' : Math.round(min) + ' minutes');
  const siteName = s => (s === 'lichess' ? 'Lichess' : 'Chess.com');
  const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const moveCount = g => Math.ceil((g.san ? g.san.length : 0) / 2);

  function show(view) {
    ['start', 'load', 'error', 'story', 'report'].forEach(v => { $('view-' + v).hidden = v !== view; });
    C.hideTip();
    if (CW.sound) CW.sound.music(view === 'story');
    if (view !== 'start' && state.hero) state.hero.stop();
    if (view === 'start' && state.hero) state.hero.restart();
    window.scrollTo(0, 0);
  }

  /* ---------------- start ---------------- */
  // The Opera Game, Paris 1858 (Morphy vs the Duke of Brunswick and Count Isouard).
  const OPERA = 'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#'.split(' ');
  function initStart() {
    const knight = 'url("' + CW.pieceUrl('N') + '")';
    document.querySelectorAll('.brand-mark i, .load-mark').forEach(n => { n.style.backgroundImage = knight; });
    const icon = document.querySelector('link[rel=icon]');
    if (icon) icon.href = CW.pieceUrl('N');
    const sel = $('f-year');
    const now = new Date();
    const def = now.getMonth() >= 9 ? now.getFullYear() : now.getFullYear() - 1;
    for (let y = now.getFullYear(); y >= 2008; y--) {
      const o = h('option', null, String(y));
      o.value = y;
      if (y === def) o.selected = true;
      sel.appendChild(o);
    }
    const gh = /^([\w-]+)\.github\.io$/i.exec(location.hostname);
    if (gh) {
      const repo = location.pathname.split('/').filter(Boolean)[0];
      const a = $('repo-link');
      a.href = 'https://github.com/' + gh[1] + (repo ? '/' + repo : '');
      a.hidden = false;
    }
    $('start-form').addEventListener('submit', ev => {
      ev.preventDefault();
      const f = new FormData(ev.target);
      const user = String(f.get('user') || '').trim();
      if (!/^[A-Za-z0-9_-]{2,40}$/.test(user)) { alert('Usernames are letters, numbers, - and _ only.'); return; }
      run(f.get('site'), user, +f.get('year'));
    });
    $('load-cancel').addEventListener('click', () => { if (state.abort) state.abort.abort(); show('start'); });
    $('error-back').addEventListener('click', () => show('start'));
    // the landing board: a famous game on a loop
    const art = $('start-board');
    if (art) {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      let again = null;
      const p = BD.player(art, { moves: OPERA, color: 'white', result: 'win', how: 'checkmate' }, {
        controls: false, speed: 900, at: reduce ? OPERA.length : 0, autoplay: !reduce, sound: false,
        onEnd: () => { again = setTimeout(() => { p.show(0, false); p.play(); }, 3500); }
      });
      state.hero = { stop: () => { clearTimeout(again); p.pause(); }, restart: () => { if (!reduce) { clearTimeout(again); p.play(); } } };
    }
  }

  /* ---------------- fetch + analyse ---------------- */
  async function run(site, user, year) {
    show('load');
    setProgress(0.02, 'Starting');
    $('load-title').textContent = 'Wrapping ' + user + "'s " + year;
    state.abort = new AbortController();
    try {
      const fetched = await CW.sources[site].fetchYear(user, year, { signal: state.abort.signal, onProgress: onProgress });
      await crunch(fetched, year);
      const q = new URLSearchParams({ site: site, user: fetched.user, year: String(year) });
      history.replaceState(null, '', '?' + q.toString());
    } catch (err) {
      if (err.name === 'AbortError') return;
      console.error(err);
      $('error-text').textContent = err.user ? err.message : 'Something broke while reading the games: ' + err.message;
      show('error');
    }
  }
  function onProgress(p) {
    let f = null;
    if (p.stage === 'profile') f = 0.04;
    else if (p.stage === 'games' && p.total) f = 0.05 + 0.75 * (p.done / p.total);
    else if (p.stage === 'games' && p.count) f = Math.min(0.8, 0.05 + 0.75 * (1 - Math.exp(-p.count / 1500)));
    else if (p.stage === 'analyse') f = 0.8 + 0.2 * (p.done / p.total);
    setProgress(f, p.text);
  }
  function setProgress(f, text) {
    if (f != null) $('load-fill').style.width = Math.round(f * 100) + '%';
    if (text) $('load-text').textContent = text;
  }
  async function crunch(fetched, year) {
    setProgress(0.8, 'Replaying every game');
    const report = await CW.analyze(fetched, year, { onProgress: onProgress });
    state.report = report;
    // profile pictures: whatever a snapshot carries, then a live lookup (never more than a few seconds)
    state.people = Object.assign({}, (window.CW_SNAPSHOT && window.CW_SNAPSHOT.people) || {});
    state.proPeople = {};
    state.proWatch.clear();
    state.peopleWatch.clear();
    state.peopleDone = !(CW.people && navigator.onLine !== false);
    state.peopleList = [];
    if (CW.people) CW.people.cancel();
    if (CW.people && navigator.onLine !== false) {
      setProgress(0.98, 'Finding the faces across the board');
      try { await CW.people.lookup(report.site, CW.people.wanted(report), { into: state.people, budgetMs: 6000 }); } catch (e) { /* initials it is */ }
      // the famous players' pictures for the style map (their Chess.com accounts; Lichess has no pictures)
      const proNames = ((window.CW_PROS && window.CW_PROS.list) || []).filter(p => p.site === 'chesscom').map(p => p.user);
      CW.people.lookup('chesscom', proNames, { into: state.proPeople, gapMs: 350, onDone: () => state.proWatch.forEach(f => f()) }).catch(() => {});
      // then, quietly and one request at a time, where everyone else is from (for the country cards)
      const everyone = CW.people.everyone(report, 600);
      state.peopleList = everyone.filter(n => /^[a-z0-9_-]{2,40}$/i.test(n)); // the names the lookup will actually ask about
      state.peopleT0 = Date.now(); state.peopleN0 = 0;
      state.peopleN0 = lookupProgress().done;
      CW.people.lookup(report.site, everyone, {
        into: state.people, gapMs: report.site === 'lichess' ? 1000 : 350, onUpdate: peopleChanged,
        onDone: () => { state.peopleDone = true; peopleChanged(true); }
      }).catch(() => { state.peopleDone = true; peopleChanged(true); });
    }
    if (report.avatar) state.people[report.user.toLowerCase()] = Object.assign({}, state.people[report.user.toLowerCase()] || {}, { avatar: report.avatar });
    buildReport(report);
    startStory(report);
  }

  /* ---------------- building blocks ---------------- */
  function card(mood, piece) {
    const c = h('div', 'card anim ' + mood);
    if (piece) {
      const d = h('div', 'deco');
      d.setAttribute('aria-hidden', 'true');
      d.style.setProperty('--piece', 'url("' + CW.pieceUrl(piece) + '")');
      c.appendChild(d);
    }
    return c;
  }
  function onEnter(c, fn) { const prev = c._enter; c._enter = () => { if (prev) prev(); fn(); }; }
  function panel(title) {
    const p = h('div', 'panel interactive');
    if (title) p.appendChild(h('div', 'panel-title', title));
    return p;
  }
  function tile(label, value, sub, accent) {
    const t = h('div', 'tile' + (accent ? ' accent' : ''));
    append(t, h('div', 't-label', label), h('div', 't-value' + (String(value).length > 6 ? ' long' : ''), value), sub ? h('div', 't-sub', sub) : null);
    return t;
  }
  function chips(list) {
    const row = h('div', 'chips');
    list.filter(Boolean).forEach(([strong, rest]) => { const c = h('span', 'chip'); c.appendChild(h('b', null, strong)); if (rest) c.appendChild(document.createTextNode(' ' + rest)); row.appendChild(c); });
    return row;
  }
  function gameLink(g, label) {
    const a = h('a', 'game-link', (label || 'See the game on ' + siteName(g.url && g.url.indexOf('lichess') >= 0 ? 'lichess' : 'chesscom')) + ' ↗');
    a.href = g.url; a.target = '_blank'; a.rel = 'noopener';
    return a;
  }
  function countUp(node, to) {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { node.textContent = fmt(to); return; }
    if (CW.sound) CW.sound.reveal();
    const t0 = performance.now(), dur = 1100;
    const step = now => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      node.textContent = fmt(to * e);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  const asGame = g => ({ moves: g.san, color: g.color, result: g.result, how: g.how });
  const perMove = n => Math.max(90, Math.min(700, 9000 / Math.max(1, n)));
  const boardMs = (g, from) => { const n = g.san.length - (from || 0); return Math.min(24000, Math.max(8000, perMove(n) * n + 3500)); };
  function gifMeta(R, g, label) {
    const me = R.user + (g.myPre != null ? ' (' + fmt(g.myPre) + ')' : ''), them = g.opp + (g.oppPre != null ? ' (' + fmt(g.oppPre) + ')' : g.oppRating != null ? ' (' + fmt(g.oppRating) + ')' : '');
    return {
      title: g.color === 'white' ? me + ' vs ' + them : them + ' vs ' + me,
      subtitle: label + ' · ' + capital(g.timeClass) + ' ' + (g.tcLabel || '') + ' · ' + new Date(g.end).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }),
      footer: 'Chess Wrapped ' + R.year,
      file: 'chess-wrapped-' + slug(R.user) + '-' + slug(label),
      font: FONT
    };
  }
  // an autoplaying board inside a story card
  function storyBoard(c, R, g, label, opts) {
    opts = opts || {};
    const slot = h('div', 'board-slot' + (opts.small ? ' sm' : opts.mid ? ' md' : ''));
    c.appendChild(slot);
    onEnter(c, () => {
      c._player = BD.player(slot, asGame(g), Object.assign({ autoplay: true, totalMs: 9000, controls: 'min', gif: gifMeta(R, g, label) }, opts));
    });
    c._leave = () => { if (c._player) c._player.stop(); };
    return slot;
  }
  function miniBoard(parent, o) {
    const m = h('div', 'mini');
    if (o.tag) m.appendChild(h('div', 'mini-tag' + (o.tagCls ? ' ' + o.tagCls : ''), o.tag));
    BD.still(m, { moves: o.moves, flip: o.flip, small: true, arrows: o.arrows, label: o.label });
    if (o.name) m.appendChild(h('div', 'mini-name', o.name));
    if (o.sub) m.appendChild(h('div', 'mini-sub', o.sub));
    if (o.line) m.appendChild(h('div', 'mini-line', o.line));
    parent.appendChild(m);
    return m;
  }
  const lineText = moves => BD.moveText(moves || []);
  function openingSub(o) { return plural(o.games, 'game') + ' · ' + pct(o.winRate) + ' won' + (o.rating ? ' · ' + signed(o.rating) : ''); }
  function openingPick(R) {
    const all = [].concat(R.openings.white.map(o => Object.assign({ color: 'white' }, o)), R.openings.black.map(o => Object.assign({ color: 'black' }, o)))
      .filter(o => o.games >= 15 && o.line && o.line.length >= 2);
    const worst = all.filter(o => o.rating < 0).sort((a, b) => a.rating - b.rating)[0] || null;
    const best = all.filter(o => o.rating > 0).sort((a, b) => b.rating - a.rating)[0] || null;
    return { worst, best };
  }
  function featured(R) {
    const out = [], seen = new Set();
    const push = (key, label, g, sub, mood) => { if (!g || !g.san || g.san.length < 2 || seen.has(g.url)) return; seen.add(g.url); out.push({ key, label, g, sub, mood }); };
    const u = R.biggestUpset, s = R.highestScalp, cb = R.material.biggestComeback, sc = R.mates.showcase, fm = R.fun.fastestMate;
    if (u) push('upset', 'Biggest upset', u, 'Beat ' + u.opp + ', rated ' + fmt(u.gap) + ' above you (' + fmt(u.oppPre) + ' vs ' + fmt(u.myPre) + ').');
    if (s) push('scalp', 'Highest-rated win', s, 'Beat ' + s.opp + ' at ' + fmt(s.oppPre) + '.');
    if (cb) push('comeback', 'Biggest comeback', cb, 'Down ' + cb.down + ' points of material against ' + cb.opp + ', and you still won.');
    if (sc) push('mate', 'Prettiest checkmate', sc, patternTitle(sc) + ' against ' + sc.opp + ', move ' + moveCount(sc) + '.');
    if (fm) push('fastest', 'Fastest checkmate', fm, 'Mate in ' + moveCount(fm) + ' moves against ' + fm.opp + '.');
    if (R.accuracy && R.accuracy.bestWin) { const a = R.accuracy.bestWin; push('clean', 'Cleanest win', a, a.accuracy.toFixed(1) + '% accuracy against ' + a.opp + '.'); }
    if (R.fun.longestGame) { const l = R.fun.longestGame; push('longest', 'Longest game', l, moveCount(l) + ' moves against ' + l.opp + ', ' + (l.result === 'win' ? 'won' : l.result === 'loss' ? 'lost' : 'drawn') + ' by ' + howWord[l.how] + '.'); }
    if (R.fun.farthestKing) { const k = R.fun.farthestKing; push('king', 'King walk', k, 'Your king reached the ' + ordinal(k.rank) + ' rank against ' + k.opp + '.'); }
    if (R.material.worstBlown) { const w = R.material.worstBlown; push('blown', 'The one that got away', w, 'Up ' + w.up + ' points of material against ' + w.opp + ', and it ended in a ' + (w.result === 'loss' ? 'loss' : 'draw') + ' by ' + howWord[w.how] + '.'); }
    return out;
  }
  function patternTitle(g) {
    const p = (g.patterns || []).slice().sort((a, b) => PATTERN_ORDER.indexOf(a) - PATTERN_ORDER.indexOf(b))[0];
    return p ? PATTERN[p] : 'Checkmate';
  }
  function ordinal(n) { return n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th'); }

  /* ---------------- faces: profile pictures, or initials when there is none ---------------- */
  const FACE_TONES = ['#3d4b6e', '#55407a', '#713f63', '#74503a', '#3c6b5c', '#3b6070', '#5c6a3a', '#6e3f42'];
  const person = name => (state.people && name ? state.people[String(name).toLowerCase()] : null) || null;
  function initials(name) {
    const parts = String(name || '').replace(/([a-z])([A-Z])/g, '$1 $2').split(/[_\-.\s]+/).filter(p => /[A-Za-z0-9]/.test(p));
    const s = parts.length >= 2 ? parts[0][0] + parts[1][0] : String(name || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 2);
    return (s || '?').toUpperCase();
  }
  function tone(name) {
    let x = 0;
    for (const ch of String(name || '').toLowerCase()) x = (x * 31 + ch.charCodeAt(0)) >>> 0;
    return FACE_TONES[x % FACE_TONES.length];
  }
  function profileUrl(name) {
    const site = state.report && state.report.site;
    if (!name || !site) return null;
    return site === 'lichess' ? 'https://lichess.org/@/' + encodeURIComponent(name) : 'https://www.chess.com/member/' + encodeURIComponent(name);
  }
  // o: { cls, badge: false (no title badge), label: false (decorative: the name is printed beside it),
  //      link: false (not a link to the profile), tip: hover text (defaults to the name) }
  function face(name, size, o) {
    o = o || {};
    const info = o.info || person(name);
    const url = o.link === false ? null : profileUrl(name);
    const f = h(url ? 'a' : 'span', 'face' + (o.cls ? ' ' + o.cls : ''));
    if (url) { f.href = url; f.target = '_blank'; f.rel = 'noopener'; }
    const tip = o.tip || name;
    if (tip && size >= 24) f.dataset.tip = tip;
    f.style.setProperty('--fs', size + 'px');
    f.style.setProperty('--tone', tone(name));
    f.appendChild(h('span', 'face-i', initials(name)));
    if (info && info.avatar) {
      const img = h('img', 'face-img');
      img.alt = ''; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
      img.addEventListener('load', () => img.classList.add('in'));
      img.addEventListener('error', () => img.remove());
      img.src = info.avatar;
      f.appendChild(img);
    }
    if (info && info.flair && size >= 28) {
      const fl = h('img', 'face-flair');
      fl.alt = ''; fl.referrerPolicy = 'no-referrer';
      fl.addEventListener('error', () => fl.remove());
      fl.src = info.flair;
      f.appendChild(fl);
    }
    if (info && info.title && size >= 30 && o.badge !== false) f.appendChild(h('span', 'face-title', info.title));
    const who = name + (info && info.title ? ' (' + info.title + ')' : '');
    if (o.label === false) { f.setAttribute('aria-hidden', 'true'); if (url) f.tabIndex = -1; }
    else if (url) f.setAttribute('aria-label', who + ', profile on ' + siteName(state.report.site));
    else { f.setAttribute('role', 'img'); f.setAttribute('aria-label', who); }
    return f;
  }
  function faceWall(list, n, size) {
    const wall = h('div', 'face-wall');
    list.slice(0, n).forEach((o, i) => {
      const f = face(o.name, size || 44, { tip: o.name + (o.games ? ' · ' + plural(o.games, 'game') : '') });
      f.style.animationDelay = (120 + i * 40) + 'ms';
      wall.appendChild(f);
    });
    return wall;
  }
  function portrait(name, label, sub, good) {
    const p = h('div', 'portrait' + (good ? ' good' : ' bad'));
    append(p, face(name, 84), h('div', 'p-label', label), h('div', 'p-name', name), sub ? h('div', 'p-sub', sub) : null);
    return p;
  }
  function faceoff(me, them, score, sub) {
    const side = n => append(h('div', 'fo-side'), face(n, 68), h('div', 'fo-name', n));
    return append(h('div', 'faceoff'), side(me), append(h('div', 'fo-mid'), h('div', 'fo-score', score), sub ? h('div', 'fo-sub', sub) : null), side(them));
  }
  // a compact rival: face, label, name and record in one row
  function rivalChip(name, label, sub, good) {
    const p = h('div', 'pchip' + (good ? ' good' : ' bad'));
    append(p, face(name, 46, { badge: false }), append(h('div', 'pchip-t'), h('div', 'pchip-l', label), h('div', 'pchip-n', name), sub ? h('div', 'pchip-s', sub) : null));
    return p;
  }
  // rating points gained across a winning streak, win by win, and who stood in the way
  function streakClimb(s) {
    const pts = [0].concat(s.path || []);
    const gain = pts[pts.length - 1];
    const rs = (s.oppR || []).map((r, i) => ({ r: r, name: s.opps[i] })).filter(x => x.r != null);
    if (!gain && !rs.length) return null;
    const box = h('div', 'climb');
    if (gain) {
      // a staircase: one step per win, with a dot where each game landed
      const lo = Math.min(0, ...pts), hi = Math.max(0, ...pts), span = Math.max(1, hi - lo);
      const W = 360, H = 64, X = i => (i / Math.max(1, pts.length - 1)) * (W - 16) + 8, Y = v => 7 + (hi - v) / span * (H - 14);
      const svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'climb-line', 'aria-hidden': 'true' });
      let d = 'M' + X(0).toFixed(1) + ',' + Y(pts[0]).toFixed(1);
      for (let i = 1; i < pts.length; i++) d += ' H' + X(i).toFixed(1) + ' V' + Y(pts[i]).toFixed(1);
      svgEl('path', { d: d + ' V' + H + ' H' + X(0).toFixed(1) + ' Z', class: 'climb-fill' }, svg);
      svgEl('path', { d: d, class: 'climb-path' }, svg);
      pts.forEach((v, i) => { if (i) svgEl('circle', { cx: X(i).toFixed(1), cy: Y(v).toFixed(1), r: 3.6, class: 'climb-dot' }, svg); });
      append(box, append(h('div', 'climb-top'), h('span', null, 'Rating, win by win'), h('b', null, signed(gain))), svg);
    }
    if (rs.length) {
      const top = rs.slice().sort((a, b) => b.r - a.r)[0];
      const mean = Math.round(rs.reduce((t, x) => t + x.r, 0) / rs.length);
      append(box, append(h('div', 'climb-foot'),
        rich(null, ['Toughest: ', B(top.name), ' ' + fmt(top.r)]),
        rich(null, ['Average opponent ', B(fmt(mean))])));
    }
    return box;
  }
  // a headline with the opponent's face beside it
  function headFace(text, name) {
    return append(h('div', 'hl-row'), h('h2', 'headline', text), face(name, 54));
  }
  function streakFaces(names, max, ratings) {
    const g = h('div', 'streak-faces');
    names.slice(0, max).forEach((n, i) => {
      const r = ratings && ratings[i];
      const f = face(n, 54, { badge: false, tip: n + (r ? ' · ' + fmt(r) : '') });
      f.style.animationDelay = (150 + i * 70) + 'ms';
      const ok = h('span', 'face-win', '✓');
      ok.setAttribute('aria-hidden', 'true');
      f.appendChild(ok);
      g.appendChild(f);
    });
    if (names.length > max) g.appendChild(h('span', 'face-more', '+' + (names.length - max)));
    return g;
  }

  /* ---------------- countries ---------------- */
  // anything listening for more people to be looked up (the country card and report table)
  state.peopleWatch = new Set();
  state.proWatch = new Set(); // style maps, redrawn once the famous players' pictures are in
  let peopleT = null;
  function peopleChanged(now) {
    if (now === true) { clearTimeout(peopleT); peopleT = null; state.peopleWatch.forEach(f => f()); return; }
    if (peopleT) return;
    peopleT = setTimeout(() => { peopleT = null; state.peopleWatch.forEach(f => f()); }, 1200);
  }
  const REGION_NAMES = (() => { try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch (e) { return null; } })();
  // Chess.com's own codes for places without an ISO code, and Lichess's subdivision flags
  const PLACES = { XA: 'Canary Islands', XB: 'Basque Country', XC: 'Catalonia', XE: 'England', XG: 'Galicia', XK: 'Kosovo', XP: 'Palestine', XS: 'Scotland', XW: 'Wales',
    'GB-ENG': 'England', 'GB-SCT': 'Scotland', 'GB-WLS': 'Wales', 'GB-NIR': 'Northern Ireland', 'ES-CT': 'Catalonia', 'ES-EU': 'Basque Country', 'ES-GA': 'Galicia', 'ES-CN': 'Canary Islands' };
  const SUBFLAG = { XE: 'gbeng', 'GB-ENG': 'gbeng', XS: 'gbsct', 'GB-SCT': 'gbsct', XW: 'gbwls', 'GB-WLS': 'gbwls' };
  function countryName(code) {
    if (!code) return null;
    if (PLACES[code]) return PLACES[code];
    if (/^[A-Z]{2}$/.test(code) && code[0] !== 'X' && REGION_NAMES) { try { const n = REGION_NAMES.of(code); return n && n !== code ? n : null; } catch (e) { return null; } }
    return null; // "International", pirate flags and the like are not places
  }
  function flagText(code) {
    if (SUBFLAG[code]) return String.fromCodePoint(0x1F3F4, ...[...SUBFLAG[code]].map(c => 0xE0000 + c.charCodeAt(0)), 0xE007F);
    if (/^[A-Z]{2}$/.test(code) && (code[0] !== 'X' || code === 'XK')) return String.fromCodePoint(...[...code].map(c => 0x1F1E6 + c.charCodeAt(0) - 65));
    return null;
  }
  function flag(code) {
    const t = flagText(code);
    const f = h('span', 'flag' + (t ? '' : ' none'), t || (code || '?').slice(0, 2));
    f.setAttribute('aria-hidden', 'true');
    return f;
  }
  // your record against each country, from the opponents looked up so far
  function countryStats(R) {
    const by = {}, titled = [];
    let checked = 0;
    (R.oppAll || []).forEach(o => {
      const info = person(o.name);
      if (!info || !('country' in info)) return;
      checked++;
      if (info.title && o.w) titled.push({ name: o.name, title: info.title, w: o.w });
      const name = countryName(info.country);
      if (!name) return;
      const c = by[name] || (by[name] = { code: info.country, name: name, players: 0, games: 0, w: 0, d: 0, l: 0 });
      c.players++; c.games += o.games; c.w += o.w; c.d += o.d; c.l += o.l;
    });
    const list = Object.values(by).sort((a, b) => b.w - a.w || b.games - a.games);
    const sc = c => (c.w + c.d / 2) / c.games;
    const solid = list.filter(c => c.games >= 8);
    const best = solid.slice().sort((a, b) => sc(b) - sc(a) || b.games - a.games)[0] || null;
    const worst = solid.slice().sort((a, b) => sc(a) - sc(b) || b.games - a.games)[0] || null;
    const ORDER = ['GM', 'WGM', 'IM', 'WIM', 'FM', 'WFM', 'CM', 'WCM', 'NM', 'WNM', 'LM', 'BOT'];
    titled.sort((a, b) => ORDER.indexOf(a.title) - ORDER.indexOf(b.title) || b.w - a.w);
    return { list: list, beaten: list.filter(c => c.w > 0).length, best: best, worst: worst !== best ? worst : null,
      titled: titled.filter(t => t.title !== 'BOT'), checked: checked, total: (R.oppAll || []).length, done: !!state.peopleDone,
      stopped: (CW.people && CW.people.status && CW.people.status(R.site)) || null };
  }
  // how far the background country lookups have got, with a rough time left. The country
  // card and table show only this until every lookup is in, so their numbers never shift.
  function lookupProgress() {
    const list = state.peopleList || [];
    const done = list.filter(n => { const i = person(n); return i && 'country' in i; }).length;
    const left = list.length - done;
    let eta = null;
    if (left > 0) {
      const got = done - (state.peopleN0 || 0), secs = (Date.now() - (state.peopleT0 || Date.now())) / 1000;
      eta = left * (got >= 10 ? secs / got : 0.6);
    }
    return { done: done, total: list.length, frac: list.length ? done / list.length : 1, eta: eta };
  }
  const etaText = s => (s == null ? '' : s < 45 ? 'under a minute left' : 'about ' + Math.max(1, Math.round(s / 60)) + ' min left');
  function lookupMeter() {
    const fill = h('i'), text = h('div', 'lm-text'), track = append(h('div', 'lm-track'), fill);
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', 'Opponent profiles checked');
    track.setAttribute('aria-valuemin', '0');
    return {
      node: append(h('div', 'lookup-meter'), track, text),
      set: P => {
        fill.style.width = (P.frac * 100).toFixed(1) + '%';
        track.setAttribute('aria-valuemax', String(P.total));
        track.setAttribute('aria-valuenow', String(P.done));
        text.textContent = fmt(P.done) + ' of ' + fmt(P.total) + ' profiles checked' + (P.eta != null ? ' · ' + etaText(P.eta) : '');
      }
    };
  }
  // why the lookups stopped early, when they did (see CW.people.status)
  function stopWhy(S, site) {
    if (S.stopped === 'blocked') return siteName(site) + ' stopped answering (a VPN, a firewall or a bot check can cause that), so we stopped asking';
    if (S.stopped === 'busy') return siteName(site) + ' asked us to slow down, so we stopped asking';
    return null;
  }
  // the note under finished country numbers: how many profiles they rest on
  function countrySource(S, site) {
    const why = stopWhy(S, site);
    if (why && !S.checked) return why + '. Try again later, or on another connection.';
    return (S.checked >= S.total ? 'From all ' + fmt(S.total) + ' of your opponents’ profiles'
      : 'From the profiles of ' + fmt(S.checked) + ' of your ' + fmt(S.total) + ' opponents' + (S.total > 600 && !why ? ', the ones you played most' : '')) +
      (why ? '; then ' + why + '.' : '.');
  }

  /* ---------------- the style map ---------------- */
  // famous players' profiles (js/pros.js, built with tools/pros.html), placed with the same tables as you
  function placedPros(R) {
    const P = window.CW_PROS;
    if (!P || !P.list || !CW.style || !window.CW_STYLE_REF) return [];
    return P.list.map(p => {
      if (R && p.site === R.site && p.user.toLowerCase() === String(R.user).toLowerCase()) return null; // you are not your own match
      const pl = CW.style.place(CW.style.unpack(p.acc));
      return pl ? { id: p.id, name: p.name, site: p.site, user: p.user, x: pl.x, y: pl.y, games: pl.games, region: CW.style.region(pl).name,
        sub: CW.style.region(pl).name.replace(/^The /, '') + ' · ' + fmt(pl.games) + ' games in ' + (p.period || P.period || 'the sample') } : null;
    }).filter(Boolean);
  }
  const pct99 = v => Math.max(1, Math.min(99, Math.round(v)));
  // a famous player's looked-up profile (picture), when there is one
  const proInfo = p => (p.site === 'chesscom' && state.proPeople && state.proPeople[String(p.user).toLowerCase()]) || null;
  // the famous players as faces on the map: picture, else initials; `near` comes from CW.style.closest
  function mapFaces(near) {
    return near.map(p => {
      const info = proInfo(p);
      return Object.assign({}, p, { avatar: (info && info.avatar) || null, mono: initials(p.name), tone: tone(p.name),
        more: p.closer != null ? 'Closer to you than ' + pct99(p.closer * 100) + '% of players at your level' : null });
    });
  }
  function mapMe(R, SM, reg) {
    const info = person(R.user);
    return { x: SM.x, y: SM.y, label: 'You', sub: reg.name, avatar: (info && info.avatar) || null };
  }
  function axisWords(ax, hi, lo) {
    const p = Math.round(ax.pct);
    return p >= 50 ? [hi + ' than ', B(Math.min(99, p) + '%')] : [lo + ' than ', B(Math.min(99, 100 - p) + '%')];
  }
  function styleLine(SM) {
    return [].concat(axisWords(SM.wild, 'Wilder', 'Steadier'), [' and '], axisWords(SM.speed, 'faster', 'more deliberate'),
      [' of lichess players rated around ' + SM.bandLabel + '.']);
  }
  // what moves a player along each axis, in plain words (the recipe itself is AXES in js/style.js)
  const AXIS_HOW = {
    wild: {
      title: 'Steady ↔ Wild',
      short: [['Wild', 'checks, checkmates, gambits, kings castled on opposite sides.'], ['Steady', 'early queen trades, draws.']],
      long: 'Wild is sharp, forcing chess: lots of checks, wins by checkmate, gambits, and kings castled on opposite sides (where both players usually go for the other king). Steady pulls the other way: queens traded by move 25, and draws.'
    },
    speed: {
      title: 'Deep ↔ Fast',
      short: [['Fast', 'quicker time controls.'], ['Deep', 'more of your clock spent by move 10.']],
      long: 'Fast is choosing quick time controls and getting through the opening quickly. Deep is slower time controls and more of your clock spent by move 10. Only your own choices count: wins on time and time scrambles depend as much on your opponent, so they are left off.'
    }
  };
  // the slide's key: one line per axis, each end with what pulls toward it (kept whole when a line wraps)
  const axisHow = () => append(h('div', 'map-how'), ['wild', 'speed'].map(k =>
    append(h('p'), AXIS_HOW[k].short.map(([end, what], i) => [i ? ' ' : '', append(h('span'), h('b', null, end), ': ' + what)]).flat())));
  function methodNote(R) {
    const ref = window.CW_STYLE_REF, m = ref && ref.meta;
    return 'Compared with lichess players of the same time control and rating band' + (m ? ' (a sample of ' + fmt(m.games) + ' rated games from ' + m.month + ', lichess open database)' : '') +
      (R.site === 'chesscom' ? '; your Chess.com ratings are converted to lichess roughly (ChessGoals table)' : '') +
      '. Each axis averages several habits, shrunk toward the average when there are few games, so it reads "where you sit among players at your level", not how good you are.' +
      (placedPros(R).length ? ' Famous players are placed the same way from their own public online games, each against their own level. Matches are about style only and imply no endorsement or affiliation.' : '');
  }

  /* ---------------- small illustrations ---------------- */
  const SVGNS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs, parent) {
    const n = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(k => n.setAttribute(k, attrs[k]));
    if (parent) parent.appendChild(n);
    return n;
  }
  function parseTc(label) {
    const m = /^(\d+)(s?)\+(\d+)$/.exec(label || '');
    return m ? { base: m[2] ? +m[1] : +m[1] * 60, inc: +m[3] } : null;
  }
  const clockText = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  // a two-sided chess clock; the left side is running
  function chessClock(leftSecs, rightSecs, o) {
    o = o || {};
    const svg = svgEl('svg', { viewBox: '0 0 320 150', class: 'clock-art' + (o.low ? ' low' : ''), 'aria-hidden': 'true' });
    svgEl('rect', { x: 10, y: 34, width: 300, height: 106, rx: 18, class: 'clock-body' }, svg);
    svgEl('rect', { x: 62, y: 28, width: 54, height: 10, rx: 4, class: 'clock-btn' }, svg);
    svgEl('rect', { x: 204, y: 14, width: 54, height: 24, rx: 5, class: 'clock-btn up' }, svg);
    svgEl('rect', { x: 28, y: 56, width: 122, height: 64, rx: 10, class: 'clock-win on' }, svg);
    svgEl('rect', { x: 170, y: 56, width: 122, height: 64, rx: 10, class: 'clock-win' }, svg);
    const L = svgEl('text', { x: 89, y: 101, 'text-anchor': 'middle', class: 'clock-t on' }, svg);
    const Rt = svgEl('text', { x: 231, y: 101, 'text-anchor': 'middle', class: 'clock-t' }, svg);
    L.textContent = clockText(leftSecs); Rt.textContent = rightSecs == null ? '–:––' : clockText(rightSecs);
    let s = leftSecs, timer = null;
    return {
      node: svg,
      run() { clearInterval(timer); timer = setInterval(() => { s = Math.max(0, s - 1); L.textContent = clockText(s); if (!s) clearInterval(timer); }, 1000); },
      stop() { clearInterval(timer); }
    };
  }
  // 100 squares, each 1% of games, filled wins then draws then losses
  function waffle(t) {
    const total = t.w + t.d + t.l || 1;
    const raw = [t.w, t.d, t.l].map(v => v / total * 100);
    const cells = raw.map(Math.floor);
    let left = 100 - cells.reduce((a, b) => a + b, 0);
    raw.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]).forEach(x => { if (left > 0) { cells[x[1]]++; left--; } });
    const colors = [C.COLORS.win, C.COLORS.draw, C.COLORS.loss];
    const wrap = h('div', 'waffle-wrap');
    const grid = h('div', 'waffle');
    grid.setAttribute('role', 'img');
    grid.setAttribute('aria-label', 'One square per 1% of games: ' + cells[0] + ' won, ' + cells[1] + ' drawn, ' + cells[2] + ' lost');
    let k = 0;
    cells.forEach((n, i) => { for (let j = 0; j < n; j++, k++) { const s = h('i'); s.style.background = colors[i]; s.style.animationDelay = (k * 9) + 'ms'; grid.appendChild(s); } });
    const lg = h('div', 'cw-legend waffle-legend');
    [['won', t.w, colors[0]], ['drawn', t.d, colors[1]], ['lost', t.l, colors[2]]].forEach(([name, v, c]) => {
      const sw = h('span', 'cw-key-box'); sw.style.background = c;
      lg.appendChild(append(h('span', 'cw-key'), sw, fmt(v) + ' ' + name));
    });
    return append(wrap, grid, lg, h('div', 'art-note', 'Each square is 1% of your games.'));
  }
  // a progress ring for a percentage
  function ring(value, label, mine, digits) {
    digits = digits == null ? 1 : digits;
    const box = h('div', 'ring' + (mine ? ' mine' : ''));
    const svg = svgEl('svg', { viewBox: '0 0 120 120', 'aria-hidden': 'true' }, box);
    const r = 50, len = 2 * Math.PI * r;
    svgEl('circle', { cx: 60, cy: 60, r: r, class: 'ring-track' }, svg);
    const arc = svgEl('circle', { cx: 60, cy: 60, r: r, class: 'ring-arc', 'stroke-dasharray': len.toFixed(1), 'stroke-dashoffset': len.toFixed(1), transform: 'rotate(-90 60 60)' }, svg);
    const t = svgEl('text', { x: 60, y: 67, 'text-anchor': 'middle', class: 'ring-val' }, svg);
    t.textContent = value.toFixed(digits) + '%';
    box.appendChild(h('div', 'ring-label', label));
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label', label + ': ' + value.toFixed(digits) + '%');
    box._go = () => arc.setAttribute('stroke-dashoffset', (len * (1 - Math.max(0, Math.min(100, value)) / 100)).toFixed(1));
    return box;
  }
  // a sitting, game by game: one square per result, then the rating as it moved
  function sessionArt(L) {
    const wrap = h('div', 'sess');
    const strip = h('div', 'sess-strip' + (L.seq.length > 60 ? ' dense' : ''));
    strip.setAttribute('role', 'img');
    strip.setAttribute('aria-label', 'Results in order: ' + L.w + ' won, ' + L.d + ' drawn, ' + L.l + ' lost');
    L.seq.split('').forEach((r, i) => {
      const s = h('i');
      s.style.background = r === 'w' ? C.COLORS.win : r === 'l' ? C.COLORS.loss : C.COLORS.draw;
      s.style.animationDelay = (i * 25) + 'ms';
      strip.appendChild(s);
    });
    const pts = [0].concat(L.path || []);
    const lo = Math.min(0, ...pts), hi = Math.max(0, ...pts), span = Math.max(1, hi - lo);
    const W = 300, H = 64, X = i => (i / Math.max(1, pts.length - 1)) * (W - 8) + 4, Y = v => 4 + (hi - v) / span * (H - 8);
    const svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'sess-line', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    svgEl('line', { x1: 0, x2: W, y1: Y(0), y2: Y(0), class: 'sess-zero' }, svg);
    svgEl('polyline', { points: pts.map((v, i) => X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join(' '), class: 'sess-path' }, svg);
    const last = pts[pts.length - 1];
    const cap = append(h('div', 'sess-cap'), h('span', null, 'Rating, game by game'), h('b', null, signed(last)));
    return append(wrap, h('div', 'art-note', 'Every game of the sitting, in order'), strip, svg, cap);
  }
  function trophies(cap) {
    const row = h('div', 'trophies');
    [['Q', 'q', 'queens'], ['R', 'r', 'rooks'], ['B', 'b', 'bishops'], ['N', 'n', 'knights'], ['P', 'p', 'pawns']].forEach(([pc, k, name], i) => {
      const pcEl = h('span', 'trophy-pc');
      pcEl.style.backgroundImage = 'url("' + CW.pieceUrl(pc) + '")';
      const t = append(h('div', 'trophy'), pcEl, h('div', 'trophy-n', fmt(cap[k] || 0)), h('div', 'trophy-l', name));
      t.style.animationDelay = (100 + i * 90) + 'ms';
      row.appendChild(t);
    });
    return row;
  }
  // personality titles as a ranked list of match bars; the one you got is highlighted
  const pctMatch = m => Math.round(m * 100) + '%';
  function matchBars(list, mainKey, opts) {
    opts = opts || {};
    const ul = h('ul', 'mbars' + (opts.cls ? ' ' + opts.cls : ''));
    const fills = [];
    list.forEach(p => {
      const li = h('li', p.key === mainKey ? 'main' : null);
      const track = h('div', 'mb-track');
      const fill = h('i');
      track.appendChild(fill);
      track.setAttribute('role', 'img');
      track.setAttribute('aria-label', p.title + ': ' + pctMatch(p.match) + ' match');
      fills.push([fill, p.match]);
      append(li, append(h('div', 'mb-top'), h('span', 'mb-t', p.title.replace(/^The /, '')), h('b', 'mb-v', pctMatch(p.match))), track,
        opts.why && p.why && (opts.why === 'all' || p.key !== mainKey) ? h('div', 'mb-why', p.why) : null);
      ul.appendChild(li);
    });
    ul._go = () => fills.forEach(([f, m]) => { f.style.width = (m * 100).toFixed(1) + '%'; });
    if (opts.now) ul._go();
    return ul;
  }
  const PERSONA_PIECE = { speed: 'N', owl: 'B', bird: 'B', weekend: 'R', marathon: 'P', flagger: 'K', executioner: 'Q', comeback: 'R', loyal: 'B', slayer: 'N', devotee: 'P', steady: 'K', allround: 'Q' };
  function emblem(key) {
    const e = h('div', 'emblem');
    e.setAttribute('aria-hidden', 'true');
    const pc = h('span');
    pc.style.backgroundImage = 'url("' + CW.pieceUrl(PERSONA_PIECE[key] || 'Q') + '")';
    e.appendChild(pc);
    return e;
  }

  /* ---------------- story ---------------- */
  function buildCards(R) {
    const cards = [];
    const add = (fn, dur) => { cards.push({ fn: fn, dur: dur == null ? 7000 : dur }); };
    const main = R.classes[0];
    const series = R.ratingSeries;
    const yearLabel = R.partialYear ? R.year + ' so far' : String(R.year);
    const mainColor = R.color.white.games >= R.color.black.games ? 'white' : 'black';
    const topOpening = R.openings[mainColor][0];

    // 1. hello
    add(() => {
      const c = card('m-violet', 'n');
      append(c, face(R.user, 60, { cls: 'me' }), h('div', 'kicker', 'Chess Wrapped ' + R.year),
        h('h2', 'headline', R.user + ', your ' + R.year + ' in chess is ready.'),
        rich('sub', [R.partialYear ? 'Every game from January to ' + fmtDate(R.through) + '. ' : 'Every game, January to December. ', 'Let’s look back.']));
      if (topOpening && topOpening.line && topOpening.line.length >= 2) {
        const slot = h('div', 'board-slot');
        BD.still(slot, { moves: topOpening.line, flip: mainColor === 'black', label: 'Your most played position' });
        append(c, h('div', 'spacer'), slot, h('p', 'sub', 'Your most played position: ' + lineText(topOpening.line) + ', ' + topOpening.name + '.'));
      } else c.appendChild(h('div', 'spacer'));
      c.appendChild(h('span', 'pill', 'Tap to begin →'));
      return c;
    }, 6000);

    // 2. how much
    add(() => {
      const c = card('m-green', 'p');
      const hero = h('div', 'hero', '0');
      const cap = R.fun.captured || {};
      append(c, h('div', 'kicker', 'This year you played'), hero, h('h2', 'headline', R.totals.games === 1 ? 'game of chess.' : 'games of chess.'),
        rich('sub', ['That’s ', B(fmt(R.totals.hours) + ' hours'), ' at the board across ', B(plural(R.totals.daysPlayed, 'day')), ', about ', B(Math.round(R.totals.perDay)), ' games on each day you played.']),
        h('div', 'spacer'),
        R.faces && R.faces.length >= 6 ? append(h('div', 'art'), faceWall(R.faces, R.faces.length >= 18 ? 18 : 12), h('div', 'art-note', 'The people you played most')) : null,
        append(h('div', 'duo'), tile('Moves you made', fmt(R.totals.myMoves)), tile('Different opponents', fmt(R.totals.opponents)),
          cap.q != null ? tile('Queens you captured', fmt(cap.q)) : null, R.fun.checks != null ? tile('Checks you gave', fmt(R.fun.checks)) : null));
      onEnter(c, () => countUp(hero, R.totals.games));
      return c;
    });

    // 3. format
    if (main) add(() => {
      const c = card('m-amber', 'r');
      const p = panel('Your games by time control');
      const tc = parseTc(R.fun.topTc);
      const clock = tc ? chessClock(tc.base, tc.base) : null;
      append(c, h('div', 'kicker', 'Your format'), h('h2', 'headline', main.label + ' was your thing.'),
        rich('sub', [B(pct(main.share)), ' of your games were ' + main.label.toLowerCase() + ', and your go-to time control was ', B(R.fun.topTc), '.']),
        h('div', 'spacer'),
        clock ? append(h('div', 'art'), clock.node, h('div', 'art-note', clockText(tc.base) + ' on the clock' + (tc.inc ? ', plus ' + tc.inc + ' seconds a move' : ', no increment'))) : null,
        p);
      onEnter(c, () => { C.classBar(append(p, h('div')).lastChild, R.classes); if (clock) clock.run(); });
      c._leave = () => { if (clock) clock.stop(); };
      return c;
    });

    // 4. rating journey
    if (series.length && main && main.start != null && main.end != null) add(() => {
      const c = card('m-blue', 'q');
      const p = panel('Rating after every game');
      const fromLow = main.low && main.end - main.low.rating;
      const head = main.label + ': ' + fmt(main.start) + ' → ' + fmt(main.end);
      const parts = [];
      if (main.peak) parts.push('Peak ', B(fmt(main.peak.rating)), ' on ' + fmtDate(main.peak.end) + '. ');
      if (fromLow >= 75 && main.low.end > (main.peak ? main.peak.end : 0)) parts.push('Since your low of ' + fmt(main.low.rating) + ' on ' + fmtDate(main.low.end) + ' you have climbed ', B(signed(fromLow)), '.');
      else if (main.change != null) parts.push('That’s ', B(signed(main.change)), ' on the year.');
      const at = main.allTime;
      const pctl = main.percentile;
      append(c, h('div', 'kicker', 'The rating journey'), h('h2', 'headline', head), rich('sub', parts), h('div', 'spacer'), p,
        chips([
          main.climb && main.climb.gain >= 40 ? [signed(main.climb.gain), 'biggest climb (' + fmtDate(main.climb.from.end) + ' → ' + fmtDate(main.climb.to.end) + ')'] : null,
          main.perf ? [fmt(main.perf), 'performance rating'] : null,
          main.newBest ? ['New', 'all-time best'] : at ? [fmt(at.rating), 'all-time best' + (at.date ? ' (' + new Date(at.date).getFullYear() + ')' : '')] : null,
          pctl != null && pctl > 0 ? ['Top ' + Math.max(1, Math.round(100 - pctl)) + '%', 'of ' + siteName(R.site) + ' ' + main.label.toLowerCase()] : null
        ]));
      onEnter(c, () => C.ratingLines(append(p, h('div')).lastChild, series, { year: R.year, height: 190, peak: true }));
      return c;
    }, 11000);

    // 5. when you play: the months and every day you played, then the hours, on one card
    add(() => {
      const c = card('m-teal', 'b');
      const bm = R.busiestMonth, st = R.dayStreak;
      const top = R.dayParts.slice().sort((a, b) => b.games - a.games)[0];
      const peakHour = R.hours.slice().sort((a, b) => b.games - a.games)[0];
      const byRating = R.dayParts.filter(x => x.games >= 40).sort((a, b) => b.rating - a.rating);
      const kind = byRating.length >= 2 && byRating[0].rating > 0 && byRating[byRating.length - 1].rating < 0 ? [byRating[0], byRating[byRating.length - 1]] : null;
      const WHEN = { night: 'late at night', morning: 'in the morning', afternoon: 'in the afternoon', evening: 'in the evening' };
      const MANY = { night: 'late nights', morning: 'mornings', afternoon: 'afternoons', evening: 'evenings' };
      const p = panel('Every day of ' + R.year + ' · games each month');
      const calSlot = h('section', 'chart-slot'), hourSlot = h('section', 'chart-slot');
      append(p, calSlot, h('div', 'panel-title second', 'Games by the hour you started them'), hourSlot);
      append(c, h('div', 'kicker', 'When you play'), h('h2', 'headline', monthName(bm.month) + ', mostly ' + (WHEN[top.key] || top.label.toLowerCase()) + '.'),
        rich('sub', [B(plural(bm.games, 'game')), ' in ' + monthName(bm.month) + ', ' + pct(bm.games / R.totals.games) + ' of your year; ',
          B(plural(R.totals.daysPlayed, 'day')), ' at the board', st && st.n > 1 ? [', ', B(st.n + ' in a row'), ' at best'] : null, '. ',
          B(pct(top.share)), ' of your games started ' + top.hint + ', most of all around ', B(C.hourLabel(peakHour.hour)), '.',
          kind ? [' Your rating liked ' + MANY[kind[0].key] + ' (', B(signed(kind[0].rating)), ') and not ' + MANY[kind[1].key] + ' (', B(signed(kind[1].rating)), ').'] : null]),
        h('div', 'spacer'), p);
      const totals = R.months.map(m => m.games);
      onEnter(c, () => {
        C.calendarMonths(calSlot, R.calendar, R.year, { cols: 4, maxCell: 9, totals: totals, highlight: bm.month, through: R.partialYear ? new Date(R.through).getMonth() : 11 });
        C.columns(hourSlot, R.hours.map(x => ({
          label: x.hour % 6 === 0 ? C.hourLabel(x.hour) : '', title: C.hourLabel(x.hour), value: x.games,
          tip: [{ value: fmt(x.games), label: 'games' }, { value: pct(x.games ? x.w / x.games : null), label: 'won' }, { value: signed(x.rating || 0), label: 'rating' }]
        })), { height: 92, label: 'Games by hour' });
      });
      return c;
    }, 15000);

    // 7. best and worst day
    if (R.bestDay || R.worstDay) add(() => {
      const c = card('m-rose', 'k');
      const duo = h('div', 'duo');
      if (R.bestDay) duo.appendChild(tile('Best day', signed(R.bestDay.delta), fmtDay(R.bestDay.day) + ' · ' + R.bestDay.w + 'W ' + R.bestDay.d + 'D ' + R.bestDay.l + 'L', true));
      if (R.worstDay) duo.appendChild(tile('Worst day', signed(R.worstDay.delta), fmtDay(R.worstDay.day) + ' · ' + R.worstDay.w + 'W ' + R.worstDay.d + 'D ' + R.worstDay.l + 'L'));
      const best = R.bestDay;
      append(c, h('div', 'kicker', 'Highs and lows'), h('h2', 'headline', best ? fmtDay(best.day) + ' was your day.' : 'Some days hurt.'),
        rich('sub', best ? ['You gained ', B(signed(best.delta) + ' rating'), ' in ' + plural(best.games, 'game') + '. ', R.worstDay ? 'And then there was ' + fmtDay(R.worstDay.day) + '.' : ''] : ['Rating changes, added up across every time control you played that day.']),
        h('div', 'spacer'), duo, h('p', 'sub', 'Rating change added up across all time controls that day.'));
      return c;
    });

    // 9. results and how games end
    add(() => {
      const c = card('m-blue', 'K');
      const w = R.how.win, l = R.how.loss;
      const lines = (o, map) => map.filter(([k]) => o[k]).map(([k, label]) => fmt(o[k]) + ' ' + label).join(' · ');
      const flagHeavy = (w.timeout || 0) >= (w.checkmate || 0);
      append(c, h('div', 'kicker', 'Wins, draws, losses'), h('div', 'hero sm', pct(R.totals.winRate)), h('h2', 'headline', 'of your games were wins.'),
        rich('sub', ['As White you won ', B(pct(R.color.white.winRate)), '; as Black, ', B(pct(R.color.black.winRate)), '. ',
          flagHeavy ? fmt(w.timeout || 0) + ' wins came on the clock, ' + fmt(w.checkmate || 0) + ' by checkmate.' : fmt(w.checkmate || 0) + ' wins were checkmates.']),
        h('div', 'spacer'), append(h('div', 'art'), waffle(R.totals)),
        append(h('div', 'duo'),
          tile('How you won', fmt(R.totals.w), lines(w, [['checkmate', 'checkmate'], ['timeout', 'on time'], ['resign', 'resigned'], ['abandon', 'abandoned']])),
          tile('How you lost', fmt(R.totals.l), lines(l, [['checkmate', 'checkmated'], ['timeout', 'flagged'], ['resign', 'resigned'], ['abandon', 'abandoned']]))));
      return c;
    }, 8000);

    // 10. rivals
    add(() => {
      const c = card('m-fuchsia', 'n');
      const repeats = R.opponents.filter(o => o.games >= 2).slice(0, 5);
      const list = h('ol', 'rank-list');
      repeats.forEach(o => {
        const li = h('li');
        const name = h('span', 'rl-name', o.name);
        name.appendChild(h('span', 'rl-sub', plural(o.games, 'game')));
        append(li, face(o.name, 34, { badge: false, label: false }), name, h('span', 'rl-val', o.w + '-' + o.d + '-' + o.l));
        list.appendChild(li);
      });
      const strangers = R.oneAndDone / Math.max(1, R.totals.opponents);
      if (repeats.length && repeats[0].games >= 4) {
        const top = repeats[0];
        append(c, h('div', 'kicker', 'Your top opponents'), h('h2', 'headline', 'You and ' + top.name + ' have history.'),
          rich('sub', [B(plural(top.games, 'game')), ' against each other this year.']),
          h('div', 'spacer'), faceoff(R.user, top.name, top.w + '-' + top.d + '-' + top.l, 'wins · draws · losses'), list);
      } else {
        const rg = ring(strangers * 100, 'played exactly once', true, 0);
        append(c, h('div', 'kicker', 'Your opponents'), h('h2', 'headline', fmt(R.totals.opponents) + ' opponents. Almost all strangers.'),
          rich('sub', [B(pct(strangers)), ' of them you played exactly once. ', repeats.length ? 'The few you saw again:' : '']),
          h('div', 'spacer'), append(h('div', 'art'), append(h('div', 'rings'), rg)), h('div', 'spacer'), repeats.length ? list : null);
        onEnter(c, () => rg._go());
      }
      return c;
    }, 8000);

    // 11. nemesis and victim
    const rivalGame = (R.nemesis && R.nemesis.game) || (R.victim && R.victim.game) || null;
    if (R.nemesis || R.victim) add(() => {
      const c = card('m-rose', 'q');
      const rec = o => o.w + '-' + o.d + '-' + o.l + ' (W-D-L) in ' + plural(o.games, 'game');
      const head = [h('div', 'kicker', 'Rivalries'), h('h2', 'headline', R.nemesis ? R.nemesis.name + ' had your number.' : R.victim.name + ' could not solve you.'),
        rich('sub', [R.nemesis && R.victim ? R.victim.name + ', on the other hand, could not solve you. ' : '', rivalGame && R.nemesis && R.victim ? '' : 'Among players you met at least three times.'])];
      if (!rivalGame) {
        const duo = h('div', 'portrait-duo');
        if (R.nemesis) duo.appendChild(portrait(R.nemesis.name, 'Your nemesis', rec(R.nemesis), false));
        if (R.victim) duo.appendChild(portrait(R.victim.name, 'Your favourite opponent', rec(R.victim), true));
        append(c, ...head, h('div', 'spacer'), duo);
        return c;
      }
      const duo = h('div', 'pchip-duo' + (R.nemesis && R.victim ? '' : ' one'));
      const short = o => o.w + 'W ' + o.d + 'D ' + o.l + 'L';
      if (R.nemesis) duo.appendChild(rivalChip(R.nemesis.name, 'Your nemesis', short(R.nemesis), false));
      if (R.victim) duo.appendChild(rivalChip(R.victim.name, 'Favourite opponent', short(R.victim), true));
      const g = rivalGame, lost = g.result === 'loss';
      const note = (lost ? 'How ' + g.opp + ' beat you' : 'How you beat ' + g.opp) + ': ' + howWord[g.how] + ' in ' + moveCount(g) + ' moves, ' + fmtDate(g.end) + '.';
      append(c, ...head, h('div', 'spacer'), duo, h('div', 'spacer'), h('div', 'art-note rival-note', note));
      storyBoard(c, R, g, lost ? 'Nemesis' : 'Favourite opponent', { mid: true });
      c.appendChild(append(h('div', 'link-row'), gameLink(g)));
      return c;
    }, rivalGame ? boardMs(rivalGame) : undefined);

    // 12. openings on the board
    const tw = R.openings.white.find(o => o.line && o.line.length >= 2), tb = R.openings.black.find(o => o.line && o.line.length >= 2);
    if (tw || tb) add(() => {
      const c = card('m-teal', 'B');
      const fm = R.firstMoves[0];
      const top = (R.openings.white[0] || R.openings.black[0]);
      const duo = h('div', 'board-duo');
      if (tw) miniBoard(duo, { tag: 'As White', moves: tw.line, name: tw.name, sub: openingSub(tw), line: lineText(tw.line) });
      if (tb) miniBoard(duo, { tag: 'As Black', moves: tb.line, flip: true, name: tb.name, sub: openingSub(tb), line: lineText(tb.line) });
      append(c, h('div', 'kicker', 'Your openings'), h('h2', 'headline', 'The ' + top.name + ' was on repeat.'),
        rich('sub', fm ? ['You opened with ', B('1.' + fm.move), ' in ' + pct(fm.share) + ' of your White games. Your most played positions:'] : ['Your most played positions:']),
        h('div', 'spacer'), duo);
      return c;
    }, 10000);

    // 13. openings in rating points
    const op = openingPick(R);
    if (op.worst || op.best) add(() => {
      const c = card('m-amber', 'b');
      const duo = h('div', 'board-duo');
      if (op.best) miniBoard(duo, { tag: 'Paid off', tagCls: 'good', moves: op.best.line, flip: op.best.color === 'black', name: op.best.name, sub: openingSub(op.best), line: lineText(op.best.line) });
      if (op.worst) miniBoard(duo, { tag: 'Cost you', tagCls: 'bad', moves: op.worst.line, flip: op.worst.color === 'black', name: op.worst.name, sub: openingSub(op.worst), line: lineText(op.worst.line) });
      append(c, h('div', 'kicker', 'Openings, in rating points'),
        h('h2', 'headline', op.worst ? 'The ' + op.worst.name + ' cost you ' + fmt(-op.worst.rating) + ' points.' : 'The ' + op.best.name + ' paid off: ' + signed(op.best.rating) + '.'),
        rich('sub', ['Rating won or lost in the games that reached each opening, with the position you usually got.']),
        h('div', 'spacer'), duo);
      return c;
    }, 10000);

    // 14. streaks
    if (R.streaks.win) add(() => {
      const c = card('m-green', 'P');
      const s = R.streaks;
      append(c, h('div', 'kicker', 'On a roll'), h('div', 'hero', String(s.win.n)), h('h2', 'headline', 'wins in a row.'),
        rich('sub', ['Your longest winning streak, ' + (fmtDate(s.win.from) === fmtDate(s.win.to) ? 'all on ' + fmtDate(s.win.from) : 'from ' + fmtDate(s.win.from) + ' to ' + fmtDate(s.win.to)) + '.']),
        h('div', 'spacer'),
        s.win.opps && s.win.opps.length >= 3 ? append(h('div', 'art'), streakFaces(s.win.opps, 15, s.win.oppR), h('div', 'art-note', 'Everyone who fell along the way, in order')) : null,
        h('div', 'spacer'),
        streakClimb(s.win),
        h('div', 'spacer'),
        append(h('div', 'duo'),
          s.loss ? tile('Longest losing streak', String(s.loss.n), 'We do not talk about ' + fmtDate(s.loss.from) + '.') : null,
          R.dayStreak ? tile('Days in a row', String(R.dayStreak.n), fmtDay(R.dayStreak.from) + ' to ' + fmtDay(R.dayStreak.to), true) : null));
      return c;
    });

    // 15. giant killer, on the board
    const up = R.biggestUpset || R.highestScalp;
    if (up && up.san) add(() => {
      const c = card('m-violet', 'k');
      const s = R.highestScalp;
      append(c, h('div', 'kicker', 'Giant killer'),
        headFace(R.biggestUpset ? 'You beat ' + up.opp + ', rated ' + fmt(up.gap) + ' points above you.' : 'Your best scalp: ' + up.opp + '.', up.opp),
        rich('sub', ['They were ', B(fmt(up.oppPre)), ', you were ', B(fmt(up.myPre)), '. ' + capital(up.timeClass) + ', ' + fmtDate(up.end) + ', won by ' + howWord[up.how] + '.',
          s && s.url !== up.url ? ' Your highest-rated win: ' + s.opp + ' (' + fmt(s.oppPre) + ').' : '']));
      storyBoard(c, R, up, R.biggestUpset ? 'Biggest upset' : 'Highest-rated win');
      c.appendChild(append(h('div', 'link-row'), gameLink(up)));
      return c;
    }, boardMs(up));

    // 16. comeback, on the board
    const cb = R.material.biggestComeback;
    if (cb && cb.san) add(() => {
      const c = card('m-rose', 'R');
      const m = R.material;
      append(c, h('div', 'kicker', 'Never over'),
        headFace(plural(m.comebacks, 'win') + ' from a lost position.', cb.opp),
        rich('sub', ['Your wildest: down ', B(cb.down + ' points of material'), ' against ' + cb.opp + ', and you still won by ' + howWord[cb.how] + '. ', m.blown ? 'The flip side: ' + fmt(m.blown) + ' games not won from a rook up.' : '']));
      storyBoard(c, R, cb, 'Biggest comeback');
      c.appendChild(append(h('div', 'link-row'), gameLink(cb)));
      return c;
    }, boardMs(cb));

    // 17. checkmates
    const sc = R.mates && R.mates.showcase;
    if (R.mates && R.mates.given >= 3 && sc) add(() => {
      const c = card('m-fuchsia', 'Q');
      const pats = Object.keys(R.mates.patterns).sort((a, b) => R.mates.patterns[b] - R.mates.patterns[a]);
      const from = Math.max(0, sc.san.length - 10);
      append(c, h('div', 'kicker', 'Checkmate gallery'), headFace('You delivered ' + plural(R.mates.given, 'checkmate') + '.', sc.opp),
        rich('sub', [R.fun.mateBy[0] ? ['Your favourite finisher: the ', B(R.fun.mateBy[0].name.toLowerCase()), ' (' + R.fun.mateBy[0].n + '). '] : null, 'The prettiest: ', B(patternTitle(sc).toLowerCase()), ' against ' + sc.opp + '.']),
        pats.length ? chips(pats.slice(0, 4).map(p => [fmt(R.mates.patterns[p]), PATTERN_SHORT[p]])) : null);
      storyBoard(c, R, sc, 'Prettiest checkmate', { from: from, at: from, totalMs: 6000, small: true });
      return c;
    }, boardMs(sc, Math.max(0, sc ? sc.san.length - 10 : 0)));

    // 18. fastest checkmate, on the board
    const fm = R.fun.fastestMate;
    if (fm && fm.san) add(() => {
      const c = card('m-teal', 'N');
      const lg = R.fun.longestGame;
      append(c, h('div', 'kicker', 'Quickest kill'), headFace('Mate in ' + moveCount(fm) + ' moves.', fm.opp),
        rich('sub', ['Your fastest checkmate, against ', B(fm.opp), ' on ' + fmtDate(fm.end) + '. ', lg ? 'Your longest game went ' + moveCount(lg) + ' moves, against ' + lg.opp + '.' : '']));
      storyBoard(c, R, fm, 'Fastest checkmate');
      c.appendChild(append(h('div', 'link-row'), gameLink(fm)));
      return c;
    }, boardMs(fm));

    // 19. clock
    if (R.clock.clocked >= 20) add(() => {
      const c = card('m-amber', 'p');
      const k = R.clock, scr = k.scrambles;
      const clock = chessClock(4, 2, { low: true });
      const p = scr.games >= 5 ? panel('Your time scrambles') : null;
      append(c, h('div', 'kicker', 'The clock'),
        h('h2', 'headline', scr.games ? 'In ' + plural(scr.games, 'time scramble') + ' you went ' + scr.w + '-' + scr.d + '-' + scr.l + '.' : 'Barely any time scrambles.'),
        rich('sub', ['A scramble is a game where both clocks ended nearly empty. ', 'You flagged ', B(fmt(k.flagged)), ' opponents and got flagged ', B(fmt(k.gotFlagged)), ' times.']),
        h('div', 'spacer'), append(h('div', 'art sm'), clock.node), p,
        append(h('div', 'duo'),
          tile('Clock left when you win', pct(k.avgClockLeftWin), 'of your starting time, on average', true),
          tile('Clock left when you lose', pct(k.avgClockLeftLoss), 'of your starting time, on average')));
      onEnter(c, () => { clock.run(); if (p) C.wdlBar(append(p, h('div')).lastChild, { w: scr.w, d: scr.d, l: scr.l }); });
      c._leave = () => clock.stop();
      return c;
    });

    // 20. fun facts
    add(() => {
      const c = card('m-ink', 'N');
      const f = R.fun;
      const grid = h('div', 'duo');
      grid.appendChild(tile('En passant', f.enPassant ? f.enPassant + '×' : 'None', f.enPassant ? 'Holy hell.' : 'Look it up.'));
      grid.appendChild(tile('Promotions', fmt(f.promotions), f.underpromotions ? f.underpromotions + ' underpromotions' + (f.underpromotionPieces.r ? ', ' + f.underpromotionPieces.r + ' to a rook' : '') : 'All queens'));
      if (f.castledShare != null) grid.appendChild(tile('Castled', pct(f.castledShare), 'of games, around move ' + Math.round(f.avgCastleMove)));
      if (f.farthestKing) grid.appendChild(tile('King walk', ordinal(f.farthestKing.rank) + ' rank', 'vs ' + f.farthestKing.opp + ', ' + fmtDate(f.farthestKing.end)));
      if (R.queens && R.queens.traded.games >= 20) grid.appendChild(tile('Queens off early', pct(R.queens.traded.winRate), 'win rate in ' + plural(R.queens.traded.games, 'game') + ' (' + pct(R.queens.kept.winRate) + ' with queens on)'));
      const capTotal = f.captured ? f.captured.p + f.captured.n + f.captured.b + f.captured.r + f.captured.q : 0;
      append(c, h('div', 'kicker', 'Odds and ends'), h('h2', 'headline', 'The fine print of your year.'), h('div', 'spacer'),
        capTotal ? rich('sub', ['You took ', B(fmt(capTotal) + ' pieces'), ' off the board. The trophy cabinet:']) : null,
        capTotal ? append(h('div', 'art'), trophies(f.captured)) : null,
        grid);
      return c;
    }, 9000);

    // 21. accuracy
    if (R.accuracy && R.accuracy.n >= 10) add(() => {
      const c = card('m-blue', 'b');
      const a = R.accuracy, an = R.analysis;
      const rings = a.oppAvg ? append(h('div', 'rings'), ring(a.avg, 'You', true), ring(a.oppAvg, 'Your opponents', false)) : null;
      append(c, h('div', 'kicker', 'Accuracy'), h('div', 'hero sm', a.avg.toFixed(1) + '%'), h('h2', 'headline', 'average accuracy.'),
        rich('sub', ['Across the ', B(fmt(a.n)), ' games the site analysed. ', a.oppAvg ? 'Your opponents averaged ' + a.oppAvg.toFixed(1) + '%.' : '']),
        h('div', 'spacer'), rings ? append(h('div', 'art'), rings) : null,
        append(h('div', 'duo'),
          a.bestWin ? tile('Cleanest win', a.bestWin.accuracy.toFixed(1) + '%', 'vs ' + a.bestWin.opp + ', ' + fmtDate(a.bestWin.end), true) : null,
          a.win != null && a.loss != null ? tile('Wins vs losses', a.win.toFixed(0) + ' / ' + a.loss.toFixed(0), 'average accuracy in each') : null,
          an && an.n >= 10 ? tile('Blunders per game', (an.blunder / an.n).toFixed(2), plural(an.blunderFree, 'game') + ' with none') : null,
          an && an.n >= 10 && an.acpl != null ? tile('Average centipawn loss', fmt(an.acpl), 'lower is better') : null));
      if (rings) onEnter(c, () => rings.querySelectorAll('.ring').forEach(r => r._go()));
      return c;
    });

    // 22. sessions
    if (R.sessions.longest && R.sessions.longest.games >= 5) add(() => {
      const c = card('m-teal', 'n');
      const s = R.sessions, L = s.longest;
      append(c, h('div', 'kicker', 'One more game'),
        h('h2', 'headline', 'Your longest sitting: ' + plural(L.games, 'game') + ' in ' + duration(L.minutes) + '.'),
        rich('sub', [fmtDate(L.start) + '. You went ' + L.w + '-' + L.d + '-' + L.l + ' (W-D-L), ' + signed(L.delta) + ' rating. Across the year you played ', B(plural(s.count, 'session')), ', about ' + s.avgGames.toFixed(1) + ' games each.']),
        h('div', 'spacer'), L.seq ? append(h('div', 'art'), sessionArt(L)) : null,
        append(h('div', 'duo'),
          tile('Right after a win', pct(s.afterWin.winRate), 'win rate · ' + signed(s.afterWin.rating) + ' rating'),
          tile('Right after a loss', pct(s.afterLoss.winRate), 'win rate · ' + signed(s.afterLoss.rating) + ' rating')));
      return c;
    });

    // 23. persona
    if (R.persona) add(() => {
      const c = card('m-fuchsia', null);
      const P = R.persona;
      const list = (P.match != null ? [{ key: P.key, title: P.title, match: P.match, why: P.why }] : []).concat(P.runners || []).slice(0, 5);
      const bars = list.length ? matchBars(list, P.key, { why: true }) : null;
      const em = emblem(P.key);
      em.classList.add('sm');
      append(c, h('div', 'kicker', 'Your chess personality'), em, h('div', 'hero sm persona-title', P.title),
        P.match != null ? h('div', 'match-big', pctMatch(P.match) + ' match') : null,
        h('p', 'sub', P.line), P.why ? h('p', 'evidence', P.why + '.') : null,
        h('div', 'spacer'), bars ? h('div', 'kicker', P.match != null ? 'And the titles you nearly got' : 'Your closest matches') : null, bars);
      if (bars) onEnter(c, () => setTimeout(() => bars._go(), 350));
      return c;
    }, 8000);

    // 23b. style map and closest famous player
    if (R.style && CW.charts.styleMap) add(() => {
      const SM = R.style, reg = CW.style.region(SM);
      const c = card('m-blue', 'N');
      const pros = placedPros(R), near = CW.style.closest(SM, pros);
      const slot = h('div', 'map-slot interactive hold');
      append(c, h('div', 'kicker', 'Your style map'), h('h2', 'headline', reg.name + '.'), h('p', 'sub', reg.line), h('div', 'spacer'), slot);
      if (near.length) {
        const top = near[0];
        const chip = append(h('div', 'closest'), face(top.name, 46, { link: false, badge: false, label: false, info: proInfo(top) }),
          append(h('div', 'cl-t'), h('div', 'cl-l', 'Best style match'), h('div', 'cl-n', top.name),
            h('div', 'cl-s', 'Closer than ' + pct99(top.closer * 100) + '% of players at your level' + (near[1] ? '. Then ' + near.slice(1, 3).map(p => p.name + ' at ' + pct99(p.closer * 100) + '%').join(' and ') + '.' : '.'))));
        append(c, h('div', 'spacer'), chip);
      }
      append(c, append(h('div', 'map-foot'), rich('art-note map-line', styleLine(SM)), axisHow()));
      const draw = () => C.styleMap(slot, mapMe(R, SM, reg), mapFaces(near), { labels: near.slice(0, 3).map(p => p.id), accent: 'var(--acc)', max: 360 });
      onEnter(c, () => { draw(); state.proWatch.add(draw); });
      c._leave = () => state.proWatch.delete(draw);
      return c;
    }, 14000);

    // 24. coach notes
    if (R.insights.length && !(window.CW_NOTES && window.CW_NOTES.replaceCoach)) add(() => {
      const c = card('m-ink', 'K');
      append(c, h('div', 'kicker', 'Coach’s notes'), h('h2', 'headline', 'Three things your games say.'));
      pickNotes(R.insights, 3).forEach(n => {
        const box = h('div', 'note-card');
        append(box, h('span', 'note-tag', n.kind === 'leak' ? 'Fix this' : n.kind === 'tip' ? 'Try this' : 'Keep this'), h('h3', null, n.title), h('p', null, n.body));
        c.appendChild(box);
      });
      return c;
    }, 16000);

    // 25. personal notes (only on a snapshot page that ships a notes file)
    const notes = window.CW_NOTES;
    if (notes && notes.slides) notes.slides.forEach(s => add(() => {
      const c = card(s.mood || 'm-ink', /^[KQRBNPkqrbnp]$/.test(s.piece || '') ? s.piece : 'N');
      append(c, h('div', 'kicker', s.kicker || notes.title || 'Notes'), h('h2', 'headline', s.title || ''));
      if (s.stat) append(c, h('div', 'hero sm', s.stat.value), h('p', 'sub', s.stat.label));
      if (s.html) { const b = h('div', 'notes-html'); b.innerHTML = s.html; c.appendChild(b); } // owner-written notes file
      // optional pictures: a rating chart, a clock, or a few stat tiles
      if (s.chart && s.chart.type === 'rating') {
        const keep = s.chart.classes || null, from = s.chart.from ? new Date(s.chart.from + 'T00:00:00').getTime() : null;
        const ser = R.ratingSeries.filter(x => !keep || keep.indexOf(x.key) >= 0)
          .map(x => Object.assign({}, x, { points: x.points.filter(p => !from || p.t >= from) })).filter(x => x.points.length > 1);
        if (ser.length) {
          const p = panel(s.chart.title || 'Rating after every game');
          append(c, h('div', 'spacer'), p);
          onEnter(c, () => C.ratingLines(append(p, h('div')).lastChild, ser, { year: R.year, height: 170, from: from, peak: false }));
        }
      }
      if (s.clock) {
        const ck = chessClock(s.clock.left || 0, s.clock.right == null ? null : s.clock.right, { low: s.clock.low });
        append(c, h('div', 'spacer'), append(h('div', 'art'), ck.node, s.clock.note ? h('div', 'art-note', s.clock.note) : null));
      }
      if (s.tiles && s.tiles.length) {
        if (!s.clock && !s.chart) c.appendChild(h('div', 'spacer'));
        c.appendChild(append(h('div', s.tiles.length === 3 ? 'trio' : 'duo'), s.tiles.map(t => tile(t[0], t[1], t[2], t[3]))));
      }
      if (!s.board && !s.chart && !s.clock && !(s.tiles && s.tiles.length)) c.classList.add('center');
      if (s.board) {
        c.appendChild(h('div', 'spacer'));
        const slot = h('div', 'board-slot sm');
        c.appendChild(slot);
        if (s.board.animate) {
          onEnter(c, () => { c._player = BD.player(slot, { moves: s.board.moves, color: s.board.flip ? 'black' : 'white' }, { autoplay: true, speed: s.board.speed || 1100, controls: 'min', from: s.board.from || 0, at: s.board.from || 0 }); });
          c._leave = () => { if (c._player) c._player.stop(); };
        } else {
          BD.still(slot, { moves: s.board.moves, flip: s.board.flip, arrows: (s.board.arrows || []).map(a => ({ from: a.slice(0, 2), to: a.slice(2, 4), bad: a[4] === '!' })) });
        }
        if (s.board.caption) c.appendChild(h('p', 'mini-line', s.board.caption));
      }
      return c;
    }, s.ms || 14000));

    // 25b. around the world: where the people you beat are from. It sits near the end so the
    // background profile lookups get the whole story to finish, and it shows numbers only once
    // every profile is in, so they never shift while you read them. If the lookups are still
    // going, the card shows how far they have got and waits for them (skippable, two minutes at most).
    if ((R.oppAll || []).length >= 10 && CW.people && (navigator.onLine !== false || Object.keys(state.people || {}).length)) add(() => {
      const c = card('m-blue', 'n');
      const head = h('h2', 'headline'), sub = h('p', 'sub'), body = h('div', 'country-body'), note = h('div', 'art-note country-note');
      append(c, h('div', 'kicker', 'Around the world'), head, sub, h('div', 'spacer'), body, note);
      let meter = null, final = false;
      const waiting = () => {
        head.textContent = 'Where your opponents are from…';
        sub.textContent = 'Checking each opponent’s profile for a country, one at a time so ' + siteName(R.site) + ' is never flooded. The leaderboard appears once they are all in.';
        meter = lookupMeter();
        body.textContent = '';
        append(body, meter.node, h('div', 'spacer'));
        note.textContent = 'Skip ahead any time: your report shows the full table when it is done.';
      };
      const fill = () => {
        const S = countryStats(R);
        const top = S.list[0];
        const cut = !S.list.length && S.stopped; // nothing to show because the site stopped answering, not because nobody lists a flag
        head.textContent = S.beaten >= 2 ? 'You beat players from ' + S.beaten + ' countries.' : S.list.length ? 'Your opponents came from ' + plural(S.list.length, 'country') + '.'
          : cut ? 'We couldn’t check where your opponents are from.' : 'Your opponents keep their flags to themselves.';
        sub.textContent = '';
        append(sub, top && top.w ? ['Most wins against ', h('b', null, top.name), ': ' + plural(top.w, 'win') + ' over ' + plural(top.players, 'player') + '.']
          : S.list.length ? '' : cut ? 'Their profiles did not load this time, so this card has nothing to count.' : 'Hardly any of the profiles we checked list a country.');
        const list = h('ol', 'rank-list country-list'), foot = h('div', 'trio');
        S.list.slice(0, 5).forEach(k => {
          const li = h('li');
          const nm = h('span', 'rl-name', k.name);
          nm.appendChild(h('span', 'rl-sub', plural(k.players, 'player') + ' · ' + plural(k.games, 'game')));
          append(li, flag(k.code), nm, append(h('span', 'rl-val'), String(k.w), h('small', null, ' W')));
          li.title = k.name + ': ' + k.w + 'W ' + k.d + 'D ' + k.l + 'L';
          list.appendChild(li);
        });
        const rec = k => k.w + 'W ' + k.d + 'D ' + k.l + 'L';
        if (S.best) foot.appendChild(tile('Best record', S.best.name, rec(S.best), true));
        if (S.worst) foot.appendChild(tile('Toughest crowd', S.worst.name, rec(S.worst)));
        if (S.titled.length) foot.appendChild(tile('Titled players beaten', String(S.titled.length), S.titled.slice(0, 3).map(t => t.title + ' ' + t.name).join(', ')));
        foot.className = foot.children.length === 3 ? 'trio' : 'duo';
        foot.querySelectorAll('.t-value').forEach(v => { if (v.textContent.length > 9) v.classList.add('long'); });
        body.textContent = '';
        append(body, list, h('div', 'spacer'), foot);
        note.textContent = countrySource(S, R.site);
      };
      const draw = () => {
        if (final) return;
        if (!state.peopleDone) { if (!meter) waiting(); meter.set(lookupProgress()); return; }
        final = true;
        state.peopleWatch.delete(draw);
        fill();
        // filled in while on screen: the reading time starts now
        if (meter && state.current === c) state.elapsed = 0;
      };
      c._waiting = () => !final && performance.now() < (c._waitUntil || 0);
      draw();
      onEnter(c, () => { c._waitUntil = performance.now() + 120000; if (!final) { state.peopleWatch.add(draw); draw(); } });
      c._leave = () => state.peopleWatch.delete(draw);
      return c;
    }, 10000);

    // 26. the end
    add(() => {
      const c = card('m-violet', 'n');
      const grid = h('div', 'duo');
      grid.appendChild(tile('Games', fmt(R.totals.games)));
      grid.appendChild(tile('Hours', fmt(R.totals.hours)));
      if (main) grid.appendChild(tile('Top format', main.label));
      if (main && main.peak) grid.appendChild(tile('Peak ' + main.label.toLowerCase(), fmt(main.peak.rating), null, true));
      if (R.openings.white[0]) grid.appendChild(tile('Top opening', R.openings.white[0].name));
      grid.appendChild(tile('Win rate', pct(R.totals.winRate)));
      const btns = h('div', 'cta-row');
      const dl = h('button', 'btn-primary', 'Save image');
      dl.addEventListener('click', ev => { ev.stopPropagation(); saveShareImage(R, dl); });
      const rep = h('button', 'btn-ghost', 'Full report');
      rep.addEventListener('click', ev => { ev.stopPropagation(); openReport(); });
      const again = h('button', 'btn-ghost', 'Replay');
      again.addEventListener('click', ev => { ev.stopPropagation(); go(0); });
      append(btns, dl, rep, again);
      onEnter(c, () => { if (CW.sound) CW.sound.finale(); });
      append(c, face(R.user, 60, { cls: 'me' }), h('div', 'kicker', yearLabel + ' · ' + siteName(R.site)), h('h2', 'headline', R.user + '’s year in chess'),
        R.persona ? h('span', 'pill', R.persona.title + (R.persona.match != null ? ' · ' + pctMatch(R.persona.match) : '')) : null, grid, h('div', 'spacer'), btns);
      return c;
    }, 0);
    return cards;
  }

  function pickNotes(list, n) {
    // lead with the biggest fix, keep one strength if there is one
    const leaks = list.filter(x => x.kind !== 'strength'), good = list.filter(x => x.kind === 'strength');
    const out = leaks.slice(0, good.length ? n - 1 : n).concat(good.slice(0, 1));
    return out.length < n ? out.concat(list.filter(x => out.indexOf(x) < 0).slice(0, n - out.length)) : out;
  }
  function openingRows(list) {
    return list.map(o => ({
      label: o.name, value: o.games, sub: pct(o.winRate) + ' won', display: fmt(o.games),
      tip: [{ value: fmt(o.games), label: 'games' }, { value: o.w + 'W ' + o.d + 'D ' + o.l + 'L', label: '' }, { value: pct(o.winRate), label: 'won' }, o.rating ? { value: signed(o.rating), label: 'rating' } : null]
        .concat(o.topVariation && o.topVariation !== o.name ? [{ value: '', label: 'Most often: ' + o.topVariation }] : []).filter(Boolean)
    }));
  }
  function monthRows(R, short) {
    const last = R.partialYear ? new Date(R.through).getMonth() : 11;
    return R.months.slice(0, last + 1).map(m => ({
      label: short ? C.MONTHS[m.month][0] : C.MONTHS[m.month], title: monthName(m.month), value: m.games,
      highlight: m === R.busiestMonth ? fmt(m.games) : null,
      tip: [{ value: fmt(m.games), label: 'games' }, { value: m.w + 'W ' + m.d + 'D ' + m.l + 'L', label: '' }, { value: signed(m.delta), label: 'rating' }].concat(m.perf ? [{ value: fmt(m.perf), label: 'performance' }] : [])
    }));
  }

  function startStory(R) {
    state.cards = buildCards(R);
    const bars = $('story-bars');
    bars.textContent = '';
    state.cards.forEach(() => bars.appendChild(append(h('div'), h('i'))));
    const who = $('story-who');
    who.textContent = '';
    who.appendChild(face(R.user, 24, { badge: false, label: false }));
    who.appendChild(document.createTextNode(R.user + ' · ' + R.year));
    state.paused = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    updatePauseBtn();
    show('story');
    go(0);
    if (CW.sound) CW.sound.music(true);
  }
  function leaveCard() {
    if (state.current && state.current._leave) state.current._leave();
    state.current = null;
  }
  function go(i) {
    if (i < 0) i = 0;
    if (i >= state.cards.length) { openReport(); return; }
    if (state.current && i !== state.idx && CW.sound) CW.sound.swipe();
    leaveCard();
    state.idx = i;
    const holder = $('story-card');
    holder.textContent = '';
    C.hideTip();
    const spec = state.cards[i];
    const c = spec.fn();
    state.current = c;
    holder.appendChild(c);
    requestAnimationFrame(() => { if (c._enter && state.current === c) c._enter(); });
    [...$('story-bars').children].forEach((b, k) => { b.classList.toggle('done', k < i); b.firstChild.style.width = k < i ? '100%' : '0'; });
    state.elapsed = 0;
    state.last = performance.now();
    holder.setAttribute('aria-label', 'Card ' + (i + 1) + ' of ' + state.cards.length);
    loop();
  }
  function loop() {
    cancelAnimationFrame(state.timer);
    const spec = state.cards[state.idx];
    const bar = $('story-bars').children[state.idx];
    const step = now => {
      if ($('view-story').hidden) return;
      const dt = now - state.last; state.last = now;
      const waiting = state.current && state.current._waiting && state.current._waiting(); // a card still waiting for its data
      if (!state.paused && !state.holding && !waiting && spec.dur) state.elapsed += dt;
      if (bar) bar.firstChild.style.width = spec.dur ? Math.min(100, state.elapsed / spec.dur * 100) + '%' : '100%';
      if (spec.dur && state.elapsed >= spec.dur) { go(state.idx + 1); return; }
      state.timer = requestAnimationFrame(step);
    };
    state.timer = requestAnimationFrame(step);
  }
  function updatePauseBtn() {
    const b = $('story-pause');
    b.innerHTML = state.paused ? '&#9654;&#xFE0E;' : '&#10074;&#10074;';
    b.setAttribute('aria-label', state.paused ? 'Play' : 'Pause');
    if (CW.sound) CW.sound.duck(state.paused);
  }
  function updateSoundBtn() {
    const b = $('story-sound');
    if (!b) return;
    const on = CW.sound && CW.sound.supported && CW.sound.enabled();
    b.hidden = !(CW.sound && CW.sound.supported);
    b.classList.toggle('off', !on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.setAttribute('aria-label', on ? 'Sound on. Turn it off' : 'Sound off. Turn it on');
  }
  function toggleSound() {
    if (!CW.sound) return;
    CW.sound.setEnabled(!CW.sound.enabled());
    updateSoundBtn();
  }
  function initStoryControls() {
    $('story-next').addEventListener('click', () => { if (!state.suppress) go(state.idx + 1); state.suppress = false; });
    $('story-prev').addEventListener('click', () => { if (!state.suppress) go(state.idx - 1); state.suppress = false; });
    $('story-pause').addEventListener('click', () => { state.paused = !state.paused; updatePauseBtn(); });
    $('story-close').addEventListener('click', openReport);
    // Browsers allow sound only after the visitor taps or types: unlock on the first one.
    if (CW.sound) {
      ['pointerdown', 'keydown'].forEach(t => document.addEventListener(t, () => CW.sound.unlock(), true));
      const sb = $('story-sound');
      if (sb) sb.addEventListener('click', ev => { ev.stopPropagation(); toggleSound(); });
      updateSoundBtn();
    }
    let holdT = null;
    const story = document.querySelector('.story');
    story.addEventListener('pointerdown', ev => {
      if (ev.target.closest('.panel, .hold, a, button, .icon-btn, .cwb-player, input')) return;
      holdT = setTimeout(() => { state.holding = true; state.suppress = true; }, 220);
    });
    const release = () => { clearTimeout(holdT); state.holding = false; };
    story.addEventListener('pointerup', release);
    story.addEventListener('click', ev => { if (ev.target.closest('a.face')) { state.paused = true; updatePauseBtn(); } });
    story.addEventListener('pointercancel', release);
    story.addEventListener('pointerleave', release);
    // pause while reading a chart
    story.addEventListener('pointerover', ev => { if (ev.target.closest('.panel, .hold')) state.holding = true; });
    story.addEventListener('pointerout', ev => { if (ev.target.closest('.panel, .hold') && !(ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest('.panel, .hold'))) state.holding = false; });
    document.addEventListener('keydown', ev => {
      if ($('view-story').hidden) return;
      if (ev.target.closest && ev.target.closest('svg, input, select, .cwb')) return;
      if (ev.key === 'ArrowRight' || ev.key === ' ') { ev.preventDefault(); go(state.idx + 1); }
      else if (ev.key === 'ArrowLeft') { ev.preventDefault(); go(state.idx - 1); }
      else if (ev.key === 'p' || ev.key === 'P') { state.paused = !state.paused; updatePauseBtn(); }
      else if (ev.key === 'm' || ev.key === 'M') toggleSound();
      else if (ev.key === 'Escape') openReport();
    });
  }
  function openReport() {
    cancelAnimationFrame(state.timer);
    leaveCard();
    show('report');
    // charts measure their container, so draw them once the report is visible
    requestAnimationFrame(() => (state.reportDraw || []).forEach(f => f()));
  }

  /* ---------------- full report ---------------- */
  function rcard(cls, title, sub) {
    const c = h('section', 'r-card ' + (cls || ''));
    c.appendChild(h('h3', 'r-title', title));
    if (sub) c.appendChild(h('p', 'r-sub', sub));
    return c;
  }
  function section(grid, nav, id, title, sub) {
    const s = h('div', 'r-section');
    s.id = 'r-' + id;
    append(s, h('h2', null, title), sub ? h('p', null, sub) : null);
    grid.appendChild(s);
    const a = h('a', null, title);
    a.href = '#r-' + id;
    nav.appendChild(a);
  }
  function stat(label, value, sub, hero) {
    const s = h('div', 'stat' + (hero ? ' hero-stat' : ''));
    append(s, h('div', 's-label', label), h('div', 's-value', value), sub ? h('div', 's-sub', sub) : null);
    return s;
  }
  function kv(pairs) {
    const dl = h('dl', 'kv');
    pairs.filter(Boolean).forEach(([k, v]) => append(dl, h('dt', null, k), h('dd', null, v)));
    return dl;
  }
  function chartSlot(parent, draw) {
    const slot = h('div');
    parent.appendChild(slot);
    state.reportDraw.push(() => draw(slot));
    return slot;
  }

  function buildReport(R) {
    const root = $('report');
    root.textContent = '';
    state.reportDraw = [];
    const main = R.classes[0];

    // header
    const head = h('header', 'r-head');
    const id = h('div', 'r-id');
    id.appendChild(face(R.user, 64, { cls: 'me' }));
    const idt = h('div');
    append(idt, h('h1', null, R.user + '’s ' + R.year + ' in chess'),
      h('p', null, siteName(R.site) + ' · ' + (R.partialYear ? 'January to ' + fmtDate(R.through) : 'the full year') + ' · ' + plural(R.totals.games, 'game') + (R.tz ? ' · times in ' + R.tz : '')));
    id.appendChild(idt);
    const acts = h('div', 'r-actions');
    const b1 = h('button', 'btn-primary', 'Replay the story'); b1.addEventListener('click', () => { show('story'); go(0); });
    const b2 = h('button', 'btn-ghost', 'Save share image'); b2.addEventListener('click', () => saveShareImage(R, b2));
    const b3 = h('button', 'btn-ghost', 'Copy link'); b3.addEventListener('click', copyLink);
    const b4 = h('button', 'btn-ghost', 'Another player'); b4.addEventListener('click', () => { history.replaceState(null, '', location.pathname); show('start'); });
    append(acts, b1, b2, window.CW_SNAPSHOT ? null : b3, window.CW_SNAPSHOT ? null : b4);
    append(head, id, acts);
    root.appendChild(head);
    const nav = h('nav', 'r-nav');
    nav.setAttribute('aria-label', 'Report sections');
    root.appendChild(nav);

    const grid = h('div', 'r-grid');
    root.appendChild(grid);

    /* overview */
    section(grid, nav, 'overview', 'Overview');
    const ov = rcard('', 'The year at a glance');
    append(ov, append(h('div', 'tiles'),
      stat('Games', fmt(R.totals.games), R.totals.w + 'W ' + R.totals.d + 'D ' + R.totals.l + 'L', true),
      stat('Win rate', pct(R.totals.winRate), 'score ' + pct(R.totals.score) + ' (draws count half)'),
      stat('Hours played', fmt(R.totals.hours), 'live games'),
      stat('Days played', fmt(R.totals.daysPlayed), Math.round(R.totals.perDay) + ' games a day when you played'),
      stat('Opponents', fmt(R.totals.opponents), pct(R.oneAndDone / Math.max(1, R.totals.opponents)) + ' played once'),
      stat('Moves made', fmt(R.totals.myMoves), 'about ' + Math.round(R.fun.avgMoves) + ' a game')));
    grid.appendChild(ov);
    if (R.persona && R.persona.all && R.persona.all.length) {
      const P = R.persona;
      const pc = rcard('', 'Your chess personality: ' + P.title + (P.match != null ? ' (' + pctMatch(P.match) + ' match)' : ''),
        'Each title is one number from your games, scored from an ordinary player (0%) to the textbook case (90%); beyond that it creeps toward 99%. Those reference points are our judgement calls, not site-wide statistics. A title needs a 40% match to be yours; titles without enough games to judge are left out.');
      pc.appendChild(matchBars(P.all, P.key, { why: 'all', cls: 'cols', now: true }));
      grid.appendChild(pc);
    }
    if (R.style && CW.charts.styleMap) {
      const SM = R.style, reg = CW.style.region(SM), pros = placedPros(R), near = CW.style.closest(SM, pros);
      const sc = rcard('', 'Your style map: ' + reg.name, methodNote(R));
      const wrap = h('div', 'map-report');
      const mapBox = h('div', 'map-box');
      const side = h('div', 'map-side');
      append(side, rich('map-sum', styleLine(SM)));
      ['wild', 'speed'].forEach(k => {
        const ax = SM[k], title = AXIS_HOW[k].title;
        const t = h('table', 'parts');
        const head = h('tr');
        ['', 'You', 'Typical', 'Percentile'].forEach(x => head.appendChild(h('th', null, x)));
        t.appendChild(append(h('thead'), head));
        const tb = h('tbody');
        ax.parts.forEach(pt => {
          const row = h('tr');
          const lab = h('td', null, pt.label + (pt.weight < 0 ? ' (counts the other way)' : pt.weight !== 1 ? ' (half weight)' : ''));
          const bar = h('td', 'pctl');
          const track = append(h('span', 'pt-track'), h('i'));
          track.firstChild.style.width = Math.round(pt.pct) + '%';
          append(bar, track, h('span', null, pct99(pt.pct)));
          append(row, lab, h('td', null, CW.style.show(pt.fmt, pt.mean)), h('td', null, CW.style.show(pt.fmt, pt.mu)), bar);
          tb.appendChild(row);
        });
        t.appendChild(tb);
        append(side, h('h4', null, title + ': ' + ordinal(pct99(ax.pct)) + ' percentile'), h('p', 'axis-how', AXIS_HOW[k].long), t);
      });
      if (near.length) {
        const ol = h('ol', 'near-list');
        near.slice(0, 5).forEach(p => ol.appendChild(append(h('li'), h('b', null, p.name), h('span', null, ' closer than ' + pct99(p.closer * 100) + '% of players at your level · ' + p.region.replace(/^The /, '')))));
        append(side, h('h4', null, 'Best style matches'), ol);
      }
      append(wrap, mapBox, side);
      sc.appendChild(wrap);
      const drawMap = () => C.styleMap(mapBox, mapMe(R, SM, reg), mapFaces(near), { labels: near.slice(0, 5).map(p => p.id), accent: '#34d399', max: 460 });
      state.reportDraw.push(drawMap);
      state.proWatch.add(() => { if (mapBox.firstChild) drawMap(); });
      grid.appendChild(sc);
    }
    const tcCard = rcard('half', 'What you played', 'Share of games by time control.');
    chartSlot(tcCard, slot => C.classBar(slot, R.classes));
    tcCard.appendChild(C.table(['Time control', 'Games', 'Share', 'Win rate', 'Hours', 'Usual clock'], R.classes.map(c => [c.label, fmt(c.games), pct(c.share), pct(c.winRate), fmt(c.hours), c.topTc])));
    grid.appendChild(tcCard);
    const resCard = rcard('half', 'Results', 'Wins, draws and losses, then by colour.');
    chartSlot(resCard, slot => C.wdlBar(slot, R.totals));
    resCard.appendChild(kv([
      ['As White', R.color.white.w + 'W ' + R.color.white.d + 'D ' + R.color.white.l + 'L · ' + pct(R.color.white.winRate)],
      ['As Black', R.color.black.w + 'W ' + R.color.black.d + 'D ' + R.color.black.l + 'L · ' + pct(R.color.black.winRate)],
      R.expected ? ['Score vs Elo expectation', pct(R.expected.score) + ' vs ' + pct(R.expected.expected)] : null
    ]));
    grid.appendChild(resCard);

    /* rating */
    section(grid, nav, 'rating', 'Rating', 'After every rated game, per time control.');
    if (R.ratingSeries.length) {
      const rc = rcard('', 'Rating over the year', 'Your rating after every rated game' + (R.ratingSeries.some(s => s.points.length > 1000) ? ' (daily close)' : '') + '. Hover or focus the chart and use the arrow keys to step through days.');
      chartSlot(rc, slot => C.ratingLines(slot, R.ratingSeries, { year: R.year, height: 300, peak: true }));
      rc.appendChild(C.table(['Time control', 'Games', 'Start', 'End', 'Change', 'Peak', 'Low', 'Performance', 'All-time best'], R.classes.map(c => [c.label, fmt(c.games), fmt(c.start), fmt(c.end), c.change != null ? signed(c.change) : '', c.peak ? fmt(c.peak.rating) + ' (' + fmtDate(c.peak.end) + ')' : '', c.low ? fmt(c.low.rating) + ' (' + fmtDate(c.low.end) + ')' : '', c.perf ? fmt(c.perf) : '', c.allTime ? fmt(c.allTime.rating) + (c.allTime.date ? ' (' + new Date(c.allTime.date).getFullYear() + ')' : '') : ''])));
      grid.appendChild(rc);
    }
    const rk = rcard('half', 'Climbs, slides and performance', 'Performance rating = average opponent rating before the game, plus 400 × (wins − losses) ÷ games. Rated games against people only.');
    rk.appendChild(kv([].concat(...R.classes.filter(c => c.games >= 10).map(c => [
      c.climb ? [c.label + ': biggest climb', signed(c.climb.gain) + ' (' + fmt(c.climb.from.rating) + ' ' + fmtDate(c.climb.from.end) + ' → ' + fmt(c.climb.to.rating) + ' ' + fmtDate(c.climb.to.end) + ')'] : null,
      c.slide ? [c.label + ': biggest slide', signed(-c.slide.drop) + ' (' + fmtDate(c.slide.from.end) + ' → ' + fmtDate(c.slide.to.end) + ')'] : null,
      c.perf ? [c.label + ': performance', fmt(c.perf)] : null,
      c.allTime ? [c.label + ': all-time best', c.newBest ? fmt(c.allTime.rating) + ', set this year' : fmt(c.allTime.rating) + (c.allTime.date ? ' (' + fmtDate(c.allTime.date) + ' ' + new Date(c.allTime.date).getFullYear() + ')' : '')] : null,
      c.percentile != null ? [c.label + ': percentile', 'better than ' + Math.round(c.percentile) + '% of ' + siteName(R.site) + ' players'] : null
    ]))));
    grid.appendChild(rk);
    const mc = rcard('half', 'Month by month', 'Games each month. Hover a month for its record, rating change and performance.');
    chartSlot(mc, slot => C.columns(slot, monthRows(R, false), { height: 200, label: 'Games each month' }));
    mc.appendChild(C.table(['Month', 'Games', 'W', 'D', 'L', 'Win rate', 'Rating', 'Performance' + (R.topClass ? ' (' + R.topClass.label.toLowerCase() + ')' : ''), 'Hours'], R.months.filter(m => m.games).map(m => [monthName(m.month), fmt(m.games), m.w, m.d, m.l, pct(m.w / m.games), signed(m.delta), m.perf ? fmt(m.perf) : '', fmt(m.hours)])));
    grid.appendChild(mc);

    /* calendar */
    section(grid, nav, 'calendar', 'Calendar');
    const cal = rcard('', 'Every day of ' + R.year, 'One square per day, shaded by how many games you played.');
    chartSlot(cal, slot => C.calendarMonths(slot, R.calendar, R.year, { maxCell: 16 }));
    cal.appendChild(kv([
      R.bestDay ? ['Best day', fmtDay(R.bestDay.day) + ' · ' + signed(R.bestDay.delta) + ' · ' + R.bestDay.w + 'W ' + R.bestDay.d + 'D ' + R.bestDay.l + 'L'] : null,
      R.worstDay ? ['Worst day', fmtDay(R.worstDay.day) + ' · ' + signed(R.worstDay.delta) + ' · ' + R.worstDay.w + 'W ' + R.worstDay.d + 'D ' + R.worstDay.l + 'L'] : null,
      ['Busiest day', fmtDay(R.busiestDay.day) + ' · ' + plural(R.busiestDay.games, 'game')],
      R.dayStreak ? ['Longest streak of days', R.dayStreak.n + ' (' + fmtDay(R.dayStreak.from) + ' to ' + fmtDay(R.dayStreak.to) + ')'] : null,
      R.streaks.win ? ['Longest winning streak', R.streaks.win.n + ' games'] : null,
      R.streaks.loss ? ['Longest losing streak', R.streaks.loss.n + ' games'] : null
    ]));
    const days = Object.keys(R.calendar).sort();
    cal.appendChild(C.table(['Day', 'Games', 'W', 'D', 'L', 'Rating'], days.map(k => { const d = R.calendar[k]; return [k, d.games, d.w, d.d, d.l, d.hasDelta ? signed(d.delta) : '']; })));
    grid.appendChild(cal);

    /* openings */
    section(grid, nav, 'openings', 'Openings', 'Each board shows the position your games most often reached.');
    ['white', 'black'].forEach(col => {
      const list = R.openings[col];
      if (!list.length) return;
      const oc = rcard('half', 'Openings as ' + capital(col), 'Opening families by games played. Names come from the site and describe both sides’ moves.');
      const boards = h('div', 'op-boards');
      list.filter(o => o.line && o.line.length >= 2).slice(0, 3).forEach(o => miniBoard(boards, { moves: o.line, flip: col === 'black', name: o.name, sub: openingSub(o), line: lineText(o.line) }));
      if (boards.children.length) oc.appendChild(boards);
      chartSlot(oc, slot => C.hbars(slot, openingRows(list.slice(0, 8))));
      oc.appendChild(C.table(['Opening', 'Games', 'W', 'D', 'L', 'Win rate', 'Rating', 'Accuracy', 'Usual moves', 'Most common line'], list.slice(0, 25).map(o => [o.name, o.games, o.w, o.d, o.l, pct(o.winRate), o.rating ? signed(o.rating) : '', o.accuracy ? o.accuracy.toFixed(1) : '', lineText(o.line), o.topVariation])));
      if (col === 'white' && R.firstMoves.length) oc.appendChild(kv(R.firstMoves.slice(0, 4).map(f => ['1.' + f.move, plural(f.games, 'game') + ' · ' + pct(f.winRate) + ' won'])));
      if (col === 'black') oc.appendChild(kv(Object.keys(R.replies).filter(k => R.replies[k][0].games >= 5).map(k => ['vs 1.' + k, '1...' + R.replies[k][0].move + ' (' + R.replies[k][0].games + ' games, ' + pct(R.replies[k][0].winRate) + ' won)'])));
      grid.appendChild(oc);
    });

    /* games of the year */
    const feats = featured(R);
    if (feats.length) {
      section(grid, nav, 'games', 'Games of the year', 'Click a board to play it, use the arrow keys to step, or save any game as a GIF.');
      const gg = h('div', 'games-grid');
      feats.forEach(f => {
        const gc = h('article', 'game-card');
        append(gc, h('div', 'g-tag', f.label),
          append(h('div', 'g-head'), face(f.g.opp, 36, { label: false }), h('h3', null, (f.g.result === 'win' ? 'Won' : f.g.result === 'loss' ? 'Lost' : 'Drew') + ' vs ' + f.g.opp)),
          h('p', 'g-sub', f.sub + ' ' + capital(f.g.timeClass) + ', ' + fmtDate(f.g.end) + '.'));
        BD.player(gc, asGame(f.g), { at: f.g.san.length, totalMs: 12000, gif: gifMeta(R, f.g, f.label) });
        gc.appendChild(append(h('div', 'g-link'), gameLink(f.g)));
        gg.appendChild(gc);
      });
      grid.appendChild(gg);
    }

    /* checkmates */
    if (R.mates && (R.mates.given || R.mates.taken)) {
      section(grid, nav, 'mates', 'Checkmates', 'Every checkmate replayed and classified.');
      const m = R.mates;
      const mk = rcard('', 'Where the kings fell', 'Squares where kings were checkmated, with your side of the board at the bottom (games as Black are mirrored top to bottom). Hover a square for the count.');
      const duo = h('div', 'heat-duo');
      const a = h('div'), b = h('div');
      a.appendChild(h('h4', null, 'Your opponents’ kings · ' + plural(m.given, 'mate')));
      b.appendChild(h('h4', null, 'Your king · ' + plural(m.taken, 'mate')));
      BD.heat(a, m.squares, { ramp: C.COLORS.ramp, label: 'Squares where you checkmated your opponents', unit: 'mates', squareNote: '(your side at the bottom)' });
      BD.heat(b, m.squaresTaken, { ramp: C.COLORS.ramp, label: 'Squares where your king was checkmated', unit: 'mates', squareNote: '(your side at the bottom)' });
      append(duo, a, b);
      mk.appendChild(duo);
      const patRow = (o) => PATTERN_ORDER.filter(p => o[p]).map(p => PATTERN[p] + ' ' + o[p]).join(' · ') || 'none of the named patterns';
      mk.appendChild(kv([
        ['Checkmates given / taken', fmt(m.given) + ' / ' + fmt(m.taken)],
        R.fun.mateBy.length ? ['Your mates by piece', R.fun.mateBy.map(x => x.name + ' ' + x.n).join(', ')] : null,
        ['Patterns you delivered', patRow(m.patterns)],
        ['Patterns you walked into', patRow(m.patternsTaken)],
        R.fun.fastestMate ? ['Fastest checkmate', moveCount(R.fun.fastestMate) + ' moves vs ' + R.fun.fastestMate.opp] : null,
        R.fun.fastestMated ? ['Fastest time you were mated', R.fun.fastestMated.moves + ' moves vs ' + R.fun.fastestMated.opp] : null
      ]));
      const sq = (arr) => arr.map((v, s) => [BD.sqName(s), v]).filter(x => x[1]).sort((x, y) => y[1] - x[1]);
      mk.appendChild(C.table(['Square', 'Your mates'], sq(m.squares)));
      mk.appendChild(C.table(['Square', 'Mates against you'], sq(m.squaresTaken)));
      grid.appendChild(mk);
    }

    /* habits */
    section(grid, nav, 'habits', 'Habits', 'When you play, how long you sit, and how games end.');
    const when = rcard('half', 'When you play', 'Games by weekday and the hour they started (your time zone).');
    chartSlot(when, slot => C.heatGrid(slot, R.grid));
    when.appendChild(C.table(['Hour', 'Games', 'Win rate', 'Rating'], R.hours.map(x => [C.hourLabel(x.hour), x.games, x.games ? pct(x.w / x.games) : '', x.games ? signed(x.rating || 0) : ''])));
    grid.appendChild(when);
    const parts = rcard('half', 'Time of day', 'Bars show win rate; the list adds the rating each part of the day gained or cost.');
    chartSlot(parts, slot => C.hbars(slot, R.dayParts.map(p => ({ label: p.label + ' (' + p.hint + ')', value: p.winRate || 0, display: pct(p.winRate), sub: plural(p.games, 'game'), color: C.COLORS.win })).concat(
      [{ label: 'Weekdays', value: R.weekday.winRate || 0, display: pct(R.weekday.winRate), sub: plural(R.weekday.games, 'game'), color: C.COLORS.win },
        { label: 'Weekends', value: R.weekend.winRate || 0, display: pct(R.weekend.winRate), sub: plural(R.weekend.games, 'game'), color: C.COLORS.win }]), { max: 1 }));
    parts.appendChild(kv(R.dayParts.map(p => [p.label + ' rating', signed(p.rating) + ' over ' + plural(p.games, 'game')])));
    grid.appendChild(parts);
    const ses = rcard('half', 'Sessions and tilt', 'A session ends after a 20-minute break. "Vs expected" is your score minus the Elo-expected score, which removes matchmaking effects.');
    chartSlot(ses, slot => C.columns(slot, R.sessions.byPosition.map(b => ({ label: 'Game ' + b.label, value: b.winRate || 0, color: C.COLORS.win, tip: [{ value: pct(b.winRate), label: 'won' }, { value: plural(b.games, 'game'), label: '' }, b.vsExpected != null ? { value: signed(b.vsExpected * 100), label: 'points vs expected' } : null].filter(Boolean) })), { height: 180, percent: true, label: 'Win rate by game number in a session' }));
    const xs = o => pct(o.winRate) + ' (' + plural(o.games, 'game') + (o.vsExpected != null ? ', ' + signed(o.vsExpected * 100) + ' vs expected' : '') + ', ' + signed(o.rating) + ' rating)';
    ses.appendChild(kv([
      ['Sessions', fmt(R.sessions.count) + ', about ' + R.sessions.avgGames.toFixed(1) + ' games each'],
      R.sessions.longest ? ['Longest', plural(R.sessions.longest.games, 'game') + ' on ' + fmtDate(R.sessions.longest.start)] : null,
      ['After a win', xs(R.sessions.afterWin)],
      ['After a loss', xs(R.sessions.afterLoss)],
      R.sessions.afterTwoLosses.games ? ['After two losses in a row', xs(R.sessions.afterTwoLosses)] : null
    ]));
    grid.appendChild(ses);
    const clk = rcard('half', 'The clock');
    clk.appendChild(kv([
      ['Opponents flagged', fmt(R.clock.flagged)],
      ['Times you were flagged', fmt(R.clock.gotFlagged)],
      ['Time scrambles (W-D-L)', R.clock.scrambles.w + '-' + R.clock.scrambles.d + '-' + R.clock.scrambles.l],
      ['Clock left in wins', pct(R.clock.avgClockLeftWin)],
      ['Clock left in losses', pct(R.clock.avgClockLeftLoss)]
    ].concat(R.clock.openingShare.map(x => ['Clock used by move 10, ' + x.label.toLowerCase(), pct(x.share)]))));
    grid.appendChild(clk);
    const end = rcard('third', 'How games ended');
    const hw = (o, labels) => Object.keys(o).sort((a, b) => o[b] - o[a]).map(k => [labels + (howWord[k] || k), fmt(o[k])]);
    end.appendChild(kv([].concat(hw(R.how.win, 'Won by '), hw(R.how.loss, 'Lost by '), hw(R.how.draw, 'Drawn by '))));
    grid.appendChild(end);
    const mat = rcard('third', 'Material swings', 'Counted only when the swing held for a move, so trades do not count.');
    mat.appendChild(kv([
      ['Comebacks (won from a rook down)', fmt(R.material.comebacks)],
      R.material.biggestComeback ? ['Biggest comeback', 'down ' + R.material.biggestComeback.down + ' vs ' + R.material.biggestComeback.opp] : null,
      ['Thrown (not won from a rook up)', fmt(R.material.blown) + ' (' + R.material.blownLosses + ' lost, ' + R.material.blownDraws + ' drawn)'],
      R.material.blownRating ? ['Rating lost in thrown games', signed(R.material.blownRating)] : null,
      ['Flagged while ahead on material', fmt(R.material.flaggedWhileAhead)],
      ['Won on time while behind on material', fmt(R.material.winsWhileBehindOnTime)],
      ['Stalemated a lost opponent', fmt(R.material.stalemateWhileWinning)],
      ['Escaped by stalemate', fmt(R.material.stalemateEscapes)]
    ]));
    grid.appendChild(mat);
    const fun = rcard('third', 'Odds and ends');
    const f = R.fun;
    fun.appendChild(kv([
      ['En passant captures', fmt(f.enPassant)],
      ['Promotions', fmt(f.promotions) + (f.underpromotions ? ' (' + f.underpromotions + ' under)' : '')],
      f.castledShare != null ? ['Castled', pct(f.castledShare) + ' of games, ' + pct(f.queensideShare) + ' queenside'] : null,
      f.castledShare != null ? ['Win rate castled / not', pct(f.castledWdl.winRate) + ' / ' + pct(f.notCastledWdl.winRate)] : null,
      f.captured ? ['Pieces you captured', fmt(f.captured.q) + ' Q · ' + fmt(f.captured.r) + ' R · ' + fmt(f.captured.b) + ' B · ' + fmt(f.captured.n) + ' N · ' + fmt(f.captured.p) + ' P'] : null,
      f.checks != null ? ['Checks you gave', fmt(f.checks)] : null,
      R.queens && R.queens.traded.games ? ['Win rate, queens traded early / kept', pct(R.queens.traded.winRate) + ' / ' + pct(R.queens.kept.winRate)] : null,
      f.farthestKing ? ['Farthest king walk', ordinal(f.farthestKing.rank) + ' rank vs ' + f.farthestKing.opp] : null,
      ['Longest game', moveCount(f.longestGame) + ' moves vs ' + f.longestGame.opp],
      f.longestTime ? ['Longest game by time', duration(f.longestTime.duration / 60000) + ' vs ' + f.longestTime.opp] : null,
      R.accuracy ? ['Average accuracy', R.accuracy.avg.toFixed(1) + '% over ' + plural(R.accuracy.n, 'analysed game')] : null,
      R.accuracy && R.accuracy.bestWin ? ['Cleanest win', R.accuracy.bestWin.accuracy.toFixed(1) + '% vs ' + R.accuracy.bestWin.opp] : null,
      R.analysis ? ['Blunders / mistakes / inaccuracies', fmt(R.analysis.blunder) + ' / ' + fmt(R.analysis.mistake) + ' / ' + fmt(R.analysis.inaccuracy) + ' in ' + plural(R.analysis.n, 'analysed game')] : null,
      R.analysis && R.analysis.acpl != null ? ['Average centipawn loss', fmt(R.analysis.acpl)] : null
    ]));
    grid.appendChild(fun);

    /* opponents */
    section(grid, nav, 'opponents', 'Opponents');
    if (R.nemesis || R.victim || (R.faces && R.faces.length >= 6)) {
      const fc = rcard('', 'Face to face', 'Your nemesis and favourite opponent are among players you met at least three times. Below them, the people you played most this year.');
      const rec = o => o.w + '-' + o.d + '-' + o.l + ' (W-D-L) in ' + plural(o.games, 'game');
      if (R.nemesis || R.victim) {
        const duo = h('div', 'portrait-duo');
        if (R.nemesis) duo.appendChild(portrait(R.nemesis.name, 'Nemesis', rec(R.nemesis), false));
        if (R.victim) duo.appendChild(portrait(R.victim.name, 'Favourite opponent', rec(R.victim), true));
        fc.appendChild(duo);
      }
      if (R.faces && R.faces.length >= 6) {
        const wall = h('div', 'face-grid');
        R.faces.forEach(o => wall.appendChild(append(h('div', 'fg-item'), face(o.name, 48), h('div', 'fg-name', o.name), h('div', 'fg-sub', plural(o.games, 'game')))));
        fc.appendChild(wall);
      }
      grid.appendChild(fc);
    }
    const opp = rcard('half', 'Who you played', fmt(R.totals.opponents) + ' different opponents; ' + fmt(R.oneAndDone) + ' of them exactly once.');
    chartSlot(opp, slot => C.hbars(slot, R.opponents.slice(0, 8).map(o => ({ label: o.name, value: o.games, sub: o.w + '-' + o.d + '-' + o.l, tip: [{ value: fmt(o.games), label: 'games' }, { value: o.w + 'W ' + o.d + 'D ' + o.l + 'L', label: '' }] }))));
    opp.appendChild(kv([
      R.nemesis ? ['Nemesis', R.nemesis.name + ' (' + R.nemesis.w + '-' + R.nemesis.d + '-' + R.nemesis.l + ')'] : null,
      R.victim ? ['Favourite opponent', R.victim.name + ' (' + R.victim.w + '-' + R.victim.d + '-' + R.victim.l + ')'] : null,
      R.rematch && R.rematch.bestDayGames > 2 ? ['Most games vs one player in a day', R.rematch.name + ', ' + R.rematch.bestDayGames + ' on ' + fmtDay(R.rematch.bestDay)] : null,
      R.biggestUpset ? ['Biggest upset win', R.biggestUpset.opp + ' (' + fmt(R.biggestUpset.oppPre) + ', +' + R.biggestUpset.gap + ')'] : null,
      R.highestScalp ? ['Highest-rated win', R.highestScalp.opp + ' (' + fmt(R.highestScalp.oppPre) + ')'] : null,
      R.worstUpsetLoss ? ['Biggest upset loss', R.worstUpsetLoss.opp + ' (' + fmt(R.worstUpsetLoss.oppPre) + ', ' + R.worstUpsetLoss.gap + ')'] : null
    ]));
    grid.appendChild(opp);
    const vs = rcard('half', 'Against stronger and weaker players', 'Win rate by the rating gap before the game. Ratings estimated from the site’s post-game numbers.');
    chartSlot(vs, slot => C.hbars(slot, R.vsStrength.map(b => ({ label: 'Opponent ' + b.label, value: b.winRate || 0, display: b.games ? pct(b.winRate) : 'n/a', sub: plural(b.games, 'game'), color: C.COLORS.win })), { max: 1 }));
    grid.appendChild(vs);
    if ((R.oppAll || []).length >= 10 && CW.people) {
      const wc = rcard('', 'Around the world', 'Your record against each country, from opponents whose profiles list one. Profiles are looked up one at a time in the background and kept in this browser for 30 days.');
      const body = h('div');
      wc.appendChild(body);
      let meter = null;
      const draw = () => {
        // until every lookup is in, only progress: a table that re-sorts itself as you read it helps nobody
        if (!state.peopleDone) {
          if (!meter) {
            meter = lookupMeter();
            append(body, h('p', 'r-sub', 'Looking up where your opponents are from, one profile at a time. The table appears once they are all in, so its numbers do not shift while you read them.'), meter.node);
          }
          meter.set(lookupProgress());
          return;
        }
        state.peopleWatch.delete(draw);
        const S = countryStats(R);
        body.textContent = '';
        append(body, h('p', 'r-sub', countrySource(S, R.site)));
        if (!S.list.length) return;
        const t = C.table(['Country', 'Players', 'Games', 'W', 'D', 'L', 'Score'], S.list.map(k => [k.name, k.players, k.games, k.w, k.d, k.l, pct((k.w + k.d / 2) / k.games)]));
        t.open = true;
        body.appendChild(t);
        if (S.titled.length) body.appendChild(h('p', 'r-sub', 'Titled players you beat: ' + S.titled.slice(0, 12).map(x => x.title + ' ' + x.name + (x.w > 1 ? ' (' + x.w + ')' : '')).join(', ') + (S.titled.length > 12 ? ', and ' + (S.titled.length - 12) + ' more' : '') + '.'));
      };
      draw();
      if (!state.peopleDone) state.peopleWatch.add(draw);
      grid.appendChild(wc);
    }

    /* coach */
    const notes = window.CW_NOTES;
    if (R.insights.length || (notes && notes.report)) section(grid, nav, 'coach', 'Coach’s notes');
    if (R.insights.length) {
      const nc = rcard('', 'Patterns in your games', 'Shown only when the sample is big enough. Correlation, not proof.');
      const list = h('div', 'r-notes');
      R.insights.forEach(n => {
        const box = h('div', 'r-note ' + n.kind + (n.board ? ' has-board' : ''));
        const text = h('div');
        append(text, h('div', 'tag', n.kind === 'leak' ? 'Fix this' : n.kind === 'tip' ? 'Try this' : 'Keep this'), h('h3', null, n.title), h('p', null, n.body));
        box.appendChild(text);
        if (n.board) BD.still(box, { moves: n.board.moves, flip: n.board.flip, small: true });
        list.appendChild(box);
      });
      nc.appendChild(list);
      grid.appendChild(nc);
    }
    if (notes && notes.report) {
      const pc = rcard('', notes.title || 'Notes', notes.subtitle || null);
      const body = h('div', 'personal-notes');
      body.innerHTML = notes.report; // owner-written notes file, not API data
      upgradeNoteBoards(body);
      pc.appendChild(body);
      grid.appendChild(pc);
    }

    /* share */
    section(grid, nav, 'share', 'Share');
    const sh = rcard('', 'Share it', R.persona ? 'Your chess personality: ' + R.persona.title + '. ' + R.persona.line : null);
    const prev = h('div', 'share-preview');
    const share = drawShareCard(R);
    const btn = h('button', 'btn-primary', 'Save image');
    btn.addEventListener('click', () => saveShareImage(R, btn));
    append(prev, share.canvas, append(h('div', 'cta-row'), btn));
    sh.appendChild(prev);
    grid.appendChild(sh);

    const foot = h('p', 'r-foot');
    foot.textContent = 'How the numbers work: ratings are the site’s rating after each game. Times use ' + (R.tz || 'your') + ' time. Material swings, checkmate patterns and opening lines come from replaying every move. ' +
      'A time scramble is a game where both clocks ended under 5s (bullet), 15s (blitz) or 30s (rapid). ' +
      (R.skipped && R.skipped.variant ? R.skipped.variant + ' variant games (Chess960 and others) were left out. ' : '') +
      'Pieces: “Celtic” by Maurizio Monge (MIT). Flags: Twemoji (CC BY 4.0). Not affiliated with Chess.com, Lichess or Spotify.';
    root.appendChild(foot);
  }

  // Notes HTML can hold <figure data-moves="e4 e5" data-flip data-arrows="e7e5,d2d4!" data-animate>.
  function upgradeNoteBoards(rootEl) {
    rootEl.querySelectorAll('[data-moves]').forEach(fig => {
      const slot = h('div');
      fig.insertBefore(slot, fig.firstChild);
      const moves = fig.getAttribute('data-moves').trim().split(/\s+/);
      const flip = fig.hasAttribute('data-flip');
      if (fig.hasAttribute('data-animate')) {
        const from = +(fig.getAttribute('data-from') || 0);
        BD.player(slot, { moves: moves, color: flip ? 'black' : 'white' }, { speed: 1100, from: from, at: moves.length });
      } else {
        const arrows = (fig.getAttribute('data-arrows') || '').split(/[\s,]+/).filter(Boolean).map(a => ({ from: a.slice(0, 2), to: a.slice(2, 4), bad: a[4] === '!' }));
        BD.still(slot, { moves: moves, flip: flip, arrows: arrows });
      }
    });
  }

  function copyLink() {
    const url = location.href;
    (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => toast('Link copied'), () => prompt('Copy this link', url));
  }
  function toast(msg) {
    const t = h('div', 'toast', msg);
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 1800);
  }

  /* ---------------- share image (1080 x 1920) ---------------- */
  function drawShareCard(R) {
    const W = 1080, H = 1920;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', 'Share image: ' + R.user + '’s ' + R.year + ' in chess');
    const x = cv.getContext('2d');
    const font = (w, s) => w + ' ' + s + 'px ' + FONT;
    const main = R.classes[0];
    const g = R.biggestUpset || R.highestScalp || (R.mates && R.mates.showcase) || R.fun.fastestMate;
    const paintText = () => {
      const bg = x.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#15171d'); bg.addColorStop(1, '#0a0b0e');
      x.fillStyle = bg; x.fillRect(0, 0, W, H);
      const glow = x.createRadialGradient(W, 0, 0, W, 0, 900);
      glow.addColorStop(0, 'rgba(52,211,153,0.28)'); glow.addColorStop(1, 'rgba(52,211,153,0)');
      x.fillStyle = glow; x.fillRect(0, 0, W, H);
      x.textBaseline = 'alphabetic'; x.textAlign = 'left';
      x.fillStyle = '#34d399';
      x.font = font(700, 30);
      x.fillText(((R.partialYear ? R.year + ' so far' : String(R.year)) + '  ·  Chess Wrapped').toUpperCase(), 80, 140);
      x.fillStyle = '#ffffff';
      x.font = font(800, fitSize(x, R.user, 740, 112, 56));
      x.fillText(R.user, 80, 262);
      if (R.persona) {
        x.font = font(600, 42); x.fillStyle = '#c7ccd4'; x.fillText(R.persona.title, 80, 330);
        if (R.persona.match != null) { const tw = x.measureText(R.persona.title).width; x.fillStyle = '#34d399'; x.font = font(700, 34); x.fillText(pctMatch(R.persona.match) + ' match', 80 + tw + 24, 330); }
      }
      const cells = [
        ['Games', fmt(R.totals.games)],
        ['Win rate', pct(R.totals.winRate)],
        main ? ['Top format', main.label] : null,
        main && main.peak ? ['Peak ' + main.label.toLowerCase(), fmt(main.peak.rating)] : null,
        R.openings.white[0] ? ['Top opening', R.openings.white[0].name] : null,
        R.streaks.win ? ['Win streak', String(R.streaks.win.n)] : ['Hours', fmt(R.totals.hours)]
      ].filter(Boolean).slice(0, 6);
      cells.forEach(([k, v], i) => {
        const cx = 80 + (i % 2) * 470, cy = 420 + Math.floor(i / 2) * 170;
        x.fillStyle = 'rgba(255,255,255,0.05)';
        roundRect(x, cx, cy, 450, 150, 24); x.fill();
        x.fillStyle = '#a8afbb'; x.font = font(600, 26); x.fillText(k.toUpperCase(), cx + 28, cy + 50);
        x.fillStyle = '#ffffff'; x.font = font(800, fitSize(x, v, 400, 64, 30)); x.fillText(v, cx + 28, cy + 118);
      });
      x.fillStyle = '#7d8492'; x.font = font(600, 28);
      const where = window.CW_SNAPSHOT || location.protocol === 'file:' ? 'Chess Wrapped' : location.host + location.pathname.replace(/\/index\.html$/, '/');
      x.fillText(where + '  ·  ' + siteName(R.site), 80, H - 70);
    };
    // the player's picture (only if its host allows canvas use), else their initials
    const me = person(R.user);
    const loadImg = src => new Promise(res => {
      if (!src) { res(null); return; }
      const im = new Image();
      im.crossOrigin = 'anonymous';
      const t = setTimeout(() => res(null), 3000);
      im.onload = () => { clearTimeout(t); res(im); };
      im.onerror = () => { clearTimeout(t); res(null); };
      im.src = src;
    });
    const drawFace = img => {
      const r = 70, cx = W - 80 - r, cy = 214;
      x.save();
      x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.closePath();
      x.fillStyle = tone(R.user); x.fill(); x.clip();
      if (img) x.drawImage(img, cx - r, cy - r, r * 2, r * 2);
      else { x.fillStyle = '#ffffff'; x.font = font(700, 54); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(initials(R.user), cx, cy + 3); }
      x.restore();
      x.beginPath(); x.arc(cx, cy, r + 3, 0, Math.PI * 2); x.lineWidth = 5; x.strokeStyle = 'rgba(52,211,153,0.55)'; x.stroke();
      x.textAlign = 'left'; x.textBaseline = 'alphabetic';
    };
    paintText();
    drawFace(null);
    const BSZ = 600, BX = (W - BSZ) / 2, BY = 970;
    const ready = Promise.all([document.fonts ? document.fonts.ready : null, BD.loadPieces(), loadImg(me && me.avatar)]).then(([, imgs, av]) => {
      paintText();
      drawFace(av);
      if (!g || !g.san) return;
      const r = BD.line(g.san);
      const last = r.moves[r.moves.length - 1];
      x.fillStyle = 'rgba(0,0,0,0.35)'; roundRect(x, BX - 10, BY - 10, BSZ + 20, BSZ + 20, 18); x.fill();
      BD.paint(x, imgs, BX, BY, BSZ, r.snaps[r.plies], { flip: g.color === 'black', last: last ? [last.from, last.to] : [], check: last && last.check ? r.snaps[r.plies].indexOf(r.plies % 2 === 0 ? 'K' : 'k') : null, font: FONT });
      x.fillStyle = '#34d399'; x.font = font(700, 26); x.textAlign = 'center';
      const label = g === R.biggestUpset ? 'BIGGEST UPSET' : g === R.highestScalp ? 'HIGHEST-RATED WIN' : g === R.fun.fastestMate ? 'FASTEST CHECKMATE' : 'PRETTIEST CHECKMATE';
      x.fillText(label, W / 2, BY + BSZ + 70);
      x.fillStyle = '#ffffff'; x.font = font(700, 36);
      const caption = 'Beat ' + g.opp + (g.oppPre != null ? ' (' + fmt(g.oppPre) + ')' : '') + ' · ' + fmtDate(g.end);
      x.font = font(700, fitSize(x, caption, 900, 36, 24));
      x.fillText(caption, W / 2, BY + BSZ + 118);
      x.textAlign = 'left';
    }).catch(err => console.error(err));
    return { canvas: cv, ready: ready };
  }
  function roundRect(ctx, x, y, w, hgt, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + hgt, r); ctx.arcTo(x + w, y + hgt, x, y + hgt, r);
    ctx.arcTo(x, y + hgt, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function fitSize(ctx, str, maxW, start, min) {
    let s = start;
    while (s > min) {
      ctx.font = '800 ' + s + 'px ' + FONT;
      if (ctx.measureText(str).width <= maxW) break;
      s -= 2;
    }
    return s;
  }
  async function saveShareImage(R, button) {
    if (button) button.disabled = true;
    try {
      const share = drawShareCard(R);
      await share.ready;
      const blob = await new Promise(res => share.canvas.toBlob(res, 'image/png'));
      const name = 'chess-wrapped-' + slug(R.user) + '-' + R.year + '.png';
      const file = new File([blob], name, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && /Mobi|Android/i.test(navigator.userAgent)) {
        try { await navigator.share({ files: [file], title: R.user + '’s ' + R.year + ' in chess' }); return; } catch (e) { /* fall through to download */ }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } finally {
      if (button) button.disabled = false;
    }
  }

  /* ---------------- boot ---------------- */
  initStart();
  initStoryControls();
  let resizeT = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeT);
    resizeT = setTimeout(() => {
      if (!$('view-report').hidden) (state.reportDraw || []).forEach(f => f());
      if (!$('view-story').hidden) { const c = $('story-card').firstChild; if (c && c._enter) { c.querySelectorAll('.panel > div:not(.panel-title)').forEach(d => d.remove()); if (c._leave) c._leave(); c.querySelectorAll('.board-slot').forEach(s => { if (s.querySelector('.cwb-player')) s.textContent = ''; }); c._enter(); } }
    }, 200);
  });

  if (window.CW_SNAPSHOT) {
    const s = window.CW_SNAPSHOT;
    show('load');
    $('load-title').textContent = 'Wrapping ' + s.fetched.user + "'s " + s.year;
    $('load-cancel').hidden = true;
    crunch(s.fetched, s.year).catch(err => { console.error(err); $('error-text').textContent = err.message; show('error'); });
  } else {
    const q = new URLSearchParams(location.search);
    const site = q.get('site'), user = q.get('user'), year = +q.get('year');
    if (user) $('f-user').value = user;
    if (site && CW.sources[site]) document.querySelector('input[name=site][value=' + site + ']').checked = true;
    if (year) $('f-year').value = String(year);
    if (user && CW.sources[site || 'chesscom'] && /^[A-Za-z0-9_-]{2,40}$/.test(user)) run(site || 'chesscom', user, year || +$('f-year').value);
    else show('start');
  }
})();
