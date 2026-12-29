#!/usr/bin/env node
// Builds clueward/data/counts/, how many times each clue in clueward/data/past/
// has run, from a checkout of doshea/nyt_crosswords (so run build-clueward.js
// first):
//   node scripts/build-clueward-counts.js path/to/nyt_crosswords
// The files are sharded like the past clues. Each answer's counts are in the
// order of its clues, which is most common first, so the ones at the end that
// have run once are left off, and so are answers with nothing else.

const fs = require('node:fs');
const path = require('node:path');
const { STAR, readArchive } = require('./clueward-bank');

const DATA = path.resolve(__dirname, '..', 'clueward', 'data');
const [src] = process.argv.slice(2);
if (!src) {
  console.error('usage: build-clueward-counts.js <nyt_crosswords dir>');
  process.exit(1);
}

const { bank } = readArchive(src);
const out = path.join(DATA, 'counts');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
let clues = 0;
let bytes = 0;
for (const f of fs.readdirSync(path.join(DATA, 'past'))) {
  const counts = {};
  for (const [ans, past] of Object.entries(
    JSON.parse(fs.readFileSync(path.join(DATA, 'past', f), 'utf8'))
  )) {
    const ns = past.map((clue) => {
      // left out of the bank, but among the past clues of ASTERISKS
      if (clue === STAR) return 1;
      const e = bank.get(ans)?.get(clue.toLowerCase());
      if (!e) throw new Error(`${ans}: "${clue}" isn't in the archive`);
      return e.n;
    });
    if (ns.some((n, i) => n > ns[i - 1])) throw new Error(`${ans}: clues out of order`);
    clues += ns.length;
    const many = ns.filter((n) => n > 1);
    if (many.length) counts[ans] = many;
  }
  const json = JSON.stringify(counts);
  bytes += json.length;
  fs.writeFileSync(path.join(out, f), json);
}
console.log(`counted ${clues} clues (${(bytes / 1e6).toFixed(1)} MB)`);
