/*
 * Chess Wrapped - profile pictures and titles for the people in a report.
 *
 * Chess.com: one public profile request per player (avatar + title), three at a time.
 * Lichess has no profile pictures; one bulk request gives each player's title and the
 * "flair" icon they chose, which is shown on their initials badge.
 *
 * Everything here is optional decoration: any player who cannot be looked up in time
 * gets an initials badge instead, and the story never waits more than `budgetMs`.
 */
(function (root) {
  'use strict';
  const CW = root.CW = root.CW || {};

  const FLAIR = 'https://lichess1.org/assets/flair/img/';

  function timeout(ms) { return new Promise(res => setTimeout(res, ms)); }

  async function chesscom(names, out) {
    const queue = names.slice();
    const one = async name => {
      try {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 6000);
        const res = await fetch('https://api.chess.com/pub/player/' + encodeURIComponent(name.toLowerCase()), { signal: ctl.signal });
        clearTimeout(t);
        if (!res.ok) return;
        const p = await res.json();
        out[name.toLowerCase()] = { avatar: p.avatar || null, title: p.title || null };
      } catch (e) { /* no picture for this one */ }
    };
    const worker = async () => { while (queue.length) await one(queue.shift()); };
    await Promise.all([worker(), worker(), worker(), worker()]);
    return out;
  }

  async function lichess(names, out) {
    for (let i = 0; i < names.length; i += 300) {
      try {
        const res = await fetch('https://lichess.org/api/users', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: names.slice(i, i + 300).join(',') });
        if (!res.ok) continue;
        (await res.json()).forEach(u => {
          out[String(u.id || u.username).toLowerCase()] = { avatar: null, title: u.title || null, flair: u.flair ? FLAIR + u.flair + '.webp' : null };
        });
      } catch (e) { /* titles are optional */ }
    }
    return out;
  }

  // names: usernames as they appear in games, most important first. Resolves with a
  // { lowercased name: {avatar, title, flair} } object once every lookup is done or the
  // budget runs out; lookups still running keep filling the same object afterwards.
  async function lookup(site, names, opts) {
    opts = opts || {};
    const out = opts.into || {};
    const uniq = [];
    const seen = new Set(Object.keys(out));
    names.forEach(n => { const k = n && String(n).toLowerCase(); if (k && !seen.has(k) && /^[a-z0-9_-]{2,40}$/.test(k)) { seen.add(k); uniq.push(n); } });
    if (!uniq.length) return out;
    const work = site === 'lichess' ? lichess(uniq, out) : chesscom(uniq, out);
    return Promise.race([work, timeout(opts.budgetMs || 6000)]).then(() => out);
  }

  // the names worth a picture, in order: the player, their rivals, their regulars,
  // everyone in a featured game, the win streak, then the wall of faces
  function wanted(R) {
    const list = [R.user];
    if (R.nemesis) list.push(R.nemesis.name);
    if (R.victim) list.push(R.victim.name);
    (R.opponents || []).slice(0, 5).forEach(o => list.push(o.name));
    [R.biggestUpset, R.highestScalp, R.material && R.material.biggestComeback, R.mates && R.mates.showcase,
      R.fun && R.fun.fastestMate, R.accuracy && R.accuracy.bestWin, R.fun && R.fun.longestGame, R.fun && R.fun.farthestKing,
      R.material && R.material.worstBlown].forEach(g => { if (g && g.opp) list.push(g.opp); });
    if (R.streaks && R.streaks.win && R.streaks.win.opps) R.streaks.win.opps.slice(0, 12).forEach(n => list.push(n));
    (R.faces || []).forEach(o => list.push(o.name));
    return list;
  }

  CW.people = { lookup: lookup, wanted: wanted };
})(typeof window !== 'undefined' ? window : globalThis);
