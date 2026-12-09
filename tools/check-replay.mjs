// Replays chess.com games with js/replay.js and compares the final board with the
// FEN chess.com recorded. Any mismatch is a replayer bug.
//
//   node tools/check-replay.mjs <folder of chess.com monthly archive .json files> <username>
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('../js/replay.js');
require('../js/sources.js');
const CW = globalThis.CW;

const [dir, user] = process.argv.slice(2);
if (!dir || !user) {
  console.error('usage: node tools/check-replay.mjs <archive folder> <username>');
  process.exit(2);
}
let n = 0, bad = 0, plies = 0, ep = 0, promos = 0, under = 0, longCastles = 0;
const t0 = Date.now();
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
  const data = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  for (const g of data.games || []) {
    const ng = CW.sources.chesscom.normalise(g, user.toLowerCase());
    if (ng.skip) continue;
    n++;
    const r = CW.replay(ng.moves);
    plies += r.plies;
    ep += r.enPassant.length;
    promos += r.promotions.length;
    under += r.promotions.filter(p => p.piece !== 'q').length;
    if (r.castle.white?.side === 'queen') longCastles++;
    if (r.castle.black?.side === 'queen') longCastles++;
    const want = (ng.finalFen || '').split(' ')[0];
    const got = r.ok ? CW.placement(r.board) : null;
    if (!r.ok || got !== want) {
      bad++;
      if (bad <= 10) console.log('MISMATCH', ng.url, r.error || '', '\n  got ', got, '\n  want', want);
    }
  }
}
console.log({ games: n, mismatches: bad, plies, enPassant: ep, promotions: promos, underpromotions: under, queensideCastles: longCastles, ms: Date.now() - t0 });
process.exit(bad ? 1 : 0);
