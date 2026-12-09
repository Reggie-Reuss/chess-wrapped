// Runs the analysis on a snapshot and writes the report as JSON (handy for
// checking numbers, or writing your own notes). Uses this machine's time zone
// unless TZ is set, e.g.  TZ=Europe/Berlin node tools/report.mjs ...
//
//   node tools/report.mjs snapshots/<user>-<year>.data.js [out.json]
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
['replay', 'sources', 'analyze', 'insights'].forEach(f => require(path.join(root, 'js', f + '.js')));
const CW = globalThis.CW;

const [dataFile, outFile] = process.argv.slice(2);
if (!dataFile) { console.error('usage: node tools/report.mjs <snapshot .data.js> [out.json]'); process.exit(2); }
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(dataFile, 'utf8'), sandbox);
const snap = sandbox.window.CW_SNAPSHOT;
const t0 = Date.now();
const report = await CW.analyze(snap.fetched, snap.year);
const json = JSON.stringify(report, null, 2);
if (outFile) fs.writeFileSync(outFile, json); else console.log(json);
console.error(`analysed ${report.totals.games} games in ${Date.now() - t0} ms (tz ${report.tz})`);
