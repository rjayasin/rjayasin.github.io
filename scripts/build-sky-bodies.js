#!/usr/bin/env node
// Builds sky/bodies.json, the asteroids and comets for /sky/, from JPL's
// Small-Body Database (public domain):
//   node scripts/build-sky-bodies.js
// JPL's API sends no CORS headers, so the page can't ask it directly; rerun
// this every few months to pick up newly bright comets and fresher elements.
//
// Keeps asteroids big and close enough to reach about magnitude 11 at their
// brightest, and comets passing perihelion within ~18 months of the build
// inside 3 au that could reach magnitude 15. A comet's SBDB orbit can be
// years old, and planets pull comets around a lot, so each comet's elements
// are then replaced by Horizons' osculating elements on the build date. Writes compact rows the page propagates with sky/kepler.js:
//   asteroids: [name, q, e, i, Ω, ω, tp, H, G]
//   comets:    [name, q, e, i, Ω, ω, tp, M1, K1]
// (au, degrees, perihelion time as a Julian date.)

const fs = require('node:fs');
const path = require('node:path');

const API = 'https://ssd-api.jpl.nasa.gov/sbdb_query.api';
const HORIZONS = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const OUT = path.resolve(__dirname, '..', 'sky', 'bodies.json');
const K = 0.01720209895;

async function query(kind, fields, cdata) {
  const url = new URL(API);
  url.searchParams.set('fields', fields.join(','));
  url.searchParams.set('sb-kind', kind);
  url.searchParams.set('sb-cdata', JSON.stringify(cdata));
  url.searchParams.set('full-prec', 'true');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${kind}: HTTP ${res.status}`);
  const d = await res.json();
  return d.data.map((row) => Object.fromEntries(d.fields.map((f, i) => [f, row[i]])));
}

const num = (s) => (s === null || s === '' ? null : Number(s));
const round = (x, n) => Math.round(x * 10 ** n) / 10 ** n;
// "     1 Ceres (A801 AA)" -> "Ceres"; "   24P/Schaumasse" -> "24P/Schaumasse".
function name(full) {
  const s = full.trim();
  const m = /^\d+\s+([^(]+?)\s*(\(|$)/.exec(s);
  if (m) return m[1];
  return s.replace(/\s*\([^)]*\)\s*$/, '') || s;
}

// Heliocentric ecliptic J2000 elements on `date` (YYYY-MM-DD) from Horizons.
async function osculating(pdes, date) {
  const url = new URL(HORIZONS);
  const frag = /-[A-Z]+$/.test(pdes) ? '' : ';NOFRAG';
  Object.entries({
    format: 'json',
    COMMAND: `'DES=${pdes};CAP${frag}'`,
    EPHEM_TYPE: 'ELEMENTS',
    CENTER: "'500@10'",
    START_TIME: `'${date}'`,
    STOP_TIME: `'${date} 00:01'`,
    STEP_SIZE: "'1d'",
    REF_PLANE: 'ECLIPTIC',
    REF_SYSTEM: 'J2000',
    OUT_UNITS: 'AU-D',
    TP_TYPE: 'ABSOLUTE',
    CSV_FORMAT: 'YES',
    OBJ_DATA: 'NO',
  }).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = (await res.json()).result || '';
  const m = /\$\$SOE\s*\n([^\n]+)/.exec(text);
  if (!m) throw new Error(text.split('\n').find((l) => l.trim()) || 'no elements');
  // JDTDB, date, EC, QR, IN, OM, W, Tp, ...
  const f = m[1].split(',').map((x) => x.trim());
  const [e, q, i, om, w, tp] = f.slice(2, 8).map(Number);
  return { e, q, i, om, w, tp };
}

async function main() {
  const now = Date.now() / 864e5 + 2440587.5;

  const asteroids = await query(
    'a',
    ['full_name', 'epoch', 'e', 'q', 'i', 'om', 'w', 'ma', 'H', 'G'],
    { AND: ['H|LT|8', 'a|LT|4.5'] }
  );
  const aRows = [];
  for (const o of asteroids) {
    const [e, q, H] = [num(o.e), num(o.q), num(o.H)];
    // Brightest possible: at perihelion, opposite the Sun.
    if (H + 5 * Math.log10(q * Math.max(0.05, q - 1)) > 11) continue;
    // Perihelion time from the mean anomaly at the elements' epoch, using the
    // same semi-major axis the page derives (q / (1 − e)), moved by whole
    // orbits to the perihelion nearest the build so timing errors stay small.
    const ap = q / (1 - e);
    const n = K / Math.sqrt(ap ** 3);
    const period = (2 * Math.PI) / n;
    let tp = num(o.epoch) - (num(o.ma) * Math.PI) / 180 / n;
    tp += Math.round((now - tp) / period) * period;
    const G = num(o.G) ?? 0.15;
    const el = [q, e, num(o.i), num(o.om), num(o.w)].map((x) => round(x, 7));
    aRows.push([name(o.full_name), ...el, round(tp, 5), H, G]);
  }
  aRows.sort((x, y) => x[7] - y[7]);

  const built = new Date().toISOString().slice(0, 10);
  const comets = await query(
    'c',
    ['full_name', 'pdes', 'e', 'q', 'i', 'om', 'w', 'tp', 'M1', 'K1'],
    { AND: ['q|LT|3', `tp|RG|${Math.round(now - 550)}|${Math.round(now + 550)}`, 'M1|LT|17'] }
  );
  const cRows = [];
  for (const o of comets) {
    const [q, M1, K1] = [num(o.q), num(o.M1), num(o.K1)];
    if (K1 === null) continue;
    // Brightest possible: at perihelion, as close to Earth as that allows.
    if (M1 + 5 * Math.log10(Math.max(0.1, Math.abs(q - 1))) + K1 * Math.log10(q) > 15) continue;
    let el = { e: num(o.e), q, i: num(o.i), om: num(o.om), w: num(o.w), tp: num(o.tp) };
    try {
      el = await osculating(o.pdes, built);
    } catch (err) {
      console.warn(`${o.pdes}: keeping SBDB elements (${err.message})`);
    }
    cRows.push([
      o.full_name.trim(),
      ...[el.q, el.e, el.i, el.om, el.w].map((x) => round(x, 7)),
      round(el.tp, 5),
      M1,
      K1,
    ]);
  }

  fs.writeFileSync(OUT, JSON.stringify({ built, asteroids: aRows, comets: cRows }) + '\n');
  const kb = Math.round(fs.statSync(OUT).size / 1024);
  console.log(
    `wrote ${path.relative(process.cwd(), OUT)}: ${aRows.length} asteroids, ${cRows.length} comets, ${kb} KB`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
