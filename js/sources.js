/*
 * Chess Wrapped - game sources.
 *
 * Both sites publish games through public, CORS-enabled APIs, so everything here
 * runs in the visitor's browser: no server, no keys, nothing stored.
 *   chess.com: https://www.chess.com/news/view/published-data-api
 *   lichess:   https://lichess.org/api#tag/Games/operation/apiGamesUser
 *
 * Every game is normalised to one shape (see normaliseChesscom / normaliseLichess):
 *   { site, id, url, start, end, timeClass, tc, rated, color, result, how,
 *     myRating, myRatingBefore, oppRating, opp, eco, opening, moves, clocks,
 *     accuracy, oppAccuracy, analysis (lichess) }
 * and the fetch also returns stats: { <time class>: { best, bestDate, bestUrl, percentile } }.
 * Times are epoch milliseconds. Ratings are the player's rating after the game.
 */
(function (root) {
  'use strict';
  var CW = root.CW = root.CW || {};

  function sleep(ms, signal) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(resolve, ms);
      if (signal) signal.addEventListener('abort', function () { clearTimeout(t); reject(abortError()); }, { once: true });
    });
  }
  function abortError() { var e = new Error('Cancelled'); e.name = 'AbortError'; return e; }
  function userError(msg) { var e = new Error(msg); e.user = true; return e; }

  // fetch with polite retries: 429 waits a minute (both sites ask for that), 5xx backs off.
  async function getWithRetry(url, opts, onWait) {
    for (var attempt = 0; attempt < 4; attempt++) {
      var res;
      try {
        res = await fetch(url, opts);
      } catch (err) {
        if (err.name === 'AbortError') throw err;
        if (attempt === 3) throw userError('Could not reach ' + new URL(url).host + '. Check your connection, pause any ad blocker or VPN for this page (the site may be challenging that traffic), and try again.');
        await sleep(2000 * (attempt + 1), opts && opts.signal);
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        var wait = res.status === 429 ? 61000 : 3000 * (attempt + 1);
        if (onWait) onWait(wait, res.status);
        await sleep(wait, opts && opts.signal);
        continue;
      }
      return res;
    }
    throw userError(new URL(url).host + ' is busy right now. Give it a minute and try again.');
  }

  /* ---------------- PGN helpers (chess.com) ---------------- */

  function pgnHeaders(pgn) {
    var h = {}, re = /\[(\w+)\s+"([^"]*)"\]/g, m;
    while ((m = re.exec(pgn))) h[m[1]] = m[2];
    return h;
  }

  // Splits movetext into SAN moves and the [%clk] after each one (seconds, or null).
  function pgnMoves(pgn) {
    var start = pgn.search(/\n\s*\n/);
    var text = start >= 0 ? pgn.slice(start) : pgn;
    var re = /\{([^}]*)\}|(\d+\.(?:\.\.)?)|([^\s{}]+)/g, m;
    var moves = [], clocks = [], anyClock = false;
    while ((m = re.exec(text))) {
      if (m[1] !== undefined) {
        var c = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/.exec(m[1]);
        if (c && moves.length) {
          clocks[moves.length - 1] = (+c[1]) * 3600 + (+c[2]) * 60 + parseFloat(c[3]);
          anyClock = true;
        }
      } else if (m[3] !== undefined) {
        var tok = m[3];
        if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(tok) || /^\$\d+$/.test(tok)) continue;
        moves.push(tok);
        clocks.push(null);
      }
    }
    return { moves: moves, clocks: anyClock ? clocks : null };
  }

  function utcFromPgn(date, time) {
    if (!date || !time) return null;
    var d = date.split('.'), t = time.split(':');
    if (d.length !== 3 || t.length < 2) return null;
    var v = Date.UTC(+d[0], +d[1] - 1, +d[2], +t[0], +t[1], +(t[2] || 0));
    return isNaN(v) ? null : v;
  }

  // "https://www.chess.com/openings/Queens-Pawn-Opening-Zukertort-Variation-2...Bf5-3.e3-e6"
  //   -> "Queen's Pawn Opening: Zukertort Variation"
  var POSSESSIVE = {
    Queens: "Queen's", Kings: "King's", Alekhines: "Alekhine's", Petrovs: "Petrov's", Petroffs: "Petroff's",
    Owens: "Owen's", Birds: "Bird's", Bishops: "Bishop's", Larsens: "Larsen's", Philidors: "Philidor's",
    Damianos: "Damiano's", Polerios: "Polerio's", Morphys: "Morphy's", Stonewalls: "Stonewall's",
    Hippopotamus: 'Hippopotamus', Napoleons: "Napoleon's", Elephants: "Elephant's", Grobs: "Grob's",
    Ponzianis: "Ponziani's", Lasker: 'Lasker', Robatsch: 'Robatsch', Smith: 'Smith', Pirc: 'Pirc'
  };
  var FAMILY_END = /^(Opening|Defense|Defence|Game|Gambit|Attack|System|Countergambit|Counterattack)$/;

  function openingFromChesscomUrl(url) {
    if (!url) return null;
    var slug = decodeURIComponent(url.split('/openings/')[1] || '');
    if (!slug) return null;
    var words = slug.replace(/Van-t-Kruijs/g, "Van't-Kruijs").split('-'), keep = [];
    for (var i = 0; i < words.length; i++) {
      if (/^\d/.test(words[i]) || /\.\.\./.test(words[i])) break; // move list starts
      keep.push(POSSESSIVE[words[i]] || words[i]);
    }
    while (keep.length > 1 && /^(with|and|the|in|of|on|from|vs)$/i.test(keep[keep.length - 1])) keep.pop();
    if (!keep.length) return null;
    var cut = keep.findIndex(function (w) { return FAMILY_END.test(w); });
    if (cut < 0) cut = Math.min(1, keep.length - 1);
    var family = keep.slice(0, cut + 1).join(' ');
    var rest = keep.slice(cut + 1).join(' ');
    return { family: family, name: rest ? family + ': ' + rest : family };
  }

  function parseTimeControl(tc) {
    if (!tc) return null;
    if (tc.indexOf('/') >= 0) return { daily: true, seconds: +tc.split('/')[1] };
    var p = tc.split('+');
    return { base: +p[0], inc: +(p[1] || 0) };
  }

  var CC_LOSS = { checkmated: 'checkmate', resigned: 'resign', timeout: 'timeout', abandoned: 'abandon', lose: 'other', kingofthehill: 'other', threecheck: 'other', bughousepartnerlose: 'other' };
  var CC_DRAW = { agreed: 'agreement', repetition: 'repetition', stalemate: 'stalemate', insufficient: 'insufficient', '50move': '50move', timevsinsufficient: 'timeout-vs-insufficient' };

  function normaliseChesscom(g, me) {
    if (g.rules !== 'chess') return { skip: 'variant' };
    if (g.initial_setup && g.initial_setup.indexOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR') !== 0) return { skip: 'variant' };
    var color = g.white.username.toLowerCase() === me ? 'white' : g.black.username.toLowerCase() === me ? 'black' : null;
    if (!color) return { skip: 'other' };
    var mine = g[color], theirs = g[color === 'white' ? 'black' : 'white'];
    var result, how;
    if (mine.result === 'win') { result = 'win'; how = CC_LOSS[theirs.result] || 'other'; }
    else if (CC_DRAW[mine.result]) { result = 'draw'; how = CC_DRAW[mine.result]; }
    else { result = 'loss'; how = CC_LOSS[mine.result] || 'other'; }
    var h = pgnHeaders(g.pgn || '');
    var mv = pgnMoves(g.pgn || '');
    var op = openingFromChesscomUrl(h.ECOUrl || g.eco);
    var end = g.end_time * 1000;
    var start = utcFromPgn(h.UTCDate || h.Date, h.UTCTime || h.StartTime);
    if (start && start > end) start = null;
    var tc = parseTimeControl(g.time_control);
    return {
      site: 'chesscom',
      id: g.uuid || g.url,
      url: g.url,
      start: start,
      end: end,
      timeClass: g.time_class,
      tc: tc,
      tcLabel: tc && !tc.daily ? (tc.base >= 60 ? tc.base / 60 : tc.base + 's') + '+' + tc.inc : 'daily',
      rated: !!g.rated,
      color: color,
      result: result,
      how: how,
      myRating: mine.rating,
      myRatingBefore: null,
      oppRating: theirs.rating,
      oppRatingBefore: null,
      opp: theirs.username,
      oppKey: theirs.username.toLowerCase(),
      eco: h.ECO || null,
      opening: op ? op.name : null,
      openingFamily: op ? op.family : null,
      moves: mv.moves,
      clocks: mv.clocks,
      accuracy: g.accuracies ? g.accuracies[color] : null,
      oppAccuracy: g.accuracies ? g.accuracies[color === 'white' ? 'black' : 'white'] : null,
      finalFen: g.fen || null
    };
  }

  async function fetchChesscom(user, year, opts) {
    opts = opts || {};
    var me = user.trim().toLowerCase();
    var base = 'https://api.chess.com/pub/player/' + encodeURIComponent(me);
    var init = { signal: opts.signal, headers: opts.headers || {} };
    var progress = opts.onProgress || function () {};
    progress({ stage: 'profile', text: 'Looking up ' + user + ' on chess.com' });

    var profRes = await getWithRetry(base, init, waitNote(progress));
    if (profRes.status === 404) throw userError('No chess.com player called "' + user + '". Check the spelling?');
    if (!profRes.ok) throw userError('chess.com said ' + profRes.status + ' for that player.');
    var profile = await profRes.json();

    var arcRes = await getWithRetry(base + '/games/archives', init, waitNote(progress));
    if (!arcRes.ok) throw userError('chess.com would not list games for ' + user + ' (' + arcRes.status + ').');
    var archives = (await arcRes.json()).archives || [];
    // Months that can hold local-time games of `year`: the year itself plus the
    // neighbouring Dec/Jan (time zones), and every earlier month back to the last
    // played one so each time control starts the year with a known rating.
    var wanted = archives.filter(function (u) {
      var m = /\/(\d{4})\/(\d{2})$/.exec(u);
      if (!m) return false;
      var y = +m[1], mo = +m[2];
      return y === year || (y === year - 1 && mo === 12) || (y === year + 1 && mo === 1);
    });
    var earlier = archives.filter(function (u) {
      var m = /\/(\d{4})\/(\d{2})$/.exec(u);
      return m && (+m[1] < year - 1 || (+m[1] === year - 1 && +m[2] < 12));
    });
    if (!wanted.some(function (u) { return u.indexOf('/' + year + '/') >= 0; })) {
      var yrs = archives.map(function (u) { return +(/\/(\d{4})\/\d{2}$/.exec(u) || [])[1]; }).filter(Boolean);
      var uniq = yrs.filter(function (y, i) { return yrs.indexOf(y) === i; });
      throw userError(user + ' has no chess.com games in ' + year + '.' + (uniq.length ? ' Years with games: ' + uniq.join(', ') + '.' : ''));
    }

    var raw = [];
    for (var i = 0; i < wanted.length; i++) {
      var ym = /(\d{4})\/(\d{2})$/.exec(wanted[i]);
      progress({ stage: 'games', done: i, total: wanted.length, text: 'Fetching ' + monthName(+ym[2] - 1) + ' ' + ym[1] + ' (' + raw.length.toLocaleString() + ' games so far)' });
      var res = await getWithRetry(wanted[i], init, waitNote(progress));
      if (!res.ok) throw userError('chess.com failed on ' + ym[0] + ' (' + res.status + ').');
      raw = raw.concat((await res.json()).games || []);
    }
    var games = [], skipped = { variant: 0, other: 0 };
    raw.forEach(function (g) {
      var n = normaliseChesscom(g, me);
      if (n.skip) skipped[n.skip]++; else games.push(n);
    });

    // Rating baseline: chess.com only gives ratings after each game, so the year's
    // starting rating for a time control is the last rated game before 1 January.
    // Walk back through earlier months (at most six) until every time control
    // played this year has one.
    var jan1 = new Date(year, 0, 1).getTime();
    var need = {};
    games.forEach(function (g) { if (g.rated && g.end >= jan1) need[g.timeClass] = true; });
    games.forEach(function (g) { if (g.rated && g.end < jan1) delete need[g.timeClass]; });
    for (var k = earlier.length - 1, tries = 0; k >= 0 && tries < 6 && Object.keys(need).length; k--, tries++) {
      progress({ stage: 'games', done: wanted.length, total: wanted.length, text: 'Finding your starting ratings' });
      try {
        var r2 = await getWithRetry(earlier[k], init, waitNote(progress));
        if (!r2.ok) break;
        var found = {};
        ((await r2.json()).games || []).forEach(function (g) {
          var n = normaliseChesscom(g, me);
          if (!n.skip && n.rated && need[n.timeClass]) { games.unshift(n); found[n.timeClass] = true; }
        });
        Object.keys(found).forEach(function (c) { delete need[c]; });
      } catch (e) { if (e.name === 'AbortError') throw e; break; }
    }
    progress({ stage: 'games', done: wanted.length, total: wanted.length, text: 'Looking up your all-time bests' });
    var stats = await fetchChesscomStats(me, init);
    progress({ stage: 'games', done: wanted.length, total: wanted.length, text: 'Got ' + games.length.toLocaleString() + ' games' });
    return {
      site: 'chesscom',
      stats: stats,
      user: profile.username || me,
      displayName: (profile.url || '').split('/member/')[1] || user,
      avatar: profile.avatar || null,
      profileUrl: profile.url || null,
      games: games,
      skipped: skipped
    };
  }

  // All-time best rating per time control (chess.com keeps these on /stats).
  // Optional: if it fails, the report just leaves the comparison out.
  async function fetchChesscomStats(user, init) {
    try {
      var res = await getWithRetry('https://api.chess.com/pub/player/' + encodeURIComponent(user.toLowerCase()) + '/stats', init || {});
      if (!res.ok) return null;
      var js = await res.json(), out = {};
      [['chess_bullet', 'bullet'], ['chess_blitz', 'blitz'], ['chess_rapid', 'rapid'], ['chess_daily', 'daily']].forEach(function (p) {
        var x = js[p[0]];
        if (!x) return;
        out[p[1]] = {
          last: x.last ? x.last.rating : null,
          best: x.best ? x.best.rating : null,
          bestDate: x.best && x.best.date ? x.best.date * 1000 : null,
          bestUrl: x.best ? x.best.game || null : null
        };
      });
      return out;
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      return null;
    }
  }

  /* ---------------- lichess ---------------- */

  var LI_HOW = { mate: 'checkmate', resign: 'resign', outoftime: 'timeout', timeout: 'abandon', draw: 'agreement', stalemate: 'stalemate', cheat: 'other', variantEnd: 'other', insufficientMaterialClaim: 'insufficient', unknownFinish: 'other' };
  var LI_CLASS = { ultraBullet: 'ultrabullet', bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', classical: 'classical', correspondence: 'daily' };

  function normaliseLichess(g, uid) {
    if (g.variant !== 'standard') return { skip: 'variant' };
    if (['created', 'started', 'aborted', 'noStart'].indexOf(g.status) >= 0) return { skip: 'other' };
    var w = g.players.white, b = g.players.black;
    var color = w.user && w.user.id === uid ? 'white' : b.user && b.user.id === uid ? 'black' : null;
    if (!color) return { skip: 'other' };
    var mine = g.players[color], theirs = g.players[color === 'white' ? 'black' : 'white'];
    var result = g.winner ? (g.winner === color ? 'win' : 'loss') : 'draw';
    var how = LI_HOW[g.status] || 'other';
    if (result === 'draw' && g.status === 'outoftime') how = 'timeout-vs-insufficient';
    var moves = g.moves ? g.moves.split(' ') : [];
    var clocks = g.clocks && g.clocks.length ? g.clocks.map(function (c) { return c / 100; }) : null;
    var tc = g.clock ? { base: g.clock.initial, inc: g.clock.increment } : { daily: true, seconds: (g.daysPerTurn || 1) * 86400 };
    var oppName = theirs.user ? theirs.user.name : theirs.aiLevel ? 'Stockfish level ' + theirs.aiLevel : 'Anonymous';
    var opening = g.opening ? g.opening.name : null;
    return {
      site: 'lichess',
      id: g.id,
      url: 'https://lichess.org/' + g.id + (color === 'black' ? '/black' : ''),
      start: g.createdAt,
      end: g.lastMoveAt || g.createdAt,
      timeClass: LI_CLASS[g.speed] || g.speed,
      tc: tc,
      tcLabel: tc.daily ? 'daily' : (tc.base >= 60 ? tc.base / 60 : tc.base + 's') + '+' + tc.inc,
      rated: !!g.rated,
      color: color,
      result: result,
      how: how,
      myRating: mine.rating != null ? mine.rating + (mine.ratingDiff || 0) : null,
      myRatingBefore: mine.rating != null ? mine.rating : null,
      oppRating: theirs.rating != null ? theirs.rating + (theirs.ratingDiff || 0) : null,
      oppRatingBefore: theirs.rating != null ? theirs.rating : null,
      opp: oppName,
      oppKey: theirs.user ? theirs.user.id : oppName.toLowerCase(),
      isBot: !theirs.user || theirs.user.title === 'BOT',
      eco: g.opening ? g.opening.eco : null,
      opening: opening,
      openingFamily: opening ? opening.split(':')[0].trim() : null,
      moves: moves,
      clocks: clocks,
      accuracy: mine.analysis && mine.analysis.accuracy != null ? mine.analysis.accuracy : null,
      oppAccuracy: theirs.analysis && theirs.analysis.accuracy != null ? theirs.analysis.accuracy : null,
      // lichess computer analysis, when someone requested it for this game
      analysis: mine.analysis && mine.analysis.acpl != null ? { inaccuracy: mine.analysis.inaccuracy || 0, mistake: mine.analysis.mistake || 0, blunder: mine.analysis.blunder || 0, acpl: mine.analysis.acpl } : null,
      finalFen: null
    };
  }

  async function fetchLichess(user, year, opts) {
    opts = opts || {};
    var progress = opts.onProgress || function () {};
    var uid = user.trim().toLowerCase();
    var init = { signal: opts.signal, headers: Object.assign({}, opts.headers || {}) };
    progress({ stage: 'profile', text: 'Looking up ' + user + ' on lichess' });
    var pr = await getWithRetry('https://lichess.org/api/user/' + encodeURIComponent(uid), init, waitNote(progress));
    if (pr.status === 404) throw userError('No lichess player called "' + user + '". Check the spelling?');
    if (!pr.ok) throw userError('lichess said ' + pr.status + ' for that player.');
    var profile = await pr.json();
    if (profile.disabled) throw userError('That lichess account is closed, so its games cannot be exported.');
    if (profile.tosViolation) throw userError('lichess hides games for that account.');

    var since = new Date(year, 0, 1).getTime();
    var until = new Date(year + 1, 0, 1).getTime();
    var games = [], skipped = { variant: 0, other: 0 }, rawCount = 0;
    // Games stream newest-first, ~20-30 a second for anonymous requests. If the
    // stream is cut (rate limit, network), resume from the oldest game we have.
    for (var round = 0; round < 6; round++) {
      var url = 'https://lichess.org/api/games/user/' + encodeURIComponent(uid) +
        '?since=' + since + '&until=' + until + '&moves=true&clocks=true&opening=true&accuracy=true&tags=false';
      var res = await getWithRetry(url, Object.assign({}, init, { headers: Object.assign({ Accept: 'application/x-ndjson' }, init.headers) }), waitNote(progress));
      // the profile check passed, so a refusal here is lichess holding back the export:
      // a restricted account, or a pause after many downloads from one connection
      if (res.status === 404 || res.status === 403) throw userError('lichess found "' + user + '" but would not send their games (' + res.status + '). It does this for some restricted accounts, and for a while after many downloads from one connection. Try again later, or from another network.');
      if (!res.ok) throw userError('lichess said ' + res.status + ' while exporting games.');
      var oldest = null, complete = false;
      try {
        await readNdjson(res, function (g) {
          rawCount++;
          oldest = g.createdAt;
          var n = normaliseLichess(g, uid);
          if (n.skip) skipped[n.skip]++; else games.push(n);
          if (rawCount % 25 === 0) progress({ stage: 'games', count: rawCount, text: 'Streaming games from lichess: ' + rawCount.toLocaleString() + ' so far' });
        });
        complete = true;
      } catch (err) {
        if (err.name === 'AbortError') throw err;
      }
      if (complete) break;
      if (oldest) until = oldest; // the API's `until` is exclusive on createdAt
      await sleep(1500, opts.signal);
    }
    if (!rawCount) throw userError(user + ' has no lichess games in ' + year + '.');
    // All-time high and percentile per time control played (optional extras).
    var stats = {};
    var played = {};
    games.forEach(function (g) { played[g.timeClass] = true; });
    var PERF = { ultrabullet: 'ultraBullet', bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', classical: 'classical', daily: 'correspondence' };
    var keys = Object.keys(played).filter(function (k) { return PERF[k]; });
    for (var i = 0; i < keys.length; i++) {
      progress({ stage: 'games', count: rawCount, text: 'Looking up your ' + keys[i] + ' record' });
      try {
        var r = await getWithRetry('https://lichess.org/api/user/' + encodeURIComponent(uid) + '/perf/' + PERF[keys[i]], init);
        if (!r.ok) continue;
        var ps = await r.json();
        var hi = ps.stat && ps.stat.highest;
        stats[keys[i]] = {
          best: hi ? hi.int : null,
          bestDate: hi && hi.at ? new Date(hi.at).getTime() : null,
          bestUrl: hi && hi.gameId ? 'https://lichess.org/' + hi.gameId : null,
          percentile: typeof ps.percentile === 'number' ? ps.percentile : null
        };
      } catch (e) { if (e.name === 'AbortError') throw e; }
    }
    progress({ stage: 'games', count: rawCount, text: 'Got ' + rawCount.toLocaleString() + ' games' });
    return {
      site: 'lichess',
      stats: stats,
      user: profile.username || user,
      displayName: profile.username || user,
      avatar: null,
      profileUrl: 'https://lichess.org/@/' + (profile.username || uid),
      games: games,
      skipped: skipped
    };
  }

  async function readNdjson(res, onRow) {
    if (!res.body || !res.body.getReader) {
      (await res.text()).split('\n').forEach(function (l) { if (l.trim()) onRow(JSON.parse(l)); });
      return;
    }
    var reader = res.body.getReader(), dec = new TextDecoder(), buf = '';
    for (;;) {
      var chunk = await reader.read();
      if (chunk.done) break;
      buf += dec.decode(chunk.value, { stream: true });
      var nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        var line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line) onRow(JSON.parse(line));
      }
    }
    if (buf.trim()) onRow(JSON.parse(buf));
  }

  function waitNote(progress) {
    return function (ms, status) {
      progress({ stage: 'wait', text: status === 429 ? 'The site asked us to slow down. Waiting ' + Math.round(ms / 1000) + 's, then carrying on.' : 'Server hiccup, retrying in a moment.' });
    };
  }

  function monthName(i) {
    return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][i];
  }

  CW.sources = {
    chesscom: { label: 'Chess.com', fetchYear: fetchChesscom, normalise: normaliseChesscom, fetchStats: fetchChesscomStats },
    lichess: { label: 'Lichess', fetchYear: fetchLichess, normalise: normaliseLichess }
  };
  CW.pgnMoves = pgnMoves;
  CW.pgnHeaders = pgnHeaders;
  CW.openingFromChesscomUrl = openingFromChesscomUrl;
  CW.monthName = monthName;
})(typeof window !== 'undefined' ? window : globalThis);
