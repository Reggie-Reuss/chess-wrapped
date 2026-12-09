// Builds js/style-ref.js: the lichess population tables behind the style map (js/style.js).
//
//   node tools/build-style-ref.mjs [--month 2026-11] [--windows 6] [--mb 40]
//
// It samples a few windows of one month of the lichess open database (standard rated
// games, CC0, https://database.lichess.org). Each window is one contiguous byte range of
// the .pgn.zst file, fetched with a single HTTP Range request (one at a time, with an
// honest User-Agent, backing off on 429/5xx) and cached under
// <os tmpdir>/chess-wrapped-style-ref-cache, so reruns do not download again. The file is
// a series of independently compressed zstd frames, so the complete frames inside a
// window decompress on their own; the partial first and last game of each window are
// dropped.
//
// Every game is turned into the site's normalised game shape (once per side) and run
// through the same code the browser uses: CW.pgnHeaders / CW.pgnMoves (js/sources.js),
// CW.deriveGame (js/analyze.js), CW.style.gameFacts / newAcc / addGame (js/style.js).
// Per time control, rating band and feature it then estimates, by the method of moments,
// the population mean (mu), the spread of players' true means (tau) and the shrinkage
// constant k = within-player variance / tau^2. Only aggregates are written: never a name.
//
// Needs Node 24+ (zlib zstd) and no npm packages.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const f of ['replay', 'sources', 'analyze', 'style']) {
  const file = path.join(root, 'js', f + '.js');
  vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
}
const CW = globalThis.CW;
const S = CW.style;

/* ---------------- options ---------------- */

const args = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith('--')) continue;
  const next = argv[i + 1];
  args[argv[i].slice(2)] = next != null && !next.startsWith('--') ? (i++, next) : true;
}
if (args.help) {
  console.log('usage: node tools/build-style-ref.mjs [--month YYYY-MM] [--windows N] [--mb MB] [--out js/style-ref.js] [--cache dir]');
  process.exit(0);
}
const MONTH = String(args.month || '2026-11');
const WINDOWS = +(args.windows || 6);
const MB = +(args.mb || 40);
const OUT = path.resolve(args.out || path.join(root, 'js', 'style-ref.js'));
const CACHE = path.resolve(args.cache || path.join(os.tmpdir(), 'chess-wrapped-style-ref-cache'));
const MAX_TOTAL_MB = 300;
const EDGE = 0.02;          // skip the first and last 2% of the file
const MIN_PLAYERS = 40;     // players with n >= 3 a cell needs to be kept
const R_MIN_GAMES = 15;     // games in a time control for a player to count toward r
const R_MIN_N = 5;          // ...and observations of a feature for it to count
if (!/^\d{4}-\d{2}$/.test(MONTH) || !(WINDOWS >= 1) || !(MB > 0)) {
  console.error('bad options: --month YYYY-MM, --windows >= 1, --mb > 0');
  process.exit(2);
}
if (WINDOWS * MB > MAX_TOTAL_MB) {
  console.error(`refusing: ${WINDOWS} windows x ${MB} MB is over the ${MAX_TOTAL_MB} MB download cap`);
  process.exit(2);
}
const URL_DB = `https://database.lichess.org/standard/lichess_db_standard_rated_${MONTH}.pgn.zst`;
const UA = 'chess-wrapped-style-ref (open-source research script)';
const SOURCE = `lichess open database, standard rated games, ${MONTH}, CC0 (database.lichess.org)`;

const TCS = ['bullet', 'blitz', 'rapid'];
const BAND_ORDER = ['<1200'].concat(S.BANDS.slice(0, -1).map(String), ['2200+']);
const FEATS = ['chk', 'mate', 'gamb', 'opp', 'qx', 'draw', 'u10', 'flag', 'scr'];

const log = (...a) => console.log(...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const mb = n => (n / 1048576).toFixed(1) + ' MB';
const secs = ms => (ms / 1000).toFixed(1) + ' s';

/* ---------------- download (Range requests, cached) ---------------- */

let downloaded = 0, downloadMs = 0;

async function request(url, init, what) {
  for (let attempt = 1; ; attempt++) {
    let res = null, err = null;
    try {
      res = await fetch(url, Object.assign({}, init, { headers: Object.assign({ 'User-Agent': UA, 'Accept-Encoding': 'identity' }, init.headers || {}) }));
    } catch (e) { err = e; }
    if (res && res.status !== 429 && res.status < 500) return res;
    if (attempt >= 6) throw new Error(`${what}: ${err ? err.message : 'HTTP ' + res.status} after ${attempt} tries`);
    let wait = Math.min(120000, 5000 * 2 ** (attempt - 1));
    if (res && res.status === 429) {
      const ra = +res.headers.get('retry-after');
      wait = Math.max(60000, ra > 0 ? ra * 1000 : 0);
    }
    if (res && res.body) await res.body.cancel().catch(() => {});
    log(`  ${what}: ${err ? err.message : 'HTTP ' + res.status}; waiting ${wait / 1000} s before retrying`);
    await sleep(wait);
  }
}

async function fileInfo() {
  const metaFile = path.join(CACHE, `lichess_db_standard_rated_${MONTH}.json`);
  if (fs.existsSync(metaFile)) return JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  const res = await request(URL_DB, { method: 'HEAD' }, 'HEAD');
  if (!res.ok) throw new Error(`HEAD ${URL_DB}: HTTP ${res.status}`);
  const info = { size: +res.headers.get('content-length'), etag: res.headers.get('etag'), lastModified: res.headers.get('last-modified'), ranges: res.headers.get('accept-ranges') };
  if (!(info.size > 0)) throw new Error('no Content-Length for ' + URL_DB);
  if (info.ranges !== 'bytes') throw new Error('server does not advertise byte ranges');
  fs.writeFileSync(metaFile, JSON.stringify(info, null, 2));
  return info;
}

async function getWindow(start, len) {
  const file = path.join(CACHE, `lichess_db_standard_rated_${MONTH}-${start}-${len}.zst`);
  if (fs.existsSync(file) && fs.statSync(file).size === len) return { buf: fs.readFileSync(file), cached: true };
  for (let attempt = 1; ; attempt++) {
    const t0 = Date.now();
    const res = await request(URL_DB, { headers: { Range: `bytes=${start}-${start + len - 1}` } }, `range ${start}`);
    if (res.status !== 206) {
      if (res.body) await res.body.cancel().catch(() => {});
      throw new Error(`expected 206 Partial Content, got ${res.status} (refusing to read a whole-file response)`);
    }
    const parts = [];
    let got = 0, nextNote = 10 * 1048576;
    try {
      for await (const chunk of res.body) {
        parts.push(chunk);
        got += chunk.length;
        if (got >= nextNote) { process.stdout.write(`\r    ${mb(got)} of ${mb(len)}`); nextNote += 10 * 1048576; }
      }
    } catch (e) {
      log(`\n    download cut at ${mb(got)}: ${e.message}`);
    }
    process.stdout.write('\r');
    downloaded += got;
    downloadMs += Date.now() - t0;
    if (got === len) {
      const buf = Buffer.concat(parts, got);
      fs.writeFileSync(file + '.part', buf);
      fs.renameSync(file + '.part', file);
      return { buf, cached: false, ms: Date.now() - t0 };
    }
    if (attempt >= 3 || downloaded + len > MAX_TOTAL_MB * 1048576) throw new Error(`window at ${start}: got ${got} of ${len} bytes`);
    log(`    short read (${got} of ${len} bytes); retrying in ${5 * attempt} s`);
    await sleep(5000 * attempt);
  }
}

/* ---------------- zstd frames ---------------- */

const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);

// End offset of the zstd frame that starts at s, found by walking its block headers
// (RFC 8878 section 3.1.1). -1: not a valid frame header; -2: runs past the buffer.
function frameEnd(buf, s) {
  let p = s + 4;
  if (p >= buf.length) return -2;
  const fhd = buf[p++];
  if (fhd & 0x08) return -1; // reserved bit
  const fcsFlag = fhd >> 6, single = (fhd >> 5) & 1, checksum = (fhd >> 2) & 1, did = fhd & 3;
  p += (single ? 0 : 1) + [0, 1, 2, 4][did] + [single ? 1 : 0, 2, 4, 8][fcsFlag];
  for (let blocks = 0; ; blocks++) {
    if (p + 3 > buf.length) return -2;
    const h = buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16);
    const last = h & 1, type = (h >> 1) & 3, size = h >>> 3;
    if (type === 3 || size > 131072) return -1;
    p += 3 + (type === 1 ? 1 : size);
    if (p > buf.length) return -2;
    if (last) break;
  }
  if (checksum) p += 4;
  return p > buf.length ? -2 : p;
}

// true when the bytes between two frames are only skippable frames (or nothing)
function onlySkippable(buf, a, b) {
  while (a < b) {
    if (b - a < 8) return false;
    if ((buf.readUInt32LE(a) & 0xfffffff0) >>> 0 !== 0x184d2a50) return false;
    a += 8 + buf.readUInt32LE(a + 4);
  }
  return a === b;
}

// Decompresses every complete frame of a window and hands the text of complete games to
// onGame. A run of back-to-back frames is one stream of text; the partial game at the
// start and at the end of each run is dropped.
function eachGame(buf, onGame, st) {
  let pos = 0, prevEnd = -1, dec = null, carry = '', first = true;
  const endRun = () => { if (dec) { dec = null; carry = ''; } };
  const feed = out => {
    let text = carry + dec.decode(out, { stream: true });
    let start = 0;
    if (first) {
      const i = text.indexOf('\n[Event ');
      if (i < 0) { carry = text; return; }
      start = i + 1; first = false;
    }
    let i;
    while ((i = text.indexOf('\n[Event ', start)) >= 0) {
      onGame(text.slice(start, i));
      start = i + 1;
    }
    carry = text.slice(start);
    text = null;
  };
  for (;;) {
    const s = buf.indexOf(MAGIC, pos);
    if (s < 0) break;
    const e = frameEnd(buf, s);
    if (e < 0) { if (e === -1) st.badHeader++; else st.truncated++; pos = s + 1; continue; }
    let out;
    try { out = zlib.zstdDecompressSync(buf.subarray(s, e)); } catch (err) { st.badFrame++; pos = s + 1; continue; }
    if (!(prevEnd >= 0 && onlySkippable(buf, prevEnd, s))) { endRun(); dec = new TextDecoder('utf-8'); carry = ''; first = true; st.runs++; }
    st.frames++; st.compressed += e - s; st.text += out.length;
    feed(out);
    prevEnd = e; pos = e;
  }
  endRun();
}

/* ---------------- games -> per-player sums ---------------- */

const players = new Map(); // lowercase username -> CW.style accumulator (never written out)
const halves = [new Map(), new Map()]; // the same, split by odd/even window, for a stability check
let half = 0;
const count ={ blocks: 0, games: 0, playerGames: 0, skip: {}, event: {}, timeClass: {}, replayFail: 0, withMoves: 0, noClocks: 0, gambitNamed: 0, gambW: 0, gambB: 0, gambBoth: 0 };
const skip = why => { count.skip[why] = (count.skip[why] || 0) + 1; };
const RESULT = { '1-0': 'white', '0-1': 'black', '1/2-1/2': 'draw' };

function onGame(text) {
  count.blocks++;
  const h = CW.pgnHeaders(text);
  const ev = (h.Event || '').split(' ').slice(0, 2).join(' ').replace(/https?:\S*/, '').trim();
  count.event[ev] = (count.event[ev] || 0) + 1;
  if ((h.Variant && h.Variant !== 'Standard') || h.SetUp === '1' || h.FEN) return skip('variant or set-up position');
  if (/^casual\b/i.test(h.Event || '')) return skip('casual');
  const tcm = /^(\d+)\+(\d+)$/.exec(h.TimeControl || '');
  if (!tcm) return skip('correspondence / no clock');
  if (h.WhiteTitle === 'BOT' || h.BlackTitle === 'BOT') return skip('BOT player');
  const res = RESULT[h.Result];
  if (!res) return skip('no result');
  const we = +h.WhiteElo, be = +h.BlackElo;
  if (!(we > 0 && be > 0) || !h.White || !h.Black) return skip('no rating or name');
  const base = +tcm[1], inc = +tcm[2], est = base + 40 * inc;
  const timeClass = est < 30 ? 'ultrabullet' : est < 180 ? 'bullet' : est < 480 ? 'blitz' : est < 1500 ? 'rapid' : 'classical';
  const mv = CW.pgnMoves(text);
  const last = mv.moves.length ? mv.moves[mv.moves.length - 1] : '';
  const term = h.Termination || '';
  const howWin = term === 'Time forfeit' ? 'timeout' : term === 'Abandoned' ? 'abandon' : term === 'Rules infraction' ? 'other' : last.indexOf('#') >= 0 ? 'checkmate' : 'resign';
  const howDraw = term === 'Time forfeit' ? 'timeout-vs-insufficient' : 'agreement';
  count.games++;
  count.timeClass[timeClass] = (count.timeClass[timeClass] || 0) + 1;
  if (!mv.clocks) count.noClocks++;
  const facts = {};
  for (const color of ['white', 'black']) {
    const g = {
      timeClass: timeClass, tc: { base: base, inc: inc }, color: color,
      result: res === 'draw' ? 'draw' : res === color ? 'win' : 'loss',
      how: res === 'draw' ? howDraw : howWin,
      opening: h.Opening || null, moves: mv.moves, clocks: mv.clocks
    };
    g.d = CW.deriveGame(g);
    if (color === 'white' && mv.moves.length) { count.withMoves++; if (!g.d.replayed) count.replayFail++; }
    const f = S.gameFacts(g);
    facts[color] = f;
    if (!f) continue;
    const name = (color === 'white' ? h.White : h.Black).toLowerCase();
    for (const map of [players, halves[half]]) {
      let acc = map.get(name);
      if (!acc) map.set(name, acc = S.newAcc());
      S.addGame(acc, f, color === 'white' ? we : be);
    }
    count.playerGames++;
  }
  // how often the gambit feature fires for the side that faced the gambit too
  const fw = facts.white, fb = facts.black;
  if (fw && fb && fw.gamb != null && /gambit/i.test(h.Opening || '') && !/^Queen's Gambit/i.test(h.Opening || '')) {
    count.gambitNamed++;
    if (fw.gamb) count.gambW++;
    if (fb.gamb) count.gambB++;
    if (fw.gamb && fb.gamb) count.gambBoth++;
  }
}

/* ---------------- method of moments ---------------- */

function median(xs) { const s = xs.slice().sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

// items: per-player {s, ss, n} for one feature in one cell
function estimate(items) {
  let sumS = 0, sumN = 0, within = 0, withinDf = 0;
  const means = [], invs = [];
  for (const a of items) {
    if (!a || a.n < 1) continue;
    sumS += a.s; sumN += a.n;
    if (a.n >= 2) { within += Math.max(0, a.ss - a.s * a.s / a.n); withinDf += a.n - 1; }
    if (a.n >= 3) { means.push(a.s / a.n); invs.push(1 / a.n); }
  }
  const n = means.length;
  if (n < 2 || !withinDf) return { n: n, ok: false };
  const mu = sumS / sumN, sigma2 = within / withinDf;
  const mbar = means.reduce((x, y) => x + y, 0) / n;
  let V = 0;
  for (const m of means) V += (m - mbar) * (m - mbar);
  V /= n - 1;
  const meanInv = invs.reduce((x, y) => x + y, 0) / n;
  const raw = V - sigma2 * meanInv;
  const floor = Math.max(0.05 * V, 1e-8);
  const tau2 = Math.max(raw, floor);
  return { ok: true, mu: mu, tau: Math.sqrt(tau2), k: sigma2 / tau2, n: n, floored: raw < floor, raw: raw, V: V, sigma2: sigma2, mbar: mbar };
}

// players grouped by time control and band (median rating there), and every cell's estimate
function cellsOf(map) {
  const groups = {}, bandOfT = new Map(), est = {};
  for (const acc of map.values()) {
    for (const tc of Object.keys(acc.tc)) {
      const t = acc.tc[tc];
      if (!t.ratings.length) continue;
      const band = S.bandOf(median(t.ratings));
      bandOfT.set(t, band);
      ((groups[tc] = groups[tc] || {})[band] = groups[tc][band] || []).push(t);
    }
  }
  for (const tc of TCS) {
    est[tc] = {};
    for (const band of BAND_ORDER) {
      const list = (groups[tc] && groups[tc][band]) || [];
      est[tc][band] = {};
      for (const k of FEATS) est[tc][band][k] = estimate(list.map(t => t.f[k]));
    }
  }
  return { groups: groups, bandOfT: bandOfT, est: est, spd: estimate([...map.values()].map(a => a.spd)) };
}

const sig = x => Number(x.toPrecision(4));
const roundCell = c => ({ mu: sig(c.mu), tau: sig(c.tau), k: sig(c.k), n: c.n });

// the reference cell for a band, or the nearest band that has the feature (as js/style.js does)
function bandRef(tcRef, band, k) {
  if (!tcRef) return null;
  const i = BAND_ORDER.indexOf(band);
  for (let off = 0; off < BAND_ORDER.length; off++) {
    for (const j of off ? [i - off, i + off] : [i]) {
      const c = BAND_ORDER[j] && tcRef[BAND_ORDER[j]];
      if (c && c[k]) return c[k];
    }
  }
  return null;
}

/* ---------------- main ---------------- */

async function main() {
  const t0 = Date.now();
  fs.mkdirSync(CACHE, { recursive: true });
  log(`Chess Wrapped style tables: ${URL_DB}`);
  log(`cache: ${CACHE}`);
  const info = await fileInfo();
  const len = Math.round(MB * 1048576);
  const lo = Math.floor(info.size * EDGE), hi = Math.floor(info.size * (1 - EDGE)) - len;
  if (hi <= lo) throw new Error('windows do not fit in the file');
  const starts = [];
  for (let i = 0; i < WINDOWS; i++) starts.push(Math.round(lo + (hi - lo) * (WINDOWS === 1 ? 0.5 : i / (WINDOWS - 1))));
  log(`file: ${(info.size / 1e9).toFixed(2)} GB; ${WINDOWS} windows of ${MB} MB at ${starts.map(s => (100 * s / info.size).toFixed(1) + '%').join(', ')}`);

  let processMs = 0;
  const zst = { frames: 0, runs: 0, badHeader: 0, badFrame: 0, truncated: 0, compressed: 0, text: 0 };
  for (let w = 0; w < starts.length; w++) {
    const got = await getWindow(starts[w], len);
    half = w % 2;
    const g0 = count.games, f0 = zst.frames, t1 = Date.now();
    eachGame(got.buf, onGame, zst);
    const ms = Date.now() - t1;
    processMs += ms;
    log(`window ${w + 1}/${starts.length} @ ${(100 * starts[w] / info.size).toFixed(1)}%: ${got.cached ? 'cached' : 'downloaded in ' + secs(got.ms)}, ${zst.frames - f0} frames, ${(count.games - g0).toLocaleString()} games in ${secs(ms)}`);
  }

  /* ---- cells ---- */
  const { groups, bandOfT, est, spd: spdEst } = cellsOf(players); // est: tc -> band -> feature
  const ref = { tc: {} };
  let cellsKept = 0, cellsFloored = 0, cellsAll = 0, cellsAllFloored = 0;
  const omitted = [], flooredList = [];
  for (const tc of TCS) {
    ref.tc[tc] = {};
    for (const band of BAND_ORDER) {
      for (const k of FEATS) {
        const e = est[tc][band][k];
        if (e.ok) { cellsAll++; if (e.floored) cellsAllFloored++; }
        if (!e.ok || e.n < MIN_PLAYERS) { omitted.push(`${tc} ${band} ${k} (${e.n} players)`); continue; }
        (ref.tc[tc][band] = ref.tc[tc][band] || {})[k] = roundCell(e);
        cellsKept++;
        if (e.floored) { cellsFloored++; flooredList.push(`${tc} ${band} ${k} (raw tau2/V = ${(e.raw / e.V).toFixed(2)})`); }
      }
    }
  }
  ref.spd = roundCell(spdEst);

  /* ---- diagnostics (printed only): odd vs even windows, and game- vs player-weighted means ---- */
  const halfCells = halves.map(cellsOf);
  const stab = {}; // feature -> { tauRatio: [], muGap: [], floored: [a, b] }
  for (const k of FEATS) stab[k] = { tauRatio: [], muGap: [], floored: [0, 0], worst: null, gap: [] };
  for (const tc of TCS) for (const band of BAND_ORDER) for (const k of FEATS) {
    const a = halfCells[0].est[tc][band][k], b = halfCells[1].est[tc][band][k], e = est[tc][band][k];
    if (e.ok && e.n >= MIN_PLAYERS) stab[k].gap.push((e.mbar - e.mu) / e.tau);
    if (!a.ok || !b.ok || a.n < MIN_PLAYERS || b.n < MIN_PLAYERS) continue;
    const ratio = Math.max(a.tau, b.tau) / Math.min(a.tau, b.tau);
    stab[k].tauRatio.push(ratio);
    stab[k].muGap.push(Math.abs(a.mu - b.mu) / e.tau);
    if (a.floored) stab[k].floored[0]++;
    if (b.floored) stab[k].floored[1]++;
    if (!stab[k].worst || ratio > stab[k].worst.ratio) stab[k].worst = { ratio: ratio, cell: `${tc} ${band}`, a: a.tau, b: b.tau };
  }
  const spdHalf = halfCells.map(c => c.spd);

  /* ---- r: mean pairwise correlation of oriented feature z-scores on each axis ---- */
  function axisCorr(name, minN) {
    const feats = S.AXES[name];
    const rows = [];
    for (const acc of players.values()) {
      for (const tc of Object.keys(acc.tc)) {
        const t = acc.tc[tc];
        if (t.games < R_MIN_GAMES || !ref.tc[tc] || !bandOfT.has(t)) continue;
        const band = bandOfT.get(t);
        rows.push(feats.map(([k, w]) => {
          const a = k === 'spd' ? acc.spd : t.f[k];
          const c = k === 'spd' ? ref.spd : bandRef(ref.tc[tc], band, k);
          return a && a.n >= minN && c && c.tau > 0 ? Math.sign(w) * (a.s / a.n - c.mu) / c.tau : null;
        }));
      }
    }
    const pairs = [];
    for (let i = 0; i < feats.length; i++) {
      for (let j = i + 1; j < feats.length; j++) {
        let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
        for (const r of rows) {
          const x = r[i], y = r[j];
          if (x == null || y == null) continue;
          n++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
        }
        if (n < 30) continue;
        const cov = sxy / n - (sx / n) * (sy / n), vx = sxx / n - (sx / n) ** 2, vy = syy / n - (sy / n) ** 2;
        if (vx > 0 && vy > 0) pairs.push({ a: feats[i][0], b: feats[j][0], r: cov / Math.sqrt(vx * vy), n: n });
      }
    }
    const mean = pairs.length ? pairs.reduce((s, p) => s + p.r, 0) / pairs.length : 0;
    return { rows: rows.length, pairs: pairs, mean: mean };
  }
  const corr = { wild: axisCorr('wild', R_MIN_N), speed: axisCorr('speed', R_MIN_N) };
  const corrLoose = { wild: axisCorr('wild', 1), speed: axisCorr('speed', 1) };
  const clamp = x => Math.max(0, Math.min(0.5, x));
  ref.r = { wild: sig(clamp(corr.wild.mean)), speed: sig(clamp(corr.speed.mean)) };

  /* ---- write js/style-ref.js ---- */
  const tcPlayers = {};
  for (const tc of TCS) tcPlayers[tc] = Object.values(groups[tc] || {}).reduce((s, l) => s + l.length, 0);
  const meta = { source: SOURCE, month: MONTH, windows: WINDOWS, mbPerWindow: MB, games: count.games, playerGames: count.playerGames, players: players.size, built: new Date().toISOString().slice(0, 10) };
  ref.meta = meta;
  const q = s => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
  const obj = o => '{ ' + Object.keys(o).map(k => (/^[A-Za-z_]\w*$/.test(k) ? k : q(k)) + ': ' + (typeof o[k] === 'string' ? q(o[k]) : o[k])).join(', ') + ' }';
  const lines = [];
  lines.push('/*');
  lines.push(' * Chess Wrapped - style map reference tables (read by js/style.js).');
  lines.push(' *');
  lines.push(` * Source: ${SOURCE}.`);
  lines.push(` * Sample: ${WINDOWS} contiguous windows of ${MB} MB of the compressed monthly file, spread evenly`);
  lines.push(` * between ${100 * EDGE}% and ${100 - 100 * EDGE}% of it: ${count.games.toLocaleString('en-US')} games, ${count.playerGames.toLocaleString('en-US')} player-games, ${players.size.toLocaleString('en-US')} players.`);
  lines.push(' * BOT games, correspondence and variants left out; ultrabullet counts as bullet, classical as rapid.');
  lines.push(' * Each cell is { mu: population mean, tau: SD of players\' true means, k: within-player');
  lines.push(' * variance / tau^2 (shrinkage), n: players with 3+ observations }, by the method of moments;');
  lines.push(` * cells with fewer than ${MIN_PLAYERS} such players are left out (js/style.js uses the nearest band).`);
  lines.push(' * r: mean correlation between the oriented feature z-scores on each axis.');
  lines.push(' * Aggregates only: no player names.');
  lines.push(' *');
  lines.push(' * Generated by tools/build-style-ref.mjs with the same js/ files the site runs. Do not edit by');
  lines.push(' * hand: rerun the tool instead.');
  lines.push(' */');
  lines.push("(typeof window !== 'undefined' ? window : globalThis).CW_STYLE_REF = {");
  lines.push('  meta: ' + obj(meta) + ',');
  lines.push('  r: ' + obj(ref.r) + ',');
  lines.push('  spd: ' + obj(ref.spd) + ',');
  lines.push('  tc: {');
  const tcBlocks = TCS.map(tc => {
    const bands = BAND_ORDER.filter(b => ref.tc[tc][b]);
    return '    ' + tc + ': {\n' + bands.map(b => {
      const cell = ref.tc[tc][b];
      return '      ' + q(b) + ': {\n' + FEATS.filter(k => cell[k]).map(k => '        ' + k + ': ' + obj(cell[k])).join(',\n') + '\n      }';
    }).join(',\n') + '\n    }';
  });
  lines.push(tcBlocks.join(',\n'));
  lines.push('  }');
  lines.push('};');
  const outText = lines.join('\n') + '\n';
  fs.writeFileSync(OUT, outText);

  /* ---- calibration: place() every sampled player against the new tables ---- */
  const placed = { all: { wild: [], speed: [] }, many: { wild: [], speed: [] } };
  for (const tc of TCS) placed[tc] = { wild: [], speed: [] };
  for (const acc of players.values()) {
    if (!Object.values(acc.tc).some(t => t.games >= 10)) continue;
    const p = S.place(acc, ref);
    if (!p) continue;
    const bucket = p.games >= 40 ? ['all', 'many', p.tc] : ['all', p.tc];
    bucket.forEach(b => { placed[b].wild.push(p.wild.pct); placed[b].speed.push(p.speed.pct); });
  }

  /* ---- summary ---- */
  const totalMs = Date.now() - t0;
  log('');
  log('=== summary ===');
  log(`download: ${mb(downloaded)} in ${secs(downloadMs)}${downloaded ? '' : ' (all windows cached)'}; total run ${secs(totalMs)}`);
  log(`zstd: ${zst.frames} frames in ${zst.runs} runs, ${mb(zst.compressed)} -> ${mb(zst.text)} of PGN; rejected candidates: ${zst.badHeader} bad header, ${zst.badFrame} failed to decompress, ${zst.truncated} cut by a window edge`);
  log(`games: ${count.blocks.toLocaleString()} complete PGN blocks, ${count.games.toLocaleString()} used; ${(count.games / (processMs / 1000)).toFixed(0)} games/s (${secs(processMs)} processing)`);
  log('  skipped: ' + (Object.keys(count.skip).map(k => `${k} ${count.skip[k].toLocaleString()}`).join(', ') || 'none'));
  log('  events: ' + Object.keys(count.event).sort((a, b) => count.event[b] - count.event[a]).slice(0, 8).map(k => `"${k}" ${count.event[k].toLocaleString()}`).join(', '));
  log('  time classes: ' + Object.keys(count.timeClass).map(k => `${k} ${count.timeClass[k].toLocaleString()}`).join(', '));
  log(`  replay failures: ${count.replayFail} of ${count.withMoves.toLocaleString()} games with moves; games without clocks: ${count.noClocks}`);
  log(`player-games: ${count.playerGames.toLocaleString()}; players: ${players.size.toLocaleString()}`);
  log('');
  log('players per time control x band (all / with 3+ games):');
  log('  ' + 'band'.padEnd(8) + TCS.map(tc => tc.padStart(18)).join(''));
  for (const b of BAND_ORDER) {
    log('  ' + b.padEnd(8) + TCS.map(tc => {
      const l = (groups[tc] && groups[tc][b]) || [];
      return (l.length.toLocaleString() + ' / ' + l.filter(t => t.games >= 3).length.toLocaleString()).padStart(18);
    }).join(''));
  }
  log('  total   ' + TCS.map(tc => tcPlayers[tc].toLocaleString().padStart(18)).join(''));
  log('');
  for (const [tc, band] of [['blitz', '1400'], ['blitz', '1800']]) {
    log(`${tc} ${band}:  feature      mu        tau        k    n(3+)  tau2/V`);
    for (const k of FEATS) {
      const e = est[tc][band][k];
      if (!e.ok) { log(`  ${k.padEnd(6)} (no estimate)`); continue; }
      log(`  ${k.padEnd(18)}${e.mu.toPrecision(4).padStart(9)}${e.tau.toPrecision(4).padStart(11)}${e.k.toPrecision(4).padStart(9)}${String(e.n).padStart(9)}${(e.raw / e.V).toFixed(2).padStart(8)}${e.floored ? '  FLOORED' : ''}`);
    }
  }
  log(`spd (all players): mu ${spdEst.mu.toPrecision(4)}, tau ${spdEst.tau.toPrecision(4)}, k ${spdEst.k.toPrecision(4)}, n ${spdEst.n}${spdEst.floored ? ' FLOORED' : ''}`);
  log('');
  log(`cells kept: ${cellsKept} of ${TCS.length * BAND_ORDER.length * FEATS.length}; omitted (< ${MIN_PLAYERS} players with 3+): ${omitted.length ? omitted.join('; ') : 'none'}`);
  log(`tau^2 floor hit: ${cellsFloored} of ${cellsKept} kept cells (${cellsAllFloored} of ${cellsAll} estimable)${flooredList.length ? ': ' + flooredList.join('; ') : ''}`);
  const relBy = {};
  for (const tc of TCS) for (const b of BAND_ORDER) for (const k of FEATS) {
    const e = est[tc][b][k];
    if (e.ok && e.n >= MIN_PLAYERS) (relBy[k] = relBy[k] || []).push(e.raw / e.V);
  }
  log('share of observed between-player variance that is real (raw tau2 / V), min / median / max over kept cells:');
  log('  ' + FEATS.map(k => relBy[k] ? `${k} ${Math.min(...relBy[k]).toFixed(2)}/${median(relBy[k]).toFixed(2)}/${Math.max(...relBy[k]).toFixed(2)}` : `${k} -`).join(', '));
  log('');
  log('stability: odd windows vs even windows, estimated separately (cells with 40+ players in both halves)');
  log('  feature  cells  tau ratio (bigger/smaller) median / max [worst cell]      |mu gap| / tau median / max   floored (odd, even)');
  for (const k of FEATS) {
    const s = stab[k];
    if (!s.tauRatio.length) { log(`  ${k.padEnd(9)}-`); continue; }
    log(`  ${k.padEnd(9)}${String(s.tauRatio.length).padStart(5)}  ${median(s.tauRatio).toFixed(2)} / ${Math.max(...s.tauRatio).toFixed(2)} [${s.worst.cell}: ${s.worst.a.toPrecision(3)} vs ${s.worst.b.toPrecision(3)}]`.padEnd(68) +
      `${median(s.muGap).toFixed(2)} / ${Math.max(...s.muGap).toFixed(2)}`.padEnd(30) + `${s.floored[0]}, ${s.floored[1]}`);
  }
  log(`  spd: tau ${spdHalf[0].tau.toPrecision(4)} vs ${spdHalf[1].tau.toPrecision(4)}, mu ${spdHalf[0].mu.toPrecision(4)} vs ${spdHalf[1].mu.toPrecision(4)}`);
  log('mu is game-weighted (sum s / sum n); the plain mean of player means (3+ observations) sits this many tau away, median / max |.| over kept cells:');
  log('  ' + FEATS.map(k => `${k} ${median(stab[k].gap).toFixed(2)}/${Math.max(...stab[k].gap.map(Math.abs)).toFixed(2)}`).join(', ') +
    `; spd ${((spdEst.mbar - spdEst.mu) / spdEst.tau).toFixed(2)} (player mean ${spdEst.mbar.toPrecision(4)} vs mu ${spdEst.mu.toPrecision(4)})`);
  log('');
  for (const name of ['wild', 'speed']) {
    log(`r.${name} = ${corr[name].mean.toFixed(3)} -> ${ref.r[name]} (clamped), from ${corr[name].rows.toLocaleString()} player-time-control rows with ${R_MIN_GAMES}+ games, features with ${R_MIN_N}+ observations; with 1+ observations: ${corrLoose[name].mean.toFixed(3)}`);
    log('  pairs: ' + corr[name].pairs.map(p => `${p.a}-${p.b} ${p.r.toFixed(3)}`).join(', '));
  }
  log('');
  const qs = xs => { const s = xs.slice().sort((a, b) => a - b), at = p => s[Math.min(s.length - 1, Math.floor(p * s.length))]; return s.length ? [0.1, 0.25, 0.5, 0.75, 0.9].map(p => at(p).toFixed(0)).join(' / ') + `, mean ${(s.reduce((a, b) => a + b, 0) / s.length).toFixed(1)}` : '-'; };
  log('calibration: CW.style.place() on the sampled players (percentile p10 / p25 / p50 / p75 / p90):');
  for (const b of ['all', 'many'].concat(TCS)) {
    log(`  ${b === 'all' ? '10+ games in a time control' : b === 'many' ? '40+ games' : '  main time control ' + b} (${placed[b].wild.length.toLocaleString()} players): wild ${qs(placed[b].wild)}; speed ${qs(placed[b].speed)}`);
  }
  log('');
  log(`gambit check: ${count.gambitNamed.toLocaleString()} games with a gambit opening name (not Queen's Gambit); gamb = 1 for white in ${count.gambW.toLocaleString()}, black in ${count.gambB.toLocaleString()}, both in ${count.gambBoth.toLocaleString()}`);
  log('');
  log(`wrote ${path.relative(root, OUT)} (${(Buffer.byteLength(outText) / 1024).toFixed(1)} KB)`);
}

main().catch(e => { console.error(e.stack || e.message); process.exit(1); });
