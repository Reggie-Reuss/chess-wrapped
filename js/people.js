/*
 * Chess Wrapped - profile pictures, titles and countries for the people in a report.
 *
 * Chess.com: one public profile request per player (avatar, title, country). Requests
 * go strictly one at a time with a pause between them, because Chess.com asks API users
 * to send requests in series; a "too many requests" answer pauses the queue and slows it
 * down, and five failed requests in a row (a bot check, a firewall, the site down) stop that
 * site's lookups for the rest of the visit. Lichess has no profile pictures; one bulk request per 300 players gives each
 * player's title, flag and chosen "flair" icon, again one request at a time.
 *
 * Results are kept in this browser for 30 days (localStorage), so opening the same
 * year again asks the sites only for people not seen before.
 *
 * Everything here is optional decoration: anyone who cannot be looked up in time gets
 * an initials badge, and the story never waits more than `budgetMs` for faces.
 */
(function (root) {
  'use strict';
  const CW = root.CW = root.CW || {};

  const FLAIR = 'https://lichess1.org/assets/flair/img/';
  const CACHE_KEY = 'cw-people-1', TTL = 30 * 864e5, CACHE_MAX = 6000;
  const sleep = ms => new Promise(res => setTimeout(res, ms));

  /* ---- the browser cache ---- */
  let cache = null, saveT = null;
  function cacheFor(site) {
    if (!cache) {
      try { cache = JSON.parse(root.localStorage.getItem(CACHE_KEY) || '{}'); } catch (e) { cache = {}; }
      const now = Date.now();
      Object.keys(cache).forEach(s => Object.keys(cache[s] || {}).forEach(k => { if (!(now - cache[s][k].at < TTL)) delete cache[s][k]; }));
    }
    return cache[site] || (cache[site] = {});
  }
  function remember(site, key, info) {
    cacheFor(site)[key] = Object.assign({ at: Date.now() }, info);
    if (saveT) return; // a save is already on its way (at most one write a second)
    saveT = setTimeout(() => {
      saveT = null;
      try {
        const all = cacheFor(site);
        const keys = Object.keys(all);
        if (keys.length > CACHE_MAX) keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - CACHE_MAX).forEach(k => delete all[k]);
        root.localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
      } catch (e) { /* storage full or blocked: just do not remember */ }
    }, 800);
  }

  /* ---- one request at a time, page-wide ---- */
  // Per site, for this visit: how much to slow down, failures in a row, and why lookups
  // stopped, if they did: 'busy' (the site kept saying "too many requests") or 'blocked'
  // (requests kept failing: a bot check, a firewall, a VPN, the site down). A site that
  // refuses us should hear from us a handful of times, not once per opponent.
  const MAX_FAILS = 5;
  let chain = Promise.resolve(), gen = 0, slow = {}, fails = {}, stopped = {};
  function serial(site, task) {
    const g = gen;
    const p = chain.then(() => (g === gen && !stopped[site] ? task() : null));
    chain = p.catch(() => {});
    return p;
  }
  // any answer from the site resets the count; MAX_FAILS failures in a row stop that site
  function outcome(site, answered) {
    if (stopped[site]) return;
    if (answered) { fails[site] = 0; return; }
    fails[site] = (fails[site] || 0) + 1;
    if (fails[site] >= MAX_FAILS) stopped[site] = 'blocked';
  }
  // the pause after a request: longer while requests are failing
  const pause = (site, gapMs) => (stopped[site] ? Promise.resolve() : sleep(gapMs * (slow[site] || 1) * (1 + (fails[site] || 0))));
  // a fetch that respects "too many requests": wait as told (or a minute), slow down, try once more
  async function politeFetch(site, url, init) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 8000);
      let res;
      try { res = await fetch(url, Object.assign({ signal: ctl.signal }, init || {})); } finally { clearTimeout(t); }
      if (res.status !== 429) return res;
      slow[site] = Math.min(8, (slow[site] || 1) * 2);
      const wait = Math.min(120, Number(res.headers.get('Retry-After')) || 60) * 1000;
      await sleep(wait);
    }
    stopped[site] = 'busy'; // still refused after waiting: stop asking this site for this visit
    return null;
  }

  function chesscomCountry(url) {
    const m = /\/country\/([A-Za-z]{2})$/.exec(url || '');
    return m ? m[1].toUpperCase() : null;
  }

  function chesscom(names, out, gapMs, onUpdate) {
    const cached = cacheFor('chesscom');
    return Promise.all(names.map(name => {
      const key = name.toLowerCase();
      if (cached[key]) { out[key] = cached[key]; return null; }
      return serial('chesscom', async () => {
        if (out[key]) return;
        let answered = false;
        try {
          const res = await politeFetch('chesscom', 'https://api.chess.com/pub/player/' + encodeURIComponent(key));
          if (res && res.ok) {
            const p = await res.json();
            out[key] = { avatar: p.avatar || null, title: p.title || null, country: chesscomCountry(p.country) };
          } else if (res && res.status === 404) out[key] = { avatar: null, title: null, country: null, gone: true };
          answered = !!out[key];
          if (out[key]) { remember('chesscom', key, out[key]); if (onUpdate) onUpdate(key); }
        } catch (e) { /* refused, blocked or timed out: no picture for this one */ }
        outcome('chesscom', answered);
        await pause('chesscom', gapMs);
      });
    })).then(() => out);
  }

  function lichess(names, out, gapMs, onUpdate) {
    const cached = cacheFor('lichess');
    const todo = names.filter(n => { const k = n.toLowerCase(); if (cached[k]) { out[k] = cached[k]; return false; } return true; });
    const jobs = [];
    for (let i = 0; i < todo.length; i += 300) {
      const batch = todo.slice(i, i + 300);
      jobs.push(serial('lichess', async () => {
        let answered = false;
        try {
          const res = await politeFetch('lichess', 'https://lichess.org/api/users', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: batch.join(',') });
          if (res && res.ok) {
            answered = true;
            (await res.json()).forEach(u => {
              const key = String(u.id || u.username).toLowerCase();
              const flag = u.profile && (u.profile.flag || u.profile.country);
              out[key] = { avatar: null, title: u.title || null, flair: u.flair ? FLAIR + u.flair + '.webp' : null, country: flag || null };
              remember('lichess', key, out[key]);
            });
            // anyone the site did not return is closed or gone: remember that too
            batch.forEach(n => { const k = n.toLowerCase(); if (!out[k]) { out[k] = { avatar: null, title: null, country: null, gone: true }; remember('lichess', k, out[k]); } });
            if (onUpdate) onUpdate(null);
          }
        } catch (e) { /* titles are optional */ }
        outcome('lichess', answered);
        await pause('lichess', Math.max(gapMs, 1000));
      }));
    }
    return Promise.all(jobs).then(() => out);
  }

  // names: usernames as they appear in games, most important first.
  // opts: { into, budgetMs, gapMs, onUpdate(key), onDone() }
  // Resolves with the shared { lowercased name: info } object once every lookup is done
  // or the budget runs out; lookups still queued keep filling the same object afterwards.
  function lookup(site, names, opts) {
    opts = opts || {};
    const out = opts.into || {};
    const uniq = [];
    const seen = new Set(Object.keys(out).filter(k => out[k] && 'country' in out[k]));
    names.forEach(n => { const k = n && String(n).toLowerCase(); if (k && !seen.has(k) && /^[a-z0-9_-]{2,40}$/.test(k)) { seen.add(k); uniq.push(n); } });
    if (!uniq.length) { if (opts.onDone) opts.onDone(); return Promise.resolve(out); }
    const gap = opts.gapMs == null ? 150 : opts.gapMs;
    const work = (site === 'lichess' ? lichess(uniq, out, gap, opts.onUpdate) : chesscom(uniq, out, gap, opts.onUpdate))
      .then(r => { if (opts.onDone) opts.onDone(); return r; });
    return opts.budgetMs ? Promise.race([work, sleep(opts.budgetMs)]).then(() => out) : work;
  }

  // forget the queue (a new player was loaded)
  function cancel() { gen++; stopped = {}; slow = {}; fails = {}; }
  // why lookups on a site stopped early this visit ('busy' or 'blocked'), or null
  const status = site => stopped[site] || null;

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
  // everyone else, for the country leaderboard: most games first, then most recent, at most
  // `cap` (ordered by games rather than by wins, so a capped sample does not favour people you beat)
  function everyone(R, cap) {
    return (R.oppAll || []).slice().sort((a, b) => b.games - a.games || (b.last || 0) - (a.last || 0)).slice(0, cap || 600).map(o => o.name);
  }

  CW.people = { lookup: lookup, wanted: wanted, everyone: everyone, cancel: cancel, status: status, MAX_FAILS: MAX_FAILS };
})(typeof window !== 'undefined' ? window : globalThis);
