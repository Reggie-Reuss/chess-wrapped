/*
 * Chess Wrapped - persona and coach notes.
 *
 * Both are plain rules over the report from analyze.js. A coach note only shows
 * when the sample is big enough and the gap is unlikely to be noise (a simple
 * two-proportion z-test), so a small account gets fewer notes, not made-up ones.
 * These are patterns in your games, not proof of cause and effect.
 */
(function (root) {
  'use strict';
  const CW = root.CW = root.CW || {};

  const pct = x => Math.round(x * 100) + '%';
  const pts = x => Math.round(Math.abs(x) * 100);

  // z score for the gap between two win rates
  function z(a, b) {
    if (!a || !b || a.games < 1 || b.games < 1) return 0;
    const p1 = a.w / a.games, p2 = b.w / b.games;
    const p = (a.w + b.w) / (a.games + b.games);
    const se = Math.sqrt(p * (1 - p) * (1 / a.games + 1 / b.games));
    return se ? (p1 - p2) / se : 0;
  }
  const real = (a, b, minN, minGap) => a && b && a.games >= minN && b.games >= minN &&
    Math.abs(a.w / a.games - b.w / b.games) >= minGap && Math.abs(z(a, b)) >= 2;

  /* ---------------- persona ---------------- */

  // Each personality is one number from your games, placed between two anchors:
  // `lo` is an ordinary player (0% match) and `hi` is the textbook case (90%);
  // past the textbook case the match creeps toward 99% instead of clipping, so
  // extreme players still rank. The anchors are judgement calls, not population
  // statistics; `null` means too few games to say. A title needs 40% to be yours.
  const PERSONAS = [
    { key: 'speed', title: 'The Speed Demon', line: 'Bullet is your native language. Thinking is for people with more than a minute.',
      lo: 0.10, hi: 0.85, metric: R => share(R, ['bullet', 'ultrabullet']) },
    { key: 'owl', title: 'The Night Owl', line: 'Your best ideas (and worst blunders) arrive after 10pm.',
      lo: 0.08, hi: 0.45, metric: R => part(R, 'night').share },
    { key: 'bird', title: 'The Early Bird', line: 'Coffee, then a few games before the world wakes up.',
      lo: 0.12, hi: 0.45, metric: R => part(R, 'morning').share },
    { key: 'weekend', title: 'The Weekend Warrior', line: 'Weekdays are for work. Saturdays are for the board.',
      lo: 2 / 7, hi: 0.60, metric: R => R.weekend.share },
    { key: 'marathon', title: 'The Marathoner', line: 'One more game. Then one more. Then the sun is up.',
      lo: 0, hi: 1, metric: R => R.sessions.longest ? Math.max((R.sessions.avgGames - 2) / 8, (R.sessions.longest.games - 10) / 70) : null },
    { key: 'flagger', title: 'The Clock Assassin', line: "Who needs checkmate when your opponent's clock can do it for you?",
      lo: 0.10, hi: 0.60, metric: R => R.totals.w >= 20 ? (R.how.win.timeout || 0) / R.totals.w : null },
    { key: 'executioner', title: 'The Executioner', line: 'You do not wait for resignations. You finish the job.',
      lo: 0.15, hi: 0.60, metric: R => R.totals.w >= 20 ? (R.how.win.checkmate || 0) / R.totals.w : null },
    { key: 'comeback', title: 'The Comeback Kid', line: 'Down a rook? You call that a warm-up.',
      lo: 0.03, hi: 0.30, metric: R => R.totals.w >= 20 ? R.material.comebacks / R.totals.w : null },
    { key: 'loyal', title: 'The Creature of Habit', line: 'You found your opening and you are not letting go.',
      lo: 0.20, hi: 0.85, metric: R => { const o = R.openings.white[0]; return o && R.color.white.games >= 20 ? o.games / R.color.white.games : null; } },
    { key: 'slayer', title: 'The Giant Slayer', line: 'Higher-rated opponents keep finding out the hard way.',
      lo: 0.15, hi: 0.50, metric: R => { const b = R.vsStrength.find(x => x.key === 'much-higher'); return b && b.games >= 15 ? b.winRate : null; } },
    { key: 'devotee', title: 'The Daily Devotee', line: 'Chess is not a hobby for you. It is a habit.',
      lo: 0.20, hi: 0.90, metric: R => R.totals.daysPlayed / Math.max(60, R.totals.spanDays || 365) },
    { key: 'steady', title: 'The Unbothered', line: 'A loss does not rattle you. You just queue the next one.',
      // score against Elo expectation after a loss minus after a win: matchmaking hands you easier games after a loss
      lo: -0.04, hi: 0.12, metric: R => { const s = R.sessions; return s.afterLoss.games >= 40 && s.afterWin.games >= 40 && s.afterLoss.vsExpected != null && s.afterWin.vsExpected != null ? s.afterLoss.vsExpected - s.afterWin.vsExpected : null; } }
  ];
  const QUALIFY = 0.4;
  function match(p, R) {
    let m = null;
    try { m = p.metric(R); } catch (e) { m = null; }
    if (m == null || !isFinite(m)) return null;
    const x = (m - p.lo) / (p.hi - p.lo);
    if (x <= 0) return 0;
    // 99% at most: nobody is all one thing
    return x <= 1 ? 0.9 * x : Math.min(0.99, 0.9 + 0.09 * (1 - Math.exp(-2 * (x - 1))));
  }
  function share(R, keys) { return R.classes.filter(c => keys.indexOf(c.key) >= 0).reduce((s, c) => s + c.share, 0); }
  function part(R, key) { return R.dayParts.find(p => p.key === key); }

  // the number behind each personality, shown on its card
  const n = x => Math.round(x).toLocaleString();
  const WHY = {
    speed: R => pct(share(R, ['bullet', 'ultrabullet'])) + ' of your games were bullet',
    owl: R => pct(part(R, 'night').share) + ' of your games started after 10pm',
    bird: R => pct(part(R, 'morning').share) + ' of your games started before noon',
    weekend: R => pct(R.weekend.share) + ' of your games were on weekends',
    marathon: R => 'Your longest sitting was ' + n(R.sessions.longest.games) + ' games',
    flagger: R => n(R.how.win.timeout || 0) + ' of your ' + n(R.totals.w) + ' wins came on time',
    executioner: R => n(R.how.win.checkmate || 0) + ' of your ' + n(R.totals.w) + ' wins were checkmates',
    comeback: R => n(R.material.comebacks) + ' wins from a rook down or worse',
    loyal: R => 'The ' + R.openings.white[0].name + ' in ' + pct(R.openings.white[0].games / R.color.white.games) + ' of your White games',
    slayer: R => pct(R.vsStrength.find(x => x.key === 'much-higher').winRate) + ' won against players rated far above you',
    devotee: R => n(R.totals.daysPlayed) + ' days at the board, out of ' + n(Math.max(R.totals.daysPlayed, R.totals.spanDays || 0)),
    steady: R => pct(R.sessions.afterLoss.winRate) + ' won right after a loss, ' + pct(R.sessions.afterWin.winRate) + ' after a win'
  };

  CW.persona = function (R) {
    const why = p => { try { return WHY[p.key] ? WHY[p.key](R) : null; } catch (e) { return null; } };
    const ranked = PERSONAS.map(p => ({ key: p.key, title: p.title, line: p.line, match: match(p, R) }))
      .filter(p => p.match != null).sort((a, b) => b.match - a.match);
    const top = ranked[0];
    const main = top && top.match >= QUALIFY ? top : { key: 'allround', title: 'The All-Rounder', line: 'No single habit defines you. You just play.', match: null };
    const rest = ranked.filter(p => p !== main);
    const runners = rest.slice(0, 4).map(p => ({ key: p.key, title: p.title, match: p.match, why: why(p) }));
    const traits = rest.filter(p => p.match >= QUALIFY).slice(0, 3);
    return {
      key: main.key, title: main.title, line: main.line, why: why(main), match: main.match,
      runners: runners,
      all: ranked.map(p => ({ key: p.key, title: p.title, match: p.match, why: why(p) })),
      traits: traits.map(p => p.title), traitWhy: traits.map(why)
    };
  };
  CW.PERSONAS = PERSONAS.map(p => ({ key: p.key, title: p.title, lo: p.lo, hi: p.hi }));

  /* ---------------- coach notes ---------------- */

  CW.insights = function (R) {
    const out = [];
    const note = (kind, weight, title, body, stat, board) => out.push({ kind: kind, weight: weight, title: title, body: body, stat: stat || null, board: board || null });
    const s = R.sessions, t = R.totals;

    // Tilt: what happens right after a result. Matchmaking pairs you up after a
    // win and down after a loss, so the gate is score against Elo expectation.
    const xw = s.afterWin.vsExpected, xl = s.afterLoss.vsExpected;
    const tiltReady = s.afterLoss.games >= 40 && s.afterWin.games >= 40 && xw != null && xl != null;
    if (tiltReady && xw - xl >= 0.05 && Math.abs(z(s.afterWin, s.afterLoss)) >= 2) {
      const two = s.afterTwoLosses.games >= 25 ? ' After two losses in a row it is ' + pct(s.afterTwoLosses.winRate) + '.' : '';
      note('leak', pts(xw - xl), 'Losses follow losses',
        'Right after a loss you win ' + pct(s.afterLoss.winRate) + ' of the next game, against ' + pct(s.afterWin.winRate) + ' right after a win, and that gap holds after allowing for who you were paired with.' + two +
        (s.afterLoss.rating < 0 ? ' The games right after a loss cost you ' + Math.abs(s.afterLoss.rating) + ' rating points this year.' : '') +
        ' A short break after a loss (stand up, a minute away) is the cheapest rating you will ever gain.',
        { value: pct(s.afterLoss.winRate), label: 'win rate after a loss' });
    } else if (tiltReady && xl - xw >= 0.05 && Math.abs(z(s.afterWin, s.afterLoss)) >= 2) {
      note('leak', pts(xl - xw), 'Your shakiest game is the one after a win',
        'Right after a win you win only ' + pct(s.afterWin.winRate) + ' of the next game, against ' + pct(s.afterLoss.winRate) + ' after a loss. ' +
        (s.afterWin.rating < 0 ? 'Those ' + s.afterWin.games + ' games cost you ' + Math.abs(s.afterWin.rating) + ' rating points' + (s.afterLoss.rating > 0 ? ', while the games after a loss gained ' + s.afterLoss.rating : '') + '. ' :
          'Some of that is matchmaking, but you still score ' + pts(xl - xw) + ' points further below expectation after a win. ') +
        'A loss focuses you; a win relaxes you. After a win, take a short break or call it a session.',
        { value: pct(s.afterWin.winRate), label: 'win rate after a win' });
    } else if (tiltReady && xl >= xw - 0.02) {
      note('strength', 3, 'Losses do not rattle you',
        'You win ' + pct(s.afterLoss.winRate) + ' right after a loss and ' + pct(s.afterWin.winRate) + ' right after a win. Plenty of players cannot say that.');
    }

    // Fatigue: early vs late in a session
    const early = s.byPosition[0], late = mergeWdl(s.byPosition.slice(3));
    if (real(early, late, 40, 0.05) && late.w / late.games < early.w / early.games) {
      note('leak', pts(early.w / early.games - late.w / late.games), 'Long sessions cost you',
        'You win ' + pct(early.w / early.games) + ' of the first three games in a sitting but only ' + pct(late.w / late.games) +
        ' from game 11 on. Try a cap of about ten games and come back fresh.',
        { value: pct(late.w / late.games), label: 'win rate from game 11 on' });
    }

    // The clock
    const lossCount = t.l || 0;
    const timeLosses = R.how.loss.timeout || 0;
    if (lossCount >= 30 && timeLosses / lossCount >= 0.3) {
      const ahead = R.material.flaggedWhileAhead;
      const slowStart = R.clock.openingShare.some(x => x.share >= 0.15 && x.key !== 'daily');
      const noInc = R.topClass && /\+0$/.test(R.topClass.topTc || '');
      note('leak', pts(timeLosses / lossCount) / 2, 'The clock beats you more than your opponents do',
        pct(timeLosses / lossCount) + ' of your losses (' + timeLosses + ') were on time' +
        (ahead ? ', and in ' + ahead + ' of them you were up material when the flag fell' : '') + '. ' +
        (slowStart ? 'You spend a lot of clock in the opening; knowing your first eight moves cold buys it back.' :
          noInc ? 'Your openings are already quick, and ' + R.topClass.topTc + ' has no increment, so the clock decides a lot. A stretch of games with increment (2+1, 3+2) shows how many of these are chess losses and how many are clock losses.' :
          'Your openings are already quick, so the time goes in the middlegame: look for the simple move when one is good enough.'),
        { value: timeLosses, label: 'losses on time' });
    }
    const os = R.clock.openingShare.filter(x => x.n >= 30 && x.share >= 0.2 && x.key !== 'daily');
    if (os.length) {
      const x = os.sort((a, b) => b.share - a.share)[0];
      note('tip', pts(x.share) / 2, 'Your opening eats your clock',
        'In ' + x.label.toLowerCase() + ', a typical game has used ' + pct(x.share) + ' of your starting time by your 10th move. Know your first eight moves cold and that time comes back for the middlegame.',
        { value: pct(x.share), label: 'of the clock gone by move 10' });
    }
    const sc = R.clock.scrambles;
    if (sc.games >= 30 && (sc.winRate >= 0.58 || sc.winRate <= 0.42)) {
      if (sc.winRate >= 0.58) note('strength', pts(sc.winRate - 0.5), 'Scrambles are your playground',
        'When both clocks run low you win ' + pct(sc.winRate) + ' (' + sc.w + '-' + sc.l + '). Your hands are faster than your opponents.');
      else note('leak', pts(0.5 - sc.winRate), 'Scrambles go against you',
        'When both clocks run low you win only ' + pct(sc.winRate) + ' (' + sc.w + '-' + sc.l + '). Avoid them: bank time earlier, and use increment games to practise fast, safe moves.');
    }

    // Thrown games
    if (R.material.blown >= 5 && lossCount && R.material.blownLosses / lossCount >= 0.08) {
      note('leak', pts(R.material.blownLosses / lossCount), 'Winning is not the same as won',
        'You were up a rook or more (and kept it for a move) in ' + R.material.blown + ' games you did not win: ' +
        R.material.blownLosses + ' losses and ' + R.material.blownDraws + ' draws' + (R.material.blownRating < 0 ? ', about ' + Math.abs(R.material.blownRating) + ' rating points' : '') +
        '. ' + ((R.material.blownByHow.timeout || 0) / R.material.blown >= 0.5 ? 'Most ended on your clock, so when you are ahead, trade pieces and play fast, safe moves instead of hunting for mate.' : 'When you are ahead, trade pieces, check for checks, and do not rush.'),
        { value: R.material.blown, label: 'winning games thrown' });
    }
    if (R.material.stalemateWhileWinning >= 2) {
      note('tip', 2, 'Watch for stalemate',
        R.material.stalemateWhileWinning + ' games ended in stalemate while you were well ahead. Before each move in a winning endgame, make sure their king has a square.');
    }

    // Time of day, in rating points first (they already allow for opponent strength)
    const rp = R.dayParts.filter(p => p.games >= 50).sort((a, b) => b.rating - a.rating);
    let hoursNote = false;
    if (rp.length >= 2 && rp[0].rating >= 40 && rp[rp.length - 1].rating <= -40) {
      const best = rp[0], worst = rp[rp.length - 1];
      hoursNote = true;
      note('tip', Math.min(12, (best.rating - worst.rating) / 25), 'Your rating is made in the ' + best.label.toLowerCase(),
        best.label + ' games (' + best.hint + ') gained you ' + signed(best.rating) + ' rating over ' + best.games + ' games; ' +
        worst.label.toLowerCase() + ' games (' + worst.hint + ') cost you ' + Math.abs(worst.rating) + ' over ' + worst.games + '. If you can choose, play rated games in your good hours and keep the others for unrated or puzzles.',
        { value: signed(worst.rating), label: worst.label.toLowerCase() + ' rating' });
    }
    const parts = R.dayParts.filter(p => p.games >= 40).sort((a, b) => b.winRate - a.winRate);
    if (!hoursNote && parts.length >= 2) {
      const best = parts[0], worst = parts[parts.length - 1];
      if (real(best, worst, 40, 0.06)) {
        note('tip', pts(best.winRate - worst.winRate), 'Pick your hours',
          'You win ' + pct(best.winRate) + ' in the ' + best.label.toLowerCase() + ' (' + best.hint + ') but ' + pct(worst.winRate) +
          ' in the ' + worst.label.toLowerCase() + ' (' + worst.hint + '). Rated games belong in your best hours.',
          { value: pct(best.winRate), label: best.label.toLowerCase() + ' win rate' });
      }
    }

    // Colour
    if (real(R.color.white, R.color.black, 40, 0.06)) {
      const weak = R.color.white.winRate < R.color.black.winRate ? 'white' : 'black', strong = weak === 'white' ? 'black' : 'white';
      note('tip', pts(R.color.white.winRate - R.color.black.winRate), 'Your ' + weak + ' games lag',
        'You win ' + pct(R.color[strong].winRate) + ' as ' + strong + ' and ' + pct(R.color[weak].winRate) + ' as ' + weak + '. Your ' + weak + ' repertoire is where study time pays most.');
    }

    // Openings
    const overall = t.winRate;
    const lineText = o => (o.line && o.line.length >= 2 ? ' (usually ' + moveText(o.line) + ')' : '');
    const boardOf = (o, c) => (o.line && o.line.length >= 2 ? { moves: o.line, flip: c === 'black' } : null);
    ['white', 'black'].forEach(c => {
      const list = (R.openings[c] || []).filter(o => o.games >= 15);
      const bad = list.filter(o => o.winRate <= overall - 0.08 || (o.rating <= -100 && o.winRate < overall)).sort((a, b) => (a.rating || 0) - (b.rating || 0) || a.winRate - b.winRate)[0];
      const good = list.filter(o => o.winRate >= overall + 0.08).sort((a, b) => b.games * b.winRate - a.games * a.winRate)[0];
      // Opening names depend on both players' moves, so talk about positions reached, not choices.
      if (bad) note('leak', pts(overall - bad.winRate) + Math.max(0, -bad.rating) / 50, 'The ' + bad.name + ' is a weak spot as ' + c,
        'When your ' + c + ' games reach it' + lineText(bad) + ' you win ' + pct(bad.winRate) + ' over ' + bad.games + ' games, against ' + pct(overall) + ' overall' +
        (bad.rating < 0 ? ', and those games cost you ' + Math.abs(bad.rating) + ' rating points' : '') + '. Learn its main ideas, or steer away from it if it is your choice.',
        { value: pct(bad.winRate), label: 'win rate in the ' + bad.name }, boardOf(bad, c));
      if (good) note('strength', pts(good.winRate - overall), 'The ' + good.name + ' suits you',
        'When your ' + c + ' games reach it' + lineText(good) + ' you win ' + pct(good.winRate) + ' over ' + good.games + ' games, against ' + pct(overall) + ' overall' +
        (good.rating > 0 ? ' (' + signed(good.rating) + ' rating)' : '') + '.', null, boardOf(good, c));
    });

    // Queens on or off
    const q = R.queens;
    if (q && real(q.traded, q.kept, 40, 0.06)) {
      const off = q.traded.winRate > q.kept.winRate;
      note('tip', pts(q.traded.winRate - q.kept.winRate), off ? 'You play better with the queens off' : 'Keep the queens on',
        'When the queens come off early (by move 25) you win ' + pct(q.traded.winRate) + ' over ' + q.traded.games + ' games; with the queens on, ' + pct(q.kept.winRate) + ' over ' + q.kept.games + '. ' +
        (off ? 'Offer the queen trade when you can: simpler positions suit you.' : 'Your attacking chances need the queen. Think twice before trading her.'));
    }

    // Two losses in a row
    const two = s.afterTwoLosses;
    if (two && two.games >= 40 && two.rating <= -60 && two.vsExpected != null && two.vsExpected <= -0.04) {
      note('leak', Math.abs(two.rating) / 40, 'Two losses is your stop sign',
        'Games you started right after two losses in a row cost you ' + Math.abs(two.rating) + ' rating over ' + two.games + ' games, and you scored ' + pts(two.vsExpected) + ' points below what the ratings predicted. After two losses, stop for the day or switch to puzzles.',
        { value: signed(two.rating), label: 'rating after two losses in a row' });
    }

    // King safety
    const cw = R.fun.castledWdl, nw = R.fun.notCastledWdl;
    if (real(cw, nw, 30, 0.08) && cw.winRate > nw.winRate) {
      note('tip', pts(cw.winRate - nw.winRate), 'Castle',
        'When you castle you win ' + pct(cw.winRate) + '. In the ' + nw.games + ' games (10+ moves) where you did not, you win ' + pct(nw.winRate) + '.');
    }

    // Comebacks as a strength
    if (R.material.comebacks >= 8 && t.w && R.material.comebacks / t.w >= 0.05) {
      note('strength', 2, 'You never resign too early',
        R.material.comebacks + ' of your wins came after being down a rook or more. Keep making them play it out.');
    }

    const order = { leak: 0, tip: 1, strength: 2 };
    return out.sort((a, b) => order[a.kind] - order[b.kind] || b.weight - a.weight);
  };

  function signed(n) { return (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(Math.round(n)).toLocaleString(); }
  function moveText(moves) { return moves.map((m, i) => (i % 2 === 0 ? (i / 2 + 1) + '.' + m : m)).join(' '); }
  function mergeWdl(list) {
    return list.reduce((o, b) => ({ games: o.games + b.games, w: o.w + b.w, d: o.d + b.d, l: o.l + b.l }), { games: 0, w: 0, d: 0, l: 0 });
  }
})(typeof window !== 'undefined' ? window : globalThis);
