/*
 * Chess Wrapped - a small, fast SAN replayer.
 *
 * It replays a game's moves on a plain 64-square board so the analysis can see
 * material swings, castling, promotions and en passant. It is not a full rules
 * engine: it trusts that the moves came from a real game (they do: chess.com and
 * lichess only record legal moves), and only checks legality where SAN itself is
 * ambiguous (two pieces that could reach the square, one of them pinned).
 *
 * Squares are numbered rank * 8 + file, so a1 = 0, h1 = 7, a8 = 56.
 */
(function (root) {
  'use strict';
  var CW = root.CW = root.CW || {};

  var VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  var KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
  var KING = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  var ROOK_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  var BISHOP_DIRS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  var SAN_RE = /^([NBRQK])?([a-h])?([1-8])?(x)?([a-h])([1-8])(?:=?([NBRQ]))?$/;

  function startBoard() {
    var b = new Array(64).fill('.');
    var back = 'RNBQKBNR';
    for (var f = 0; f < 8; f++) {
      b[f] = back[f];
      b[8 + f] = 'P';
      b[48 + f] = 'p';
      b[56 + f] = back[f].toLowerCase();
    }
    return b;
  }

  function isWhitePiece(p) { return p !== '.' && p === p.toUpperCase(); }
  function own(p, white) { return p !== '.' && isWhitePiece(p) === white; }
  function sqName(s) { return 'abcdefgh'[s & 7] + ((s >> 3) + 1); }

  // Is square `sq` attacked by the side `byWhite`?
  function attacked(b, sq, byWhite) {
    var f = sq & 7, r = sq >> 3, i, df, dr, nf, nr, p;
    for (i = 0; i < 8; i++) {
      nf = f + KNIGHT[i][0]; nr = r + KNIGHT[i][1];
      if (nf < 0 || nf > 7 || nr < 0 || nr > 7) continue;
      p = b[nr * 8 + nf];
      if (p === (byWhite ? 'N' : 'n')) return true;
    }
    for (i = 0; i < 8; i++) {
      nf = f + KING[i][0]; nr = r + KING[i][1];
      if (nf < 0 || nf > 7 || nr < 0 || nr > 7) continue;
      p = b[nr * 8 + nf];
      if (p === (byWhite ? 'K' : 'k')) return true;
    }
    // pawns: a white pawn attacks upward, so it sits one rank below the target
    var pr = byWhite ? r - 1 : r + 1;
    if (pr >= 0 && pr <= 7) {
      for (df = -1; df <= 1; df += 2) {
        nf = f + df;
        if (nf < 0 || nf > 7) continue;
        if (b[pr * 8 + nf] === (byWhite ? 'P' : 'p')) return true;
      }
    }
    var dirs = [[ROOK_DIRS, byWhite ? 'RQ' : 'rq'], [BISHOP_DIRS, byWhite ? 'BQ' : 'bq']];
    for (var k = 0; k < 2; k++) {
      var set = dirs[k][0], hit = dirs[k][1];
      for (i = 0; i < 4; i++) {
        df = set[i][0]; dr = set[i][1];
        nf = f + df; nr = r + dr;
        while (nf >= 0 && nf <= 7 && nr >= 0 && nr <= 7) {
          p = b[nr * 8 + nf];
          if (p !== '.') { if (hit.indexOf(p) >= 0) return true; break; }
          nf += df; nr += dr;
        }
      }
    }
    return false;
  }

  function pathClear(b, from, to) {
    var ff = from & 7, fr = from >> 3, tf = to & 7, tr = to >> 3;
    var df = Math.sign(tf - ff), dr = Math.sign(tr - fr);
    var f = ff + df, r = fr + dr;
    while (f !== tf || r !== tr) {
      if (b[r * 8 + f] !== '.') return false;
      f += df; r += dr;
    }
    return true;
  }

  function canReach(b, type, from, to) {
    var df = Math.abs((to & 7) - (from & 7)), dr = Math.abs((to >> 3) - (from >> 3));
    switch (type) {
      case 'n': return (df === 1 && dr === 2) || (df === 2 && dr === 1);
      case 'k': return Math.max(df, dr) === 1;
      case 'b': return df === dr && df > 0 && pathClear(b, from, to);
      case 'r': return (df === 0) !== (dr === 0) && pathClear(b, from, to);
      case 'q': return ((df === dr && df > 0) || ((df === 0) !== (dr === 0))) && pathClear(b, from, to);
    }
    return false;
  }

  function leavesKingSafe(b, from, to, white) {
    var c = b.slice();
    c[to] = c[from]; c[from] = '.';
    var k = c.indexOf(white ? 'K' : 'k');
    return k < 0 || !attacked(c, k, !white);
  }

  /*
   * Replay a list of SAN moves from the standard start position.
   * Returns { ok, plies, diff: [white minus black material after each ply],
   *           castle: {white, black}, enPassant: [{ply, white}],
   *           promotions: [{ply, white, piece}], board, error,
   *           caps: {w, b} pieces captured by each side, checks: {w, b},
   *           queenGone: {w, b} first ply a side had no queen, kingFar: {w, b}
   *           furthest rank each king reached (0 = home rank), last: the last move }
   * With { track: true } it also returns moves: [{from, to, piece, cap, capSq,
   * rook, promo, san, check, mate}] and snaps: the 64-square board before the
   * first move and after every move, for drawing and animating a game.
   */
  function replay(sans, opts) {
    var track = !!(opts && opts.track);
    var b = startBoard();
    var white = true, ep = -1;
    var mat = { w: 39, b: 39 }, queens = { w: 1, b: 1 };
    var out = {
      ok: true, plies: 0, diff: [], castle: { white: null, black: null }, enPassant: [], promotions: [], board: b,
      caps: { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } },
      checks: { w: 0, b: 0 }, queenGone: { w: null, b: null }, kingFar: { w: 0, b: 0 }, last: null
    };
    if (track) { out.moves = []; out.snaps = [b.join('')]; }
    for (var ply = 0; ply < sans.length; ply++) {
      var raw = sans[ply];
      var san = raw.replace(/[+#?!]+$/g, '').replace(/[+#]/g, '');
      var side = white ? 'w' : 'b', foe = white ? 'b' : 'w';
      var newEp = -1;
      var mv = { from: -1, to: -1, piece: '', cap: '', capSq: -1, rook: null, promo: '', ep: false, castle: null, san: raw, check: /[+#]/.test(raw), mate: raw.indexOf('#') >= 0 };
      if (/^(O-O(-O)?|0-0(-0)?)$/.test(san)) {
        var r0 = white ? 0 : 56, long = san.length > 3;
        b[r0 + 4] = '.';
        if (long) { b[r0 + 2] = white ? 'K' : 'k'; b[r0 + 3] = b[r0]; b[r0] = '.'; }
        else { b[r0 + 6] = white ? 'K' : 'k'; b[r0 + 5] = b[r0 + 7]; b[r0 + 7] = '.'; }
        out.castle[white ? 'white' : 'black'] = { ply: ply, side: long ? 'queen' : 'king' };
        mv.from = r0 + 4; mv.to = r0 + (long ? 2 : 6); mv.piece = white ? 'K' : 'k';
        mv.rook = long ? [r0, r0 + 3] : [r0 + 7, r0 + 5]; mv.castle = long ? 'queen' : 'king';
      } else {
        var m = SAN_RE.exec(san);
        if (!m) return fail(out, ply, raw, 'unparsed');
        var piece = m[1] ? m[1].toLowerCase() : 'p';
        var to = (m[6].charCodeAt(0) - 49) * 8 + (m[5].charCodeAt(0) - 97);
        var from = -1;
        var captured = b[to];
        if (piece === 'p') {
          var dir = white ? 8 : -8;
          if (m[4]) {
            from = to - dir + ((m[2].charCodeAt(0) - 97) - (to & 7));
            if (captured === '.' && to === ep) {
              var victim = to - dir;
              captured = b[victim];
              b[victim] = '.';
              out.enPassant.push({ ply: ply, white: white });
              mv.ep = true; mv.capSq = victim;
            }
          } else if (b[to - dir] === (white ? 'P' : 'p')) {
            from = to - dir;
          } else {
            from = to - 2 * dir;
            newEp = to - dir;
          }
          if (b[from] !== (white ? 'P' : 'p')) return fail(out, ply, raw, 'no pawn');
        } else {
          var want = white ? piece.toUpperCase() : piece, cands = [];
          for (var s = 0; s < 64; s++) {
            if (b[s] !== want) continue;
            if (m[2] && (s & 7) !== m[2].charCodeAt(0) - 97) continue;
            if (m[3] && (s >> 3) !== m[3].charCodeAt(0) - 49) continue;
            if (canReach(b, piece, s, to)) cands.push(s);
          }
          if (cands.length > 1) cands = cands.filter(function (s) { return leavesKingSafe(b, s, to, white); });
          if (cands.length !== 1) return fail(out, ply, raw, cands.length ? 'ambiguous' : 'no piece');
          from = cands[0];
        }
        if (captured !== '.') {
          if (own(captured, white)) return fail(out, ply, raw, 'own capture');
          var ct = captured.toLowerCase();
          mat[foe] -= VALUE[ct];
          out.caps[side][ct]++;
          if (ct === 'q') queens[foe]--;
          mv.cap = captured;
          if (mv.capSq < 0) mv.capSq = to;
        }
        mv.from = from; mv.to = to; mv.piece = b[from];
        b[to] = b[from]; b[from] = '.';
        var promo = m[7] ? m[7].toLowerCase() : piece === 'p' && ((to >> 3) === 7 || (to >> 3) === 0) ? 'q' : '';
        // (some exports omit the =Q; a pawn reaching the last rank is then a queen)
        if (promo) {
          b[to] = white ? promo.toUpperCase() : promo;
          mat[side] += VALUE[promo] - 1;
          if (promo === 'q') queens[side]++;
          out.promotions.push({ ply: ply, white: white, piece: promo });
          mv.promo = b[to];
        }
      }
      if (mv.piece.toLowerCase() === 'k') {
        var far = white ? mv.to >> 3 : 7 - (mv.to >> 3);
        if (far > out.kingFar[side]) out.kingFar[side] = far;
      }
      if (mv.check) out.checks[side]++;
      if (queens[foe] === 0 && out.queenGone[foe] == null) out.queenGone[foe] = ply;
      ep = newEp;
      out.diff.push(mat.w - mat.b);
      out.plies = ply + 1;
      out.last = mv;
      if (track) { out.moves.push(mv); out.snaps.push(b.join('')); }
      white = !white;
    }
    return out;
  }

  // Squares holding pieces of side `byWhite` that attack square `sq`.
  function attackers(b, sq, byWhite) {
    var list = [], f = sq & 7, r = sq >> 3, i, nf, nr, p, s;
    var mine = function (ch) { return b[s] === (byWhite ? ch.toUpperCase() : ch); };
    for (i = 0; i < 8; i++) {
      nf = f + KNIGHT[i][0]; nr = r + KNIGHT[i][1];
      if (nf < 0 || nf > 7 || nr < 0 || nr > 7) continue;
      s = nr * 8 + nf; if (mine('n')) list.push(s);
    }
    for (i = 0; i < 8; i++) {
      nf = f + KING[i][0]; nr = r + KING[i][1];
      if (nf < 0 || nf > 7 || nr < 0 || nr > 7) continue;
      s = nr * 8 + nf; if (mine('k')) list.push(s);
    }
    var pr = byWhite ? r - 1 : r + 1;
    if (pr >= 0 && pr <= 7) for (var df = -1; df <= 1; df += 2) {
      nf = f + df; if (nf < 0 || nf > 7) continue;
      s = pr * 8 + nf; if (mine('p')) list.push(s);
    }
    var sets = [[ROOK_DIRS, 'r'], [BISHOP_DIRS, 'b']];
    for (var k = 0; k < 2; k++) for (i = 0; i < 4; i++) {
      var d = sets[k][0][i];
      nf = f + d[0]; nr = r + d[1];
      while (nf >= 0 && nf <= 7 && nr >= 0 && nr <= 7) {
        s = nr * 8 + nf; p = b[s];
        if (p !== '.') { if (mine(sets[k][1]) || mine('q')) list.push(s); break; }
        nf += d[0]; nr += d[1];
      }
    }
    return list;
  }

  /*
   * What kind of checkmate ended a replayed game (call only when the last move
   * mated). Returns { by: Q R B N P K or O (castling), kingSq, mover (true when
   * white mated), patterns: [...] } where patterns can hold smothered, back-rank,
   * double, discovered, en-passant, castling, promotion, pawn, king.
   */
  function mateInfo(r) {
    var mv = r.last, b = r.board;
    if (!mv) return null;
    var whiteMated = mv.piece === mv.piece.toLowerCase(); // black just moved
    var kingSq = b.indexOf(whiteMated ? 'K' : 'k');
    if (kingSq < 0) return null;
    var checkers = attackers(b, kingSq, !whiteMated);
    var type = mv.castle ? 'O' : mv.piece.toUpperCase();
    var pats = [];
    var kf = kingSq & 7, kr = kingSq >> 3;
    var around = [];
    for (var i = 0; i < 8; i++) {
      var nf = kf + KING[i][0], nr = kr + KING[i][1];
      if (nf >= 0 && nf <= 7 && nr >= 0 && nr <= 7) around.push(nr * 8 + nf);
    }
    var ownAt = function (s) { return own(b[s], whiteMated); };
    if (checkers.length === 1 && b[checkers[0]].toLowerCase() === 'n' && around.every(ownAt)) pats.push('smothered');
    var home = whiteMated ? 0 : 7, ahead = whiteMated ? 1 : -1;
    if (kr === home && checkers.some(function (s) { return (s >> 3) === home && 'rq'.indexOf(b[s].toLowerCase()) >= 0; }) &&
        around.filter(function (s) { return (s >> 3) === home + ahead; }).every(ownAt)) pats.push('back-rank');
    if (checkers.length >= 2) pats.push('double');
    else if (checkers.length === 1 && checkers[0] !== mv.to && !(mv.rook && checkers[0] === mv.rook[1])) pats.push('discovered');
    if (mv.ep) pats.push('en-passant');
    if (mv.castle) pats.push('castling');
    if (mv.promo) pats.push('promotion');
    else if (type === 'P') pats.push('pawn');
    if (type === 'K') pats.push('king');
    return { by: mv.promo ? mv.promo.toUpperCase() : type, kingSq: kingSq, whiteMated: whiteMated, patterns: pats };
  }

  function fail(out, ply, san, why) {
    out.ok = false;
    out.error = why + ' at ply ' + (ply + 1) + ' (' + san + ')';
    return out;
  }

  // FEN piece-placement field, for checking the replayer against a site's final FEN.
  function placement(b) {
    var rows = [];
    for (var r = 7; r >= 0; r--) {
      var row = '', empty = 0;
      for (var f = 0; f < 8; f++) {
        var p = b[r * 8 + f];
        if (p === '.') { empty++; continue; }
        if (empty) { row += empty; empty = 0; }
        row += p;
      }
      rows.push(row + (empty ? empty : ''));
    }
    return rows.join('/');
  }

  /*
   * Material advantage that survived the opponent's reply, from one side's view.
   * A trade (I take, you take back) never counts as being "up": the swing has to
   * hold for `hold` plies. Returns { max, min, final }.
   */
  function settledSwing(diff, asWhite, hold) {
    hold = hold || 3;
    var sign = asWhite ? 1 : -1, max = 0, min = 0;
    for (var i = 0; i < diff.length; i++) {
      var lo = Infinity, hi = -Infinity;
      for (var j = i; j < Math.min(diff.length, i + hold); j++) {
        var v = diff[j] * sign;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (lo > max) max = lo;
      if (hi < min) min = hi;
    }
    var fin = diff.length ? diff[diff.length - 1] * sign : 0;
    return { max: max, min: min, final: fin };
  }

  CW.replay = replay;
  CW.mateInfo = mateInfo;
  CW.attackers = attackers;
  CW.placement = placement;
  CW.settledSwing = settledSwing;
  CW.sqName = sqName;
})(typeof window !== 'undefined' ? window : globalThis);
