// Reads the clue bank out of a checkout of doshea/nyt_crosswords, for
// build-clueward.js and build-clueward-counts.js.

const fs = require('node:fs');
const path = require('node:path');

const SELF_REF =
  /\d+\s*-?\s*(across|down)\b|^see\b|this puzzle|puzzle's|\btheme|starred|circled|shaded|(italicized|preceding|following|previous|other|four|three|five) (clue|answer|entr)/i;

// A few puzzles clue an entry with nothing but an asterisk (STAR as "*"), so
// that's kept when stripping the ones that mark theme clues leaves nothing.
const STAR = '*';

function clean(s) {
  const text = s
    .replace(/^\d+\.\s*/, '')
    .replace(/^\*+\s*|\s*\*+$/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text || (s.includes(STAR) ? STAR : '');
}

// Every puzzle in the archive, and a bank of every clue each answer has had:
// answer -> lowercased clue -> { clue, n }, n being the times it has run.
function readArchive(src) {
  const files = [];
  (function walk(dir) {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (f.endsWith('.json')) files.push(p);
    }
  })(src);
  const bank = new Map();
  const puzzles = [];
  for (const f of files) {
    let p;
    try {
      p = JSON.parse(fs.readFileSync(f, 'utf8'));
    } catch {
      continue;
    }
    if (!p.clues || !p.answers || !p.grid) continue;
    for (const dir of ['across', 'down']) {
      p.clues[dir].forEach((raw, i) => {
        const ans = p.answers[dir][i];
        const clue = clean(raw);
        if (!ans || !clue || clue === STAR || SELF_REF.test(clue)) return;
        if (!bank.has(ans)) bank.set(ans, new Map());
        const forms = bank.get(ans);
        const key = clue.toLowerCase();
        const e = forms.get(key) || { clue, n: 0 };
        e.n++;
        forms.set(key, e);
      });
    }
    puzzles.push(p);
  }
  return { bank, puzzles };
}

// An answer's clues, most common (then shortest) first.
const ranked = (bank, ans) =>
  [...(bank.get(ans)?.values() || [])].sort((a, b) => b.n - a.n || a.clue.length - b.clue.length);

module.exports = { SELF_REF, STAR, clean, ranked, readArchive };
