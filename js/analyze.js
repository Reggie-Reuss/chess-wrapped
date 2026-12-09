/*
 * Chess Wrapped - the analysis.
 *
 * analyze(fetched, year, { onProgress }) takes the output of a source's
 * fetchYear() and returns one plain report object. It never touches the DOM,
 * so the same code runs in the browser and in Node (tools/snapshot.mjs).
 * Times are bucketed in the local time zone of whatever runs it.
 */
(function (root) {
  'use strict';
  const CW = root.CW = root.CW || {};

  const CLASS_ORDER = ['bullet', 'blitz', 'rapid', 'classical', 'daily', 'ultrabullet'];
  const CLASS_LABEL = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', classical: 'Classical', daily: 'Daily', ultrabullet: 'UltraBullet' };
  const SESSION_GAP = 20 * 60 * 1000;      // a 20-minute break starts a new session
  const BIG_SWING = 5;                      // a rook's worth of material
  const SCRAMBLE = { ultrabullet: 3, bullet: 5, blitz: 15, rapid: 30, classical: 60 };
  const DAY_PARTS = [
    { key: 'night', label: 'Late night', hint: '10pm to 5am', test: h => h >= 22 || h < 5 },
    { key: 'morning', label: 'Morning', hint: '5am to noon', test: h => h >= 5 && h < 12 },
    { key: 'afternoon', label: 'Afternoon', hint: 'noon to 5pm', test: h => h >= 12 && h < 17 },
    { key: 'evening', label: 'Evening', hint: '5pm to 10pm', test: h => h >= 17 && h < 22 }
  ];
  const PIECE_NAME = { K: 'King', Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight', P: 'Pawn', O: 'Castling' };

  const pad = n => (n < 10 ? '0' : '') + n;
  const dayKey = t => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const wdl = () => ({ games: 0, w: 0, d: 0, l: 0 });
  const add = (o, g) => { o.games++; o[g.result === 'win' ? 'w' : g.result === 'draw' ? 'd' : 'l']++; return o; };
  const rate = o => (o && o.games ? o.w / o.games : null);
  const score = o => (o && o.games ? (o.w + o.d / 2) / o.games : null);
  const sum = (a, f) => a.reduce((s, x) => s + (f ? f(x) : x), 0);
  const tick = () => new Promise(r => setTimeout(r, 0));

  function lite(g) {
    return {
      url: g.url, end: g.end, start: g.start, opp: g.opp, oppRating: g.oppRating, myRating: g.myRating,
      color: g.color, result: g.result, how: g.how, timeClass: g.timeClass, tcLabel: g.tcLabel,
      moves: g.d ? g.d.myMoves : Math.ceil(g.moves.length / 2), opening: g.opening, accuracy: g.accuracy
    };
  }
  // A game worth showing on a board: everything in lite() plus the move list.
  function gameRef(g, extra) {
    return Object.assign(lite(g), { san: g.moves.slice(), oppPre: g.d && g.d.oppPre != null ? Math.round(g.d.oppPre) : null, myPre: g.d && g.d.myPre != null ? Math.round(g.d.myPre) : null }, extra || {});
  }
  // The most common way a group of games starts: follow the most played move
  // while it still covers at least 40% of the group, up to `cap` plies.
  function mainLine(gs, cap) {
    let pool = gs.filter(g => g.moves.length), out = [];
    const need = Math.max(3, Math.ceil(gs.length * 0.4));
    for (let p = 0; p < cap; p++) {
      const c = countBy(pool.filter(g => g.moves.length > p), g => g.moves[p]);
      const best = Object.keys(c).sort((a, b) => c[b] - c[a])[0];
      if (!best || c[best] < need) break;
      out.push(best);
      pool = pool.filter(g => g.moves[p] === best);
    }
    return out;
  }
  const MATE_RANK = { 'en-passant': 9, castling: 8, king: 7, smothered: 6, double: 5, promotion: 4, discovered: 3, pawn: 2, 'back-rank': 1 };
  const PIECE_RANK = { N: 4, B: 3, P: 2, O: 5, K: 5, R: 1, Q: 0 };

  // Per-game facts that need the move list or the clocks.
  function derive(g) {
    const white = g.color === 'white';
    const d = { myMoves: Math.ceil((g.moves.length - (white ? 0 : 1)) / 2), plies: g.moves.length };
    const r = g.moves.length ? CW.replay(g.moves) : null;
    d.replayed = !!(r && r.ok);
    if (d.replayed) {
      d.swing = CW.settledSwing(r.diff, white, 3);
      d.castle = r.castle[g.color];
      d.oppCastle = r.castle[white ? 'black' : 'white'];
      d.enPassant = r.enPassant.filter(e => e.white === white).length;
      d.promotions = r.promotions.filter(p => p.white === white).map(p => p.piece);
      const me = white ? 'w' : 'b', them = white ? 'b' : 'w';
      d.caps = r.caps[me];
      d.checks = r.checks[me];
      d.kingFar = r.kingFar[me];
      // queens traded: both gone within two moves of each other, by move 25
      const qa = r.queenGone.w, qb = r.queenGone.b;
      d.queenTrade = qa != null && qb != null && Math.abs(qa - qb) <= 4 && Math.max(qa, qb) <= 50;
      if (g.how === 'checkmate' && g.result !== 'draw') {
        const mi = CW.mateInfo(r);
        // keep it only if the mated side matches the result (guards odd exports)
        if (mi && mi.whiteMated === (g.result === 'win' ? !white : white)) d.mate = mi;
      }
      d.lostQueenEarly = r.queenGone[me] != null && r.queenGone[me] < 30 && !d.queenTrade;
      // material given up in the first 8 moves and left down for 3 plies (for telling who played a
      // gambit; a capture that is simply taken back does not count)
      let low = 0;
      for (let i = 0; i < Math.min(16, r.diff.length); i++) {
        let hi = -Infinity;
        for (let j = i; j < Math.min(r.diff.length, i + 3); j++) hi = Math.max(hi, white ? r.diff[j] : -r.diff[j]);
        low = Math.min(low, hi);
      }
      d.earlyDown = -low;
      void them;
    }
    if (g.result === 'win' && g.how === 'checkmate' && g.moves.length) {
      const last = g.moves[g.moves.length - 1];
      d.mateBy = /^O-O/.test(last) ? 'O' : /^[KQRBN]/.test(last) ? last[0] : 'P';
    }
    if (g.clocks && g.tc && !g.tc.daily) {
      let mine = null, theirs = null;
      for (let i = 0; i < g.clocks.length; i++) {
        if (g.clocks[i] == null) continue;
        if ((i % 2 === 0) === white) mine = g.clocks[i]; else theirs = g.clocks[i];
      }
      d.myClock = mine; d.oppClock = theirs;
      // share of my clock used by my 10th move, measured from my first clock reading rather than the
      // nominal base, so a lichess berserk (half the clock gone before move 1) is not counted as thinking
      const tenth = white ? 18 : 19, first = white ? 0 : 1;
      const start = g.clocks[first] != null ? g.clocks[first] : g.tc.base;
      if (g.clocks.length > tenth + 1 && g.clocks[tenth] != null && start > 0) {
        d.openingTimeShare = Math.max(0, (start + 9 * (g.tc.inc || 0) - g.clocks[tenth]) / start);
      }
    }
    let dur = g.start && g.end && !(g.tc && g.tc.daily) ? g.end - g.start : null;
    if ((dur == null || dur < 0 || dur > 6 * 3600e3) && g.tc && !g.tc.daily && d.myClock != null && d.oppClock != null) {
      dur = Math.max(0, (2 * g.tc.base + g.tc.inc * g.moves.length - d.myClock - d.oppClock) * 1000);
    }
    d.duration = dur != null && dur >= 0 && dur < 6 * 3600e3 ? dur : null;
    return d;
  }

  async function analyze(fetched, year, opts) {
    opts = opts || {};
    const progress = opts.onProgress || function () {};
    const all = fetched.games.slice().sort((a, b) => a.end - b.end);
    const yearOf = t => new Date(t).getFullYear();
    const prior = all.filter(g => yearOf(g.end) < year);
    const games = all.filter(g => yearOf(g.end) === year);
    if (!games.length) {
      const e = new Error('No standard chess games for ' + fetched.user + ' in ' + year + '.');
      e.user = true; throw e;
    }

    // ---- replay every game (fast, but yield so the page can paint progress)
    for (let i = 0; i < games.length; i++) {
      games[i].d = derive(games[i]);
      if (i % 400 === 399) { progress({ stage: 'analyse', done: i + 1, total: games.length, text: 'Replaying games: ' + (i + 1).toLocaleString() + ' of ' + games.length.toLocaleString() }); await tick(); }
    }

    // ---- ratings: change per rated game, per time class
    const lastRating = {};
    prior.forEach(g => { if (g.rated && g.myRating != null) lastRating[g.timeClass] = g.myRating; });
    const startRating = Object.assign({}, lastRating);
    games.forEach(g => {
      if (!g.rated || g.myRating == null) return;
      const before = g.myRatingBefore != null ? g.myRatingBefore : lastRating[g.timeClass];
      g.d.ratingDelta = before != null ? g.myRating - before : null;
      if (startRating[g.timeClass] == null) startRating[g.timeClass] = before != null ? before : g.myRating;
      lastRating[g.timeClass] = g.myRating;
      // Pre-game ratings. chess.com only records ratings after the game; the
      // opponent's change is close to the mirror of ours, so add it back.
      if (before != null && g.oppRating != null && !g.isBot) {
        g.d.myPre = before;
        g.d.oppPre = g.oppRatingBefore != null ? g.oppRatingBefore : g.oppRating + g.d.ratingDelta;
        g.d.expected = 1 / (1 + Math.pow(10, (g.d.oppPre - g.d.myPre) / 400));
      }
    });

    const R = {
      version: 1,
      site: fetched.site,
      user: fetched.displayName || fetched.user,
      avatar: fetched.avatar,
      profileUrl: fetched.profileUrl,
      year: year,
      generated: Date.now(),
      partialYear: yearOf(Date.now()) === year,
      through: games[games.length - 1].end,
      skipped: fetched.skipped,
      tz: (typeof Intl !== 'undefined' && Intl.DateTimeFormat().resolvedOptions().timeZone) || null
    };

    // ---- totals
    const tot = wdl();
    games.forEach(g => add(tot, g));
    const days = {};
    games.forEach(g => { days[dayKey(g.start || g.end)] = 1; });
    R.totals = Object.assign(tot, {
      winRate: rate(tot), score: score(tot),
      rated: games.filter(g => g.rated).length,
      hours: sum(games, g => g.d.duration || 0) / 3600e3,
      myMoves: sum(games, g => g.d.myMoves),
      daysPlayed: Object.keys(days).length,
      spanDays: Math.max(1, Math.round((games[games.length - 1].end - games[0].end) / 864e5) + 1),
      opponents: new Set(games.map(g => g.oppKey)).size
    });
    R.totals.perDay = R.totals.games / R.totals.daysPlayed;

    // ---- time classes
    R.classes = CLASS_ORDER.map(tc => {
      const gs = games.filter(g => g.timeClass === tc);
      if (!gs.length) return null;
      const o = wdl(); gs.forEach(g => add(o, g));
      const rated = gs.filter(g => g.rated && g.myRating != null);
      let peak = null, low = null;
      rated.forEach(g => {
        if (!peak || g.myRating > peak.rating) peak = { rating: g.myRating, end: g.end, url: g.url };
        if (!low || g.myRating < low.rating) low = { rating: g.myRating, end: g.end, url: g.url };
      });
      const end = rated.length ? rated[rated.length - 1].myRating : null;
      const start = startRating[tc] != null ? startRating[tc] : null;
      // biggest climb and slide: best rise from a low to a later high, and the reverse
      let climb = null, slide = null, lo = null, hi = null;
      const startPt = start != null ? { rating: start, end: new Date(year, 0, 1).getTime() } : null;
      (startPt ? [startPt] : []).concat(rated.map(g => ({ rating: g.myRating, end: g.end }))).forEach(p => {
        if (!lo || p.rating < lo.rating) lo = p;
        if (!hi || p.rating > hi.rating) hi = p;
        if (!climb || p.rating - lo.rating > climb.gain) climb = { gain: p.rating - lo.rating, from: lo, to: p };
        if (!slide || hi.rating - p.rating > slide.drop) slide = { drop: hi.rating - p.rating, from: hi, to: p };
      });
      const perfGames = gs.filter(g => g.d.oppPre != null);
      const perf = perfGames.length >= 20 ? Math.round(sum(perfGames, g => g.d.oppPre) / perfGames.length + 400 * (sum(perfGames, g => g.result === 'win' ? 1 : g.result === 'loss' ? -1 : 0)) / perfGames.length) : null;
      const st = fetched.stats && fetched.stats[tc];
      const allTime = st && st.best != null ? { rating: st.best, date: st.bestDate || null, url: st.bestUrl || null } : null;
      return Object.assign(o, {
        climb: climb && climb.gain > 0 ? climb : null, slide: slide && slide.drop > 0 ? slide : null, perf: perf,
        allTime: allTime, percentile: st && st.percentile != null ? st.percentile : null,
        newBest: !!(allTime && peak && peak.rating >= allTime.rating && (!allTime.date || new Date(allTime.date).getFullYear() === year)),
        key: tc, label: CLASS_LABEL[tc] || tc, share: gs.length / games.length, winRate: rate(o),
        hours: sum(gs, g => g.d.duration || 0) / 3600e3,
        start: start, end: end, change: start != null && end != null ? end - start : null, peak: peak, low: low,
        topTc: topKey(gs.map(g => g.tcLabel))
      });
    }).filter(Boolean).sort((a, b) => b.games - a.games);
    R.topClass = R.classes[0];

    // ---- rating series per class (daily close when there are a lot of games)
    R.ratingSeries = R.classes.filter(c => c.key !== 'daily' || c.games > 5).map(c => {
      const pts = games.filter(g => g.timeClass === c.key && g.rated && g.myRating != null)
        .map(g => ({ t: g.end, r: g.myRating }));
      let out = pts;
      if (pts.length > 1200) {
        const byDay = {};
        pts.forEach(p => { byDay[dayKey(p.t)] = p; });
        out = Object.keys(byDay).sort().map(k => byDay[k]);
      }
      return { key: c.key, label: c.label, points: out };
    }).filter(s => s.points.length > 1);

    // ---- months
    R.months = [];
    for (let m = 0; m < 12; m++) R.months.push(Object.assign(wdl(), { month: m, delta: 0, hours: 0 }));
    games.forEach(g => {
      const mo = R.months[new Date(g.end).getMonth()];
      add(mo, g);
      mo.delta += g.d.ratingDelta || 0;
      mo.hours += (g.d.duration || 0) / 3600e3;
    });
    R.busiestMonth = R.months.slice().sort((a, b) => b.games - a.games)[0];
    // performance rating per month, in the main time control
    if (R.topClass) {
      R.months.forEach(mo => {
        const gs = games.filter(g => g.timeClass === R.topClass.key && g.d.oppPre != null && new Date(g.end).getMonth() === mo.month);
        mo.perf = gs.length >= 15 ? Math.round(sum(gs, g => g.d.oppPre) / gs.length + 400 * sum(gs, g => g.result === 'win' ? 1 : g.result === 'loss' ? -1 : 0) / gs.length) : null;
        mo.perfGames = gs.length;
      });
      const pm = R.months.filter(m => m.perf != null).sort((a, b) => b.perf - a.perf);
      R.bestPerfMonth = pm.length >= 3 ? { month: pm[0].month, perf: pm[0].perf, games: pm[0].perfGames, timeClass: R.topClass.label } : null;
    }

    // ---- calendar, best/worst/busiest day, day streak
    const cal = {};
    games.forEach(g => {
      const k = dayKey(g.start || g.end);
      const c = cal[k] || (cal[k] = Object.assign(wdl(), { delta: 0, hasDelta: false }));
      add(c, g);
      if (g.d.ratingDelta != null) { c.delta += g.d.ratingDelta; c.hasDelta = true; }
    });
    R.calendar = cal;
    const dayList = Object.keys(cal).map(k => Object.assign({ day: k }, cal[k]));
    const rated = dayList.filter(d => d.hasDelta);
    R.bestDay = rated.length ? rated.slice().sort((a, b) => b.delta - a.delta || b.w - a.w)[0] : null;
    R.worstDay = rated.length ? rated.slice().sort((a, b) => a.delta - b.delta || b.l - a.l)[0] : null;
    if (R.bestDay && R.bestDay.delta <= 0) R.bestDay = null;
    if (R.worstDay && R.worstDay.delta >= 0) R.worstDay = null;
    R.busiestDay = dayList.slice().sort((a, b) => b.games - a.games)[0];
    R.dayStreak = longestDayStreak(Object.keys(cal).sort());

    // ---- when you play
    R.hours = Array.from({ length: 24 }, (_, h) => Object.assign(wdl(), { hour: h }));
    R.weekdays = Array.from({ length: 7 }, (_, d) => Object.assign(wdl(), { day: d }));
    R.grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
    games.forEach(g => {
      const t = new Date(g.start || g.end);
      add(R.hours[t.getHours()], g);
      add(R.weekdays[t.getDay()], g);
      R.grid[t.getDay()][t.getHours()]++;
    });
    R.dayParts = DAY_PARTS.map(p => {
      const o = wdl();
      let rating = 0;
      games.forEach(g => { if (p.test(new Date(g.start || g.end).getHours())) { add(o, g); rating += g.d.ratingDelta || 0; } });
      return Object.assign(o, { key: p.key, label: p.label, hint: p.hint, share: o.games / games.length, winRate: rate(o), rating: rating });
    });
    R.hours.forEach(x => { x.rating = 0; });
    games.forEach(g => { R.hours[new Date(g.start || g.end).getHours()].rating += g.d.ratingDelta || 0; });
    const weekend = wdl(), weekday = wdl();
    games.forEach(g => { const wd = new Date(g.start || g.end).getDay(); add(wd === 0 || wd === 6 ? weekend : weekday, g); });
    R.weekend = Object.assign(weekend, { share: weekend.games / games.length, winRate: rate(weekend) });
    R.weekday = Object.assign(weekday, { winRate: rate(weekday) });

    // ---- results and how games end
    R.how = { win: {}, loss: {}, draw: {} };
    games.forEach(g => { const b = R.how[g.result]; b[g.how] = (b[g.how] || 0) + 1; });
    R.color = {};
    ['white', 'black'].forEach(c => {
      const o = wdl(); games.filter(g => g.color === c).forEach(g => add(o, g));
      R.color[c] = Object.assign(o, { winRate: rate(o) });
    });

    // ---- streaks
    R.streaks = streaks(games);

    // ---- opponents
    const opps = {};
    games.forEach(g => {
      const o = opps[g.oppKey] || (opps[g.oppKey] = Object.assign(wdl(), { name: g.opp, key: g.oppKey, isBot: !!g.isBot, days: {}, last: null }));
      add(o, g);
      o.name = g.opp;
      o.last = g.end;
      o.lastRating = g.oppRating;
      const dk = dayKey(g.end);
      o.days[dk] = (o.days[dk] || 0) + 1;
    });
    const oppList = Object.values(opps).map(o => {
      const best = Object.entries(o.days).sort((a, b) => b[1] - a[1])[0];
      return { name: o.name, key: o.key, isBot: o.isBot, games: o.games, w: o.w, d: o.d, l: o.l, last: o.last, lastRating: o.lastRating, bestDay: best[0], bestDayGames: best[1] };
    });
    R.opponents = oppList.slice().sort((a, b) => b.games - a.games || b.w - a.w).slice(0, 10);
    // every human opponent with your record against them (for countries and titles, looked up later)
    R.oppAll = oppList.filter(o => !o.isBot).map(o => ({ name: o.name, games: o.games, w: o.w, d: o.d, l: o.l, last: o.last }));
    // a wall of faces: the people you met most, then the most recent
    R.faces = oppList.filter(o => !o.isBot).sort((a, b) => b.games - a.games || b.last - a.last).slice(0, 24).map(o => ({ name: o.name, games: o.games }));
    const humans = oppList.filter(o => !o.isBot && o.games >= 3);
    R.nemesis = humans.filter(o => o.l > o.w).sort((a, b) => (b.l - b.w) - (a.l - a.w) || b.games - a.games)[0] || null;
    R.victim = humans.filter(o => o.w > o.l).sort((a, b) => (b.w - b.l) - (a.w - a.l) || b.games - a.games)[0] || null;
    // the one game that sums up each rivalry: a checkmate if there was one, and a game of watchable length (about 30 moves)
    const signature = (o, result) => {
      if (!o) return;
      const pool = games.filter(g => g.oppKey === o.key && g.result === result && g.moves.length >= 8);
      const rank = g => (g.how === 'checkmate' ? 1e6 : 0) - Math.abs(g.moves.length - 60);
      const g = pool.sort((a, b) => rank(b) - rank(a) || b.end - a.end)[0];
      if (g) o.game = gameRef(g);
    };
    signature(R.nemesis, 'loss');
    signature(R.victim, 'win');
    R.rematch = oppList.slice().sort((a, b) => b.bestDayGames - a.bestDayGames)[0];
    R.oneAndDone = oppList.filter(o => o.games === 1).length;

    // ---- rating gaps and upsets (rated, human, ratings known)
    const ratedHuman = games.filter(g => g.d.expected != null);
    const gap = g => g.d.oppPre - g.d.myPre;
    const upsets = ratedHuman.filter(g => g.result === 'win').sort((a, b) => gap(b) - gap(a));
    const withPre = g => gameRef(g, { gap: Math.round(gap(g)) });
    R.biggestUpset = upsets.length && gap(upsets[0]) > 0 ? withPre(upsets[0]) : null;
    const scalps = ratedHuman.filter(g => g.result === 'win').sort((a, b) => b.d.oppPre - a.d.oppPre);
    R.highestScalp = scalps.length ? withPre(scalps[0]) : null;
    const ouch = ratedHuman.filter(g => g.result === 'loss').sort((a, b) => gap(a) - gap(b));
    R.worstUpsetLoss = ouch.length && gap(ouch[0]) < 0 ? withPre(ouch[0]) : null;
    R.expected = ratedHuman.length ? { n: ratedHuman.length, score: score(mergeAll(ratedHuman)), expected: sum(ratedHuman, g => g.d.expected) / ratedHuman.length } : null;
    R.vsStrength = [
      { key: 'much-lower', label: '100+ below you', test: x => x <= -100 },
      { key: 'lower', label: '25-100 below', test: x => x > -100 && x <= -25 },
      { key: 'even', label: 'within 25', test: x => x > -25 && x < 25 },
      { key: 'higher', label: '25-100 above', test: x => x >= 25 && x < 100 },
      { key: 'much-higher', label: '100+ above you', test: x => x >= 100 }
    ].map(b => {
      const o = wdl(); ratedHuman.forEach(g => { if (b.test(gap(g))) add(o, g); });
      return Object.assign(o, { key: b.key, label: b.label, winRate: rate(o), score: score(o) });
    });

    // ---- openings
    R.openings = {};
    ['white', 'black'].forEach(c => {
      const fams = {};
      games.filter(g => g.color === c && g.openingFamily).forEach(g => {
        const f = fams[g.openingFamily] || (fams[g.openingFamily] = Object.assign(wdl(), { name: g.openingFamily, vars: {}, acc: [] }));
        add(f, g);
        if (g.opening) f.vars[g.opening] = (f.vars[g.opening] || 0) + 1;
        if (g.accuracy != null) f.acc.push(g.accuracy);
      });
      R.openings[c] = Object.values(fams).map(f => ({
        name: f.name, games: f.games, w: f.w, d: f.d, l: f.l, winRate: rate(f),
        line: mainLine(games.filter(g => g.color === c && g.openingFamily === f.name), 12),
        rating: sum(games.filter(g => g.color === c && g.openingFamily === f.name), g => g.d.ratingDelta || 0),
        topVariation: Object.keys(f.vars).sort((a, b) => f.vars[b] - f.vars[a])[0] || null,
        accuracy: f.acc.length >= 3 ? sum(f.acc) / f.acc.length : null
      })).sort((a, b) => b.games - a.games);
    });
    const firsts = {};
    games.filter(g => g.color === 'white' && g.moves.length).forEach(g => {
      const f = firsts[g.moves[0]] || (firsts[g.moves[0]] = Object.assign(wdl(), { move: g.moves[0] }));
      add(f, g);
    });
    R.firstMoves = Object.values(firsts).map(f => Object.assign(f, { winRate: rate(f), share: f.games / R.color.white.games })).sort((a, b) => b.games - a.games);
    R.replies = {};
    ['e4', 'd4', 'c4', 'Nf3'].forEach(mv => {
      const rep = {};
      games.filter(g => g.color === 'black' && g.moves[0] === mv && g.moves[1]).forEach(g => {
        const f = rep[g.moves[1]] || (rep[g.moves[1]] = Object.assign(wdl(), { move: g.moves[1] }));
        add(f, g);
      });
      const list = Object.values(rep).map(f => Object.assign(f, { winRate: rate(f) })).sort((a, b) => b.games - a.games);
      if (list.length) R.replies[mv] = list;
    });

    // ---- material: comebacks and thrown games
    const swung = games.filter(g => g.d.swing);
    const comebacks = swung.filter(g => g.result === 'win' && g.d.swing.min <= -BIG_SWING).sort((a, b) => a.d.swing.min - b.d.swing.min);
    const blown = swung.filter(g => g.result !== 'win' && g.d.swing.max >= BIG_SWING).sort((a, b) => b.d.swing.max - a.d.swing.max);
    R.material = {
      analysed: swung.length,
      comebacks: comebacks.length,
      biggestComeback: comebacks.length ? gameRef(comebacks[0], { down: -comebacks[0].d.swing.min }) : null,
      blown: blown.length,
      blownLosses: blown.filter(g => g.result === 'loss').length,
      blownDraws: blown.filter(g => g.result === 'draw').length,
      worstBlown: blown.length ? gameRef(blown[0], { up: blown[0].d.swing.max }) : null,
      blownByHow: countBy(blown, g => g.how),
      blownRating: sum(blown, g => g.d.ratingDelta || 0),
      blownByClass: countBy(blown, g => g.timeClass),
      flaggedWhileAhead: swung.filter(g => g.result === 'loss' && g.how === 'timeout' && g.d.swing.final >= 3).length,
      winsWhileBehindOnTime: swung.filter(g => g.result === 'win' && g.how === 'timeout' && g.d.swing.final <= -3).length,
      stalemateWhileWinning: swung.filter(g => g.result === 'draw' && g.how === 'stalemate' && g.d.swing.final >= 3).length,
      stalemateEscapes: swung.filter(g => g.result === 'draw' && g.how === 'stalemate' && g.d.swing.final <= -3).length
    };

    // ---- fun facts
    const longGames = games.filter(g => g.d.replayed && g.d.myMoves >= 10);
    const castled = longGames.filter(g => g.d.castle);
    const notCastled = longGames.filter(g => !g.d.castle);
    const castleWdl = arr => { const o = wdl(); arr.forEach(g => add(o, g)); return Object.assign(o, { winRate: rate(o) }); };
    const mates = games.filter(g => g.d.mateBy);
    const mateWins = games.filter(g => g.result === 'win' && g.how === 'checkmate' && g.moves.length);
    const mateLosses = games.filter(g => g.result === 'loss' && g.how === 'checkmate' && g.moves.length);
    const byPlies = (a, b) => a.moves.length - b.moves.length;
    const allPromos = [].concat(...games.map(g => g.d.promotions || []));
    R.fun = {
      enPassant: sum(games, g => g.d.enPassant || 0),
      enPassantGames: games.filter(g => g.d.enPassant).map(lite).slice(-3),
      promotions: allPromos.length,
      underpromotions: allPromos.filter(p => p !== 'q').length,
      underpromotionPieces: countBy(allPromos.filter(p => p !== 'q'), p => p),
      castledShare: longGames.length ? castled.length / longGames.length : null,
      queensideShare: castled.length ? castled.filter(g => g.d.castle.side === 'queen').length / castled.length : null,
      avgCastleMove: castled.length ? sum(castled, g => Math.floor(g.d.castle.ply / 2) + 1) / castled.length : null,
      castledWdl: castleWdl(castled),
      notCastledWdl: castleWdl(notCastled),
      mateBy: Object.entries(countBy(mates, g => g.d.mateBy)).map(([k, n]) => ({ piece: k, name: PIECE_NAME[k], n })).sort((a, b) => b.n - a.n),
      checkmatesGiven: mateWins.length,
      checkmatesTaken: mateLosses.length,
      fastestMate: mateWins.length ? gameRef(mateWins.slice().sort(byPlies)[0]) : null,
      fastestMated: mateLosses.length ? lite(mateLosses.slice().sort(byPlies)[0]) : null,
      longestGame: gameRef(games.slice().sort((a, b) => b.moves.length - a.moves.length)[0]),
      longestTime: (() => { const x = games.filter(g => g.d.duration).sort((a, b) => b.d.duration - a.d.duration)[0]; return x ? Object.assign(lite(x), { duration: x.d.duration }) : null; })(),
      avgMoves: sum(games, g => g.d.myMoves) / games.length,
      topTc: topKey(games.map(g => g.tcLabel)),
      kingWalks: games.filter(g => g.d.mateBy === 'K').length,
      castleMates: games.filter(g => g.d.mateBy === 'O').length,
      captured: ['p', 'n', 'b', 'r', 'q'].reduce((o, k) => { o[k] = sum(games, g => (g.d.caps ? g.d.caps[k] : 0)); return o; }, {}),
      checks: sum(games, g => g.d.checks || 0),
      farthestKing: (() => { const x = games.filter(g => g.d.kingFar >= 4).sort((a, b) => b.d.kingFar - a.d.kingFar || b.moves.length - a.moves.length)[0]; return x ? gameRef(x, { rank: x.d.kingFar + 1 }) : null; })()
    };

    // ---- checkmates: patterns, where kings fell, the prettiest one
    const mirror = (g, sq) => (g.color === 'white' ? sq : sq ^ 56); // your side of the board at the bottom
    const given = games.filter(g => g.result === 'win' && g.d.mate), taken = games.filter(g => g.result === 'loss' && g.d.mate);
    const squares = list => { const a = new Array(64).fill(0); list.forEach(g => { a[mirror(g, g.d.mate.kingSq)]++; }); return a; };
    const patterns = list => { const o = {}; list.forEach(g => g.d.mate.patterns.forEach(p => { o[p] = (o[p] || 0) + 1; })); return o; };
    const beauty = g => Math.max(0, ...g.d.mate.patterns.map(p => MATE_RANK[p] || 0)) * 10 + (PIECE_RANK[g.d.mateBy] || 0) - g.moves.length / 1000;
    const pretty = given.slice().sort((a, b) => beauty(b) - beauty(a))[0];
    R.mates = {
      given: given.length, taken: taken.length,
      patterns: patterns(given), patternsTaken: patterns(taken),
      squares: squares(given), squaresTaken: squares(taken),
      showcase: pretty ? gameRef(pretty, { patterns: pretty.d.mate.patterns, by: pretty.d.mateBy }) : null
    };

    // ---- queens: early trades against keeping them on
    const qGames = games.filter(g => g.d.replayed && g.moves.length >= 30);
    const qT = wdl(), qK = wdl();
    qGames.forEach(g => add(g.d.queenTrade ? qT : qK, g));
    R.queens = { traded: Object.assign(qT, { winRate: rate(qT) }), kept: Object.assign(qK, { winRate: rate(qK) }), lostEarly: games.filter(g => g.d.lostQueenEarly).length };

    // ---- clock
    const clocked = games.filter(g => g.d.myClock != null && g.d.oppClock != null && SCRAMBLE[g.timeClass] != null);
    const scr = wdl();
    clocked.forEach(g => { const t = SCRAMBLE[g.timeClass]; if (g.d.myClock <= t && g.d.oppClock <= t) add(scr, g); });
    R.clock = {
      clocked: clocked.length,
      flagged: (R.how.win.timeout || 0),
      gotFlagged: (R.how.loss.timeout || 0),
      scrambles: Object.assign(scr, { winRate: rate(scr) }),
      lowTimeLosses: clocked.filter(g => g.result === 'loss' && g.tc.base && g.d.myClock <= g.tc.base * 0.05).length,
      openingShare: R.classes.map(c => {
        const xs = games.filter(g => g.timeClass === c.key && g.d.openingTimeShare != null).map(g => g.d.openingTimeShare);
        return { key: c.key, label: c.label, n: xs.length, share: xs.length ? median(xs) : null };
      }).filter(x => x.n >= 10),
      avgClockLeftWin: avg(clocked.filter(g => g.result === 'win').map(g => g.d.myClock / g.tc.base)),
      avgClockLeftLoss: avg(clocked.filter(g => g.result === 'loss').map(g => g.d.myClock / g.tc.base))
    };

    // ---- accuracy (only games the site has analysed)
    const acc = games.filter(g => g.accuracy != null);
    R.accuracy = acc.length ? {
      n: acc.length,
      avg: avg(acc.map(g => g.accuracy)),
      oppAvg: avg(acc.filter(g => g.oppAccuracy != null).map(g => g.oppAccuracy)),
      win: avg(acc.filter(g => g.result === 'win').map(g => g.accuracy)),
      loss: avg(acc.filter(g => g.result === 'loss').map(g => g.accuracy)),
      best: (() => { const x = acc.filter(g => g.d.myMoves >= 15).sort((a, b) => b.accuracy - a.accuracy)[0]; return x ? lite(x) : null; })(),
      bestWin: (() => { const x = acc.filter(g => g.result === 'win' && g.moves.length >= 30).sort((a, b) => b.accuracy - a.accuracy)[0]; return x ? gameRef(x) : null; })(),
      byClass: R.classes.map(c => { const xs = acc.filter(g => g.timeClass === c.key); return { key: c.key, label: c.label, n: xs.length, avg: avg(xs.map(g => g.accuracy)) }; }).filter(x => x.n >= 5),
      byMonth: R.months.map(m => { const xs = acc.filter(g => new Date(g.end).getMonth() === m.month); return { month: m.month, n: xs.length, avg: avg(xs.map(g => g.accuracy)) }; })
    } : null;

    // ---- lichess computer analysis: inaccuracies, mistakes, blunders
    const an = games.filter(g => g.analysis);
    R.analysis = an.length ? {
      n: an.length,
      inaccuracy: sum(an, g => g.analysis.inaccuracy || 0),
      mistake: sum(an, g => g.analysis.mistake || 0),
      blunder: sum(an, g => g.analysis.blunder || 0),
      acpl: avg(an.map(g => g.analysis.acpl)),
      blunderFree: an.filter(g => !g.analysis.blunder).length
    } : null;

    // ---- sessions and tilt
    const live = games.filter(g => !(g.tc && g.tc.daily)).sort((a, b) => (a.start || a.end) - (b.start || b.end));
    const sessions = [];
    let cur = null;
    live.forEach(g => {
      const s = g.start || g.end;
      if (!cur || s - cur.last > SESSION_GAP) { cur = { games: [], first: s, last: g.end }; sessions.push(cur); }
      cur.games.push(g);
      cur.last = Math.max(cur.last, g.end);
    });
    // Each bucket also tracks score minus Elo-expected score, because matchmaking
    // pairs you up after a win and down after a loss: raw win rates alone mislead.
    const bucket = extra => Object.assign(wdl(), { xs: 0, xe: 0, xn: 0, rating: 0 }, extra || {});
    const addX = (o, g) => {
      add(o, g);
      o.rating += g.d.ratingDelta || 0;
      if (g.d.expected != null) { o.xs += g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0; o.xe += g.d.expected; o.xn++; }
    };
    const finish = o => {
      const out = Object.assign({}, o, { winRate: rate(o), vsExpected: o.xn >= 10 ? (o.xs - o.xe) / o.xn : null, expectedN: o.xn });
      delete out.xs; delete out.xe; delete out.xn;
      return out;
    };
    const buckets = [[1, 3], [4, 6], [7, 10], [11, 20], [21, 9999]].map(([a, b]) => bucket({ from: a, to: b, label: b === 9999 ? a + '+' : a + '-' + b }));
    const afterWin = bucket(), afterLoss = bucket(), afterTwoLosses = bucket(), afterDraw = bucket();
    const cont = { win: [0, 0], loss: [0, 0] };
    sessions.forEach(s => s.games.forEach((g, i) => {
      if (cont[g.result]) { cont[g.result][1]++; if (i < s.games.length - 1) cont[g.result][0]++; }
      addX(buckets.find(b => i + 1 >= b.from && i + 1 <= b.to), g);
      if (i > 0) {
        const p = s.games[i - 1].result;
        addX(p === 'win' ? afterWin : p === 'loss' ? afterLoss : afterDraw, g);
        if (i > 1 && p === 'loss' && s.games[i - 2].result === 'loss') addX(afterTwoLosses, g);
      }
    }));
    const sessSummary = s => {
      const o = wdl(); s.games.forEach(g => add(o, g));
      return Object.assign(o, { start: s.first, end: s.last, minutes: (s.last - s.first) / 60000, delta: sum(s.games, g => g.d.ratingDelta || 0) });
    };
    const sessAll = sessions.map(sessSummary);
    const longestIdx = sessAll.reduce((bi, s, i) => (bi < 0 || s.games > sessAll[bi].games ? i : bi), -1);
    const longest = longestIdx >= 0 ? Object.assign({}, sessAll[longestIdx], {
      // game by game: the result, and the running rating change after it
      seq: sessions[longestIdx].games.map(g => g.result[0]).join(''),
      path: sessions[longestIdx].games.reduce((acc, g) => { acc.push((acc.length ? acc[acc.length - 1] : 0) + (g.d.ratingDelta || 0)); return acc; }, [])
    }) : null;
    R.sessions = {
      count: sessions.length,
      avgGames: sessions.length ? live.length / sessions.length : 0,
      longest: longest,
      best: sessAll.filter(s => s.games >= 3).sort((a, b) => b.delta - a.delta)[0] || null,
      worst: sessAll.filter(s => s.games >= 3).sort((a, b) => a.delta - b.delta)[0] || null,
      byPosition: buckets.map(finish),
      afterWin: finish(afterWin),
      afterLoss: finish(afterLoss),
      afterDraw: finish(afterDraw),
      afterTwoLosses: finish(afterTwoLosses),
      // how often you queue again (within 20 minutes) after a win or a loss
      continueAfterWin: cont.win[1] ? cont.win[0] / cont.win[1] : null,
      continueAfterLoss: cont.loss[1] ? cont.loss[0] / cont.loss[1] : null,
      endedOnWin: sessions.filter(s => s.games[s.games.length - 1].result === 'win').length,
      endedOnLoss: sessions.filter(s => s.games[s.games.length - 1].result === 'loss').length
    };

    progress({ stage: 'analyse', done: games.length, total: games.length, text: 'Writing your year' });
    // ---- style map (js/style.js): your features against lichess players at your level
    if (CW.style) {
      R.styleAcc = CW.style.fromGames(games, R.site);
      R.style = CW.style.place(R.styleAcc);
    }
    R.persona = CW.persona ? CW.persona(R) : null;
    R.insights = CW.insights ? CW.insights(R) : [];
    return R;
  }

  function streaks(games) {
    let best = { win: null, loss: null }, run = null;
    const close = () => {
      if (!run) return;
      if (!best[run.kind] || run.n > best[run.kind].n) best[run.kind] = { n: run.n, from: run.from, to: run.to, opps: run.opps, oppR: run.oppR, path: run.path };
    };
    const oppR = g => (g.d && g.d.oppPre != null ? Math.round(g.d.oppPre) : g.oppRating != null ? Math.round(g.oppRating) : null);
    const step = (run, g) => { run.path.push((run.path.length ? run.path[run.path.length - 1] : 0) + ((g.d && g.d.ratingDelta) || 0)); };
    games.forEach(g => {
      const kind = g.result === 'win' ? 'win' : g.result === 'loss' ? 'loss' : null;
      if (run && run.kind === kind) { run.n++; run.to = g.end; run.opps.push(g.opp); run.oppR.push(oppR(g)); step(run, g); return; }
      close();
      run = kind ? { kind: kind, n: 1, from: g.end, to: g.end, opps: [g.opp], oppR: [oppR(g)], path: [] } : null;
      if (run) step(run, g);
    });
    close();
    return best;
  }

  function longestDayStreak(keys) {
    let best = null, run = null, prev = null;
    keys.forEach(k => {
      const t = new Date(k + 'T12:00:00').getTime();
      if (prev != null && Math.round((t - prev) / 86400e3) === 1) { run.n++; run.to = k; }
      else run = { n: 1, from: k, to: k };
      if (!best || run.n > best.n) best = Object.assign({}, run);
      prev = t;
    });
    return best;
  }

  function topKey(list) {
    const c = countBy(list, x => x);
    let k = null;
    Object.keys(c).forEach(x => { if (x !== 'null' && (k == null || c[x] > c[k])) k = x; });
    return k;
  }
  function mergeAll(list) { const o = wdl(); list.forEach(g => add(o, g)); return o; }
  function countBy(list, f) { const o = {}; list.forEach(x => { const k = f(x); o[k] = (o[k] || 0) + 1; }); return o; }
  function avg(xs) { xs = xs.filter(x => x != null && !isNaN(x)); return xs.length ? sum(xs) / xs.length : null; }
  function median(xs) { const s = xs.slice().sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

  CW.analyze = analyze;
  CW.deriveGame = derive; // shared with the style tables builder (tools/build-style-ref.mjs)
  CW.CLASS_ORDER = CLASS_ORDER;
  CW.CLASS_LABEL = CLASS_LABEL;
  CW.dayKey = dayKey;
})(typeof window !== 'undefined' ? window : globalThis);
