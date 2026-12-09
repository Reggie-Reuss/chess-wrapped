/*
 * Chess Wrapped - style map: where a player sits on two axes, and which famous player
 * sits closest. Engine-free: everything comes from moves, clocks and results.
 *
 *   Steady <-> Wild:  checks per move, wins by checkmate, gambits you played, castling on
 *                     opposite sides (half weight), against early queen trades and draws.
 *   Deep <-> Fast:    how fast your time controls are, against the share of your clock used
 *                     by move 10. Only your own choices: wins on time and time scrambles depend
 *                     as much on the opponent (and on lichess arena berserk), so they are
 *                     measured but left off the axis.
 *
 * Every feature is compared with lichess players of the same time control and rating
 * band (tables in js/style-ref.js, built by tools/build-style-ref.mjs from the CC0 lichess
 * database with this same file), shrunk toward the band average when a player has few
 * games, and turned into a z-score. An axis is the weighted mean of its features' z-scores,
 * scaled to unit variance; its percentile is "more than N% of players at your level".
 *
 * Runs in the browser (window.CW.style) and in Node (globalThis.CW.style).
 */
(function (root) {
  'use strict';
  const CW = root.CW = root.CW || {};

  const TC = { bullet: 'bullet', ultrabullet: 'bullet', blitz: 'blitz', rapid: 'rapid', classical: 'rapid' };
  const SCRAMBLE = { bullet: 5, blitz: 15, rapid: 30 }; // seconds left on BOTH clocks at the end
  const BANDS = [1200, 1400, 1600, 1800, 2000, 2200, 2400, 2600];
  const TOP = BANDS[BANDS.length - 1] + '+';
  const bandOf = r => { let b = '<1200'; BANDS.forEach((x, i) => { if (r >= x) b = i === BANDS.length - 1 ? TOP : String(x); }); return b; };
  const bandLabel = b => (b === '<1200' ? 'under 1200' : b === TOP ? TOP : b + '–' + (+b + 199));

  // [feature, weight]; a negative weight means "more of this = the other end of the axis"
  const AXES = {
    wild: [['chk', 1], ['mate', 1], ['gamb', 1], ['opp', 0.5], ['qx', -1], ['draw', -1]],
    speed: [['spd', 1], ['u10', -1]]
  };
  // Bump when a per-game rule changes, so famous players' profiles built with older rules get rebuilt.
  const VERSION = 3;
  const FEATURES = {
    chk: { label: 'Checks per move', fmt: 'rate2' },
    mate: { label: 'Wins by checkmate', fmt: 'pct' },
    gamb: { label: 'Gambits you played', fmt: 'pct' },
    opp: { label: 'Kings castled on opposite sides', fmt: 'pct' },
    qx: { label: 'Queens traded by move 25', fmt: 'pct' },
    draw: { label: 'Draws', fmt: 'pct' },
    spd: { label: 'Speed of your time controls', fmt: 'tc' },
    u10: { label: 'Clock used by move 10', fmt: 'pct' },
    flag: { label: 'Wins on time', fmt: 'pct' },
    scr: { label: 'Games ending in a time scramble', fmt: 'pct' }
  };

  // Chess.com to lichess rating, roughly (ChessGoals rating comparison, July 2026; noisy).
  const TO_LICHESS = {
    fast: [[400, 1000], [1000, 1425], [1500, 1755], [2000, 2080], [2500, 2420], [3000, 2800], [3400, 3100]],
    rapid: [[400, 950], [1255, 1615], [1700, 1900], [2200, 2200], [2700, 2550], [3000, 2750]]
  };
  function toLichess(site, tc, r) {
    if (site !== 'chesscom' || r == null) return r;
    const pts = TO_LICHESS[tc === 'rapid' ? 'rapid' : 'fast'];
    if (r <= pts[0][0]) return pts[0][1] - (pts[0][0] - r);
    for (let i = 1; i < pts.length; i++) {
      if (r <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + (r - x0) * (y1 - y0) / (x1 - x0); }
    }
    const [x0, y0] = pts[pts.length - 2], [x1, y1] = pts[pts.length - 1];
    return y1 + (r - x1) * (y1 - y0) / (x1 - x0);
  }

  /* ---- per game ---- */
  // g: a normalised game (js/sources.js) with g.d from CW.deriveGame. Returns null for
  // games that do not count (daily, variants, unknown time control).
  function gameFacts(g) {
    const tc = TC[g.timeClass];
    if (!tc || !g.tc || g.tc.daily || !g.d) return null;
    const d = g.d, f = { tc: tc };
    const win = g.result === 'win', draw = g.result === 'draw';
    f.draw = draw ? 1 : 0;
    if (win) { f.mate = g.how === 'checkmate' ? 1 : 0; f.flag = g.how === 'timeout' ? 1 : 0; }
    f.spd = -Math.log2(Math.max(1, g.tc.base + 40 * (g.tc.inc || 0)));
    if (d.replayed) {
      if (d.myMoves >= 5) f.chk = (d.checks || 0) / d.myMoves;
      if (d.plies >= 10) {
        f.qx = d.queenTrade ? 1 : 0;
        f.gamb = /gambit/i.test(g.opening || '') && !/^Queen's Gambit/i.test(g.opening || '') && d.earlyDown >= 1 ? 1 : 0;
      }
      if (d.plies >= 20) f.opp = d.castle && d.oppCastle && d.castle.side !== d.oppCastle.side ? 1 : 0;
    }
    if (g.clocks && d.myClock != null && d.oppClock != null) {
      f.scr = d.myClock <= SCRAMBLE[tc] && d.oppClock <= SCRAMBLE[tc] ? 1 : 0;
      // not in UltraBullet and 30-second games, where ten moves take half the clock whoever you are
      if (d.openingTimeShare != null && g.tc.base + 40 * (g.tc.inc || 0) >= 60) f.u10 = Math.min(1.5, d.openingTimeShare);
    }
    return f;
  }

  /* ---- per player: running sums ---- */
  // acc = { tc: { bullet: { games, ratings: [], f: { chk: {s, ss, n}, ... } }, ... }, spd: {s, ss, n} }
  function newAcc() { return { tc: {}, spd: { s: 0, ss: 0, n: 0 } }; }
  function addGame(acc, f, rating) {
    if (!f) return;
    const t = acc.tc[f.tc] || (acc.tc[f.tc] = { games: 0, ratings: [], f: {} });
    t.games++;
    if (rating != null) t.ratings.push(rating);
    Object.keys(f).forEach(k => {
      if (k === 'tc') return;
      const v = f[k];
      if (k === 'spd') { acc.spd.s += v; acc.spd.ss += v * v; acc.spd.n++; return; }
      const a = t.f[k] || (t.f[k] = { s: 0, ss: 0, n: 0 });
      a.s += v; a.ss += v * v; a.n++;
    });
  }
  function median(xs) { if (!xs.length) return null; const s = xs.slice().sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

  // A player's accumulator from an analysed report's games (site decides the rating bridge).
  function fromGames(games, site) {
    const acc = newAcc();
    games.forEach(g => {
      if (g.rated === false) return; // the reference tables are rated games only
      const f = gameFacts(g);
      if (!f) return;
      const pre = g.d && g.d.myPre != null ? g.d.myPre : g.myRating;
      addGame(acc, f, pre != null ? toLichess(site, f.tc, pre) : null);
    });
    return acc;
  }

  /* ---- scoring against the reference tables ---- */
  // feature value in one time control, shrunk toward the band mean; z-score among true player means
  function featureZ(a, ref) {
    if (!a || !a.n || !ref || !(ref.tau > 0)) return null;
    const mean = a.s / a.n;
    const w = a.n / (a.n + (ref.k || 0));
    return { z: w * (mean - ref.mu) / ref.tau, mean: mean, n: a.n, mu: ref.mu, w: w };
  }
  const phi = z => 0.5 * (1 + erf(z / Math.SQRT2));
  function erf(x) { // Abramowitz-Stegun 7.1.26, |error| < 1.5e-7
    const s = x < 0 ? -1 : 1; x = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * x);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return s * y;
  }

  // the reference cell for a band, or the nearest band that has this feature
  const BAND_ORDER = ['<1200'].concat(BANDS.slice(0, -1).map(String), [TOP]);
  function bandRef(tcRef, band, k) {
    if (!tcRef || !band) return null;
    const i = BAND_ORDER.indexOf(band);
    for (let off = 0; off < BAND_ORDER.length; off++) {
      for (const j of off ? [i - off, i + off] : [i]) {
        const c = BAND_ORDER[j] && tcRef[BAND_ORDER[j]];
        if (c && c[k]) return c[k];
      }
    }
    return null;
  }

  // place a player on the map. acc from fromGames (or the builder); ref = CW_STYLE_REF.
  // Returns null when there is not enough to say.
  function place(acc, ref) {
    ref = ref || root.CW_STYLE_REF;
    if (!ref || !acc) return null;
    const tcs = Object.keys(acc.tc).filter(t => acc.tc[t].games >= 10 && ref.tc[t]);
    if (!tcs.length) return null;
    const bandFor = t => { const r = median(acc.tc[t].ratings); return r == null ? null : bandOf(r); };
    const parts = {};
    Object.keys(FEATURES).forEach(k => {
      if (k === 'spd') {
        const z = featureZ(acc.spd, ref.spd);
        if (z) parts.spd = Object.assign(z, { byTc: null });
        return;
      }
      let zs = 0, ws = 0, ms = 0, mus = 0, n = 0;
      tcs.forEach(t => {
        const r = bandRef(ref.tc[t], bandFor(t), k);
        const z = featureZ(acc.tc[t].f[k], r);
        if (!z) return;
        const wt = acc.tc[t].games;
        zs += wt * z.z; ms += wt * z.mean; mus += wt * z.mu; ws += wt; n += z.n;
      });
      if (ws) parts[k] = { z: zs / ws, mean: ms / ws, mu: mus / ws, n: n };
    });
    const axis = name => {
      const items = AXES[name].filter(([k]) => parts[k]);
      if (items.length < Math.ceil(AXES[name].length / 2)) return null;
      const r = (ref.r && ref.r[name]) || 0;
      let num = 0, sw2 = 0, sw = 0;
      items.forEach(([k, w]) => { num += w * parts[k].z; sw2 += w * w; sw += Math.abs(w); });
      const v = sw2 + r * (sw * sw - sw2); // variance of the weighted sum with mean inter-item correlation r
      const z = num / Math.sqrt(v);
      return { z: z, pct: 100 * phi(z), parts: items.map(([k, w]) => ({ key: k, weight: w, label: FEATURES[k].label, fmt: FEATURES[k].fmt, z: parts[k].z, mean: parts[k].mean, mu: parts[k].mu, pct: 100 * phi(parts[k].z), n: parts[k].n })) };
    };
    const wild = axis('wild'), speed = axis('speed');
    if (!wild || !speed) return null;
    const main = tcs.slice().sort((a, b) => acc.tc[b].games - acc.tc[a].games)[0];
    return { wild: wild, speed: speed, x: wild.z, y: speed.z, tc: main, band: bandFor(main), bandLabel: bandLabel(bandFor(main)), games: tcs.reduce((s, t) => s + acc.tc[t].games, 0) };
  }

  // the region names: four quadrants and a middle
  function region(p) {
    if (Math.abs(p.x) < 0.5 && Math.abs(p.y) < 0.5) return { key: 'mid', name: 'The Balanced Player', line: 'No extreme on either axis: you adapt to the game in front of you.' };
    if (p.x >= 0 && p.y >= 0) return { key: 'wf', name: 'The Firestarter', line: 'Fast clocks, sharp positions, checks flying. You would rather the board was on fire.' };
    if (p.x >= 0) return { key: 'wd', name: 'The Romantic', line: 'You take the time to set up an attack, and then you go for the king.' };
    if (p.y >= 0) return { key: 'sf', name: 'The Hustler', line: 'Quick, tidy, practical. You keep it simple and let the clock do the arguing.' };
    return { key: 'sd', name: 'The Strategist', line: 'Patient and solid: you would rather squeeze than gamble.' };
  }

  /* ---- closest famous player ---- */
  // P(|Z - c| > d) for Z ~ N(0, I) in 2-D: 1 - noncentral chi-square CDF (2 dof, lambda = |c|^2) at d^2
  function fartherShare(c, d) {
    const lam = c[0] * c[0] + c[1] * c[1], x = d * d;
    let cdf = 0, pois = Math.exp(-lam / 2);
    for (let j = 0; j < 80; j++) {
      // P(chi2 with 2(j+1) dof <= x) = 1 - e^{-x/2} sum_{i<=j} (x/2)^i / i!
      let term = 1, sum = 0;
      for (let i = 0; i <= j; i++) { if (i) term *= (x / 2) / i; sum += term; }
      cdf += pois * (1 - Math.exp(-x / 2) * sum);
      pois *= (lam / 2) / (j + 1);
      if (pois < 1e-12 && j > lam) break;
    }
    return Math.max(0, Math.min(1, 1 - cdf));
  }
  // pros: [{ name, x, y, ... }]; each gets `closer`: the share of players at your level who sit
  // farther from that player than you do (0..1). Sorted by that share, so a match with a player
  // whose style is unusual counts for more than standing equally near someone typical.
  function closest(p, pros) {
    return (pros || []).map(q => {
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      return Object.assign({}, q, { dist: d, closer: fartherShare([q.x, q.y], d) });
    }).sort((a, b) => b.closer - a.closer || a.dist - b.dist);
  }

  /* ---- small, shippable form of an accumulator (for the famous players' profiles) ---- */
  const r4 = v => (v === 0 ? 0 : +v.toPrecision(5));
  function pack(acc) {
    const out = { tc: {}, spd: [r4(acc.spd.s), r4(acc.spd.ss), acc.spd.n] };
    Object.keys(acc.tc).forEach(t => {
      const a = acc.tc[t], f = {};
      Object.keys(a.f).forEach(k => { f[k] = [r4(a.f[k].s), r4(a.f[k].ss), a.f[k].n]; });
      const m = median(a.ratings);
      out.tc[t] = { games: a.games, rating: m == null ? null : Math.round(m), f: f };
    });
    return out;
  }
  function unpack(p) {
    const acc = { tc: {}, spd: { s: p.spd[0], ss: p.spd[1], n: p.spd[2] } };
    Object.keys(p.tc).forEach(t => {
      const a = p.tc[t], f = {};
      Object.keys(a.f).forEach(k => { f[k] = { s: a.f[k][0], ss: a.f[k][1], n: a.f[k][2] }; });
      acc.tc[t] = { games: a.games, ratings: a.rating == null ? [] : [a.rating], f: f };
    });
    return acc;
  }
  // how a feature's value reads to a person
  function show(fmt, v) {
    if (v == null || !isFinite(v)) return 'n/a';
    if (fmt === 'pct') return Math.round(v * 100) + '%';
    if (fmt === 'rate2') return v.toFixed(2);
    if (fmt === 'tc') { const sec = Math.pow(2, -v); return 'about ' + (sec >= 90 ? Math.round(sec / 60) + ' min' : Math.round(sec) + ' s') + ' a side'; }
    return String(v);
  }

  CW.style = {
    VERSION: VERSION, BAND_ORDER: BAND_ORDER, pack: pack, unpack: unpack, show: show,
    TC: TC, SCRAMBLE: SCRAMBLE, BANDS: BANDS, AXES: AXES, FEATURES: FEATURES,
    bandOf: bandOf, bandLabel: bandLabel, toLichess: toLichess,
    gameFacts: gameFacts, newAcc: newAcc, addGame: addGame, fromGames: fromGames,
    place: place, region: region, closest: closest, fartherShare: fartherShare, phi: phi
  };
})(typeof window !== 'undefined' ? window : globalThis);
