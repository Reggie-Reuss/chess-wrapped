// Freezes one player's year into a page that opens offline (no API calls).
//
//   node tools/snapshot.mjs --site chesscom --user <name> --year 2026 [--out snapshots] [--notes path/to/notes.js] [--reuse]
//
// --reuse keeps an existing <user>-<year>.data.js and only rebuilds the page
// (handy after changing the site's code, or to keep hand-written notes in step).
// Writes <out>/<user>-<year>.data.js (the games) and <out>/<user>-<year>.html
// (index.html wired to that data). A notes file, if given, adds your own slides:
// see README "Personal notes". The folders personal/ and snapshots/ are gitignored.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
['replay', 'sources'].forEach(f => require(path.join(root, 'js', f + '.js')));
const CW = globalThis.CW;

const args = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith('--')) continue;
  const next = argv[i + 1];
  args[argv[i].slice(2)] = next && !next.startsWith('--') ? (i++, next) : true;
}
const site = args.site || 'chesscom';
const user = args.user;
const year = +(args.year || new Date().getFullYear());
const outDir = path.resolve(args.out || path.join(root, 'snapshots'));
if (!user || !CW.sources[site]) {
  console.error('usage: node tools/snapshot.mjs --site chesscom|lichess --user <name> [--year 2026] [--out dir] [--notes file.js]');
  process.exit(2);
}

fs.mkdirSync(outDir, { recursive: true });
let base = `${user.toLowerCase()}-${year}`;
let dataFile = path.join(outDir, base + '.data.js');
let count = null;
if (args.reuse && fs.existsSync(dataFile)) {
  console.log('reusing ' + path.relative(process.cwd(), dataFile));
} else {
  const fetched = await CW.sources[site].fetchYear(user, year, {
    headers: { 'User-Agent': 'chess-wrapped snapshot (open-source year-in-review)' },
    onProgress: p => process.stdout.write('\r' + (p.text || '').padEnd(70).slice(0, 70))
  });
  process.stdout.write('\n');
  base = `${fetched.user.toLowerCase()}-${year}`;
  dataFile = path.join(outDir, base + '.data.js');
  count = fetched.games.length;
  fs.writeFileSync(dataFile, '// Chess Wrapped snapshot, taken ' + new Date().toISOString() + '\nwindow.CW_SNAPSHOT = ' +
    JSON.stringify({ year, taken: Date.now(), fetched }) + ';\n');
}

let rel = path.relative(outDir, root).split(path.sep).join('/');
rel = rel ? rel + '/' : '';
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
  .replace(/(href|src)="(css|js)\//g, `$1="${rel}$2/`);
let extra = `<script src="${base}.data.js"></script>\n`;
if (args.notes) {
  const notesPath = path.resolve(args.notes);
  extra += `<script src="${path.relative(outDir, notesPath).split(path.sep).join('/')}"></script>\n`;
}
html = html.replace(/(<script src="[^"]*js\/app\.js"><\/script>)/, extra + '$1');
const htmlFile = path.join(outDir, base + '.html');
fs.writeFileSync(htmlFile, html);
console.log(`${count != null ? count + ' games' : 'page'} -> ${path.relative(process.cwd(), htmlFile)}`);
