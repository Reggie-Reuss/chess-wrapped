// Runs the profile lookup queue (js/people.js) against a fake network and checks its
// manners: five failed requests in a row stop a site's lookups for the visit, any answer
// (even "no such player") resets the count, one site's trouble never stops the other,
// and "too many requests" twice stops it as busy.
//
//   node tools/check-people.mjs
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('../js/people.js');
const P = globalThis.CW.people;
let calls = [], handler = null;
globalThis.fetch = async (url, init) => { calls.push(url); return handler(url, init, calls.length); };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
let n = 0;
const names = k => Array.from({ length: k }, () => 'p' + (n++));
let failed = 0;
function check(label, cond, detail) { console.log((cond ? 'ok   ' : 'FAIL ') + label + (detail ? '  (' + detail + ')' : '')); if (!cond) failed++; }
async function run(site, list, opts = {}) {
  calls = [];
  let done = false;
  const out = await P.lookup(site, list, Object.assign({ gapMs: 1, onDone: () => { done = true; } }, opts));
  return { out, done, calls: calls.length };
}
const cc = u => u.startsWith('https://api.chess.com/');

// 1. every request refused the way a Cloudflare bot check looks to a page (a network error)
P.cancel();
handler = () => { throw new TypeError('Failed to fetch'); };
let r = await run('chesscom', names(50));
check('blocked from the start: stops after ' + P.MAX_FAILS + ' requests', r.calls === P.MAX_FAILS, r.calls + ' requests');
check('blocked: status says blocked', P.status('chesscom') === 'blocked');
check('blocked: onDone still fires', r.done);

// 2. Chess.com blocked does not stop Lichess
handler = (u, init) => { if (cc(u)) throw new TypeError('x'); return json(String(init.body).split(',').map(id => ({ id, title: null, profile: { flag: 'FR' } }))); };
r = await run('lichess', names(10));
check('lichess still looked up while chess.com is blocked', P.status('lichess') === null && Object.keys(r.out).length === 10, Object.keys(r.out).length + ' found');
check('chess.com still blocked', P.status('chesscom') === 'blocked');

// 3. a new player starts with a clean slate
P.cancel();
check('cancel() clears the stop', P.status('chesscom') === null);

// 4. every third request fails: never five in a row, so it carries on to the end
handler = (u, init, i) => { if (i % 3 === 0) throw new TypeError('flaky'); return json({ avatar: null, country: 'https://api.chess.com/pub/country/US' }); };
r = await run('chesscom', names(30));
check('flaky network: all 30 asked, never stopped', r.calls === 30 && P.status('chesscom') === null, r.calls + ' requests, ' + Object.keys(r.out).length + ' answered');

// 5. "no such player" is an answer, not a failure
P.cancel();
handler = () => json({ code: 0, message: 'not found' }, 404);
r = await run('chesscom', names(12));
check('404s do not trip the stop', r.calls === 12 && P.status('chesscom') === null && Object.values(r.out).every(x => x.gone));

// 6. a 403 with a readable answer, and server errors, count as failures
P.cancel();
handler = () => json({}, 403);
r = await run('chesscom', names(40));
check('403 answers stop after ' + P.MAX_FAILS, r.calls === P.MAX_FAILS && P.status('chesscom') === 'blocked', r.calls + ' requests');
P.cancel();
handler = () => json({}, 503);
r = await run('chesscom', names(40));
check('5xx answers stop after ' + P.MAX_FAILS, r.calls === P.MAX_FAILS && P.status('chesscom') === 'blocked', r.calls + ' requests');

// 7. four failures, one answer, four failures: the answer resets the count
P.cancel();
handler = (u, init, i) => { if (i === 5) return json({ avatar: null }); throw new TypeError('x'); };
r = await run('chesscom', names(9));
check('an answer resets the count', r.calls === 9 && P.status('chesscom') === null, r.calls + ' requests');

// 8. "too many requests" twice: stop as busy after waiting (Retry-After: 1 s)
P.cancel();
handler = () => new Response('', { status: 429, headers: { 'Retry-After': '1' } });
const t0 = Date.now();
r = await run('chesscom', names(20));
check('429 twice: stops as busy after one retry', r.calls === 2 && P.status('chesscom') === 'busy', r.calls + ' requests, ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');

// 9. the pause grows while failing (gap x (1 + failures in a row))
P.cancel();
handler = () => { throw new TypeError('x'); };
const t1 = Date.now();
calls = [];
await P.lookup('chesscom', names(20), { gapMs: 100 });
const took = Date.now() - t1;
check('pauses lengthen while failing, then stop', took >= 1000 && took < 2500 && calls.length === P.MAX_FAILS, took + ' ms for ' + calls.length + ' requests');

console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(failed ? 1 : 0);
