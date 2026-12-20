#!/usr/bin/env node
// Builds sky/stars.json, the star catalogue for /sky/, from d3-celestial's
// data files (stars to magnitude 6 from the HYG database, star names, and
// constellation stick figures and names):
//   node scripts/build-sky-stars.js
// Downloads the files from jsDelivr, keeps stars down to MAG_LIMIT, and
// writes compact arrays:
//   stars: [ra°, dec°, mag, b−v, label, hip] (J2000; label is the proper name,
//          else the Bayer or Flamsteed designation with its constellation)
//   lines: { abbr: [[ra°, dec°, ra°, dec°, …], …] } constellation stick figures
//   names: { abbr: [name, ra°, dec°] } with d3-celestial's label position
// d3-celestial: BSD-3-Clause, © Olaf Frohn. HYG database: CC BY-SA, David Nash.

const fs = require('node:fs');
const path = require('node:path');

const BASE = 'https://cdn.jsdelivr.net/gh/ofrohn/d3-celestial@master/data/';
const OUT = path.resolve(__dirname, '..', 'sky', 'stars.json');
const MAG_LIMIT = 5.5;

async function get(name) {
  const res = await fetch(BASE + name);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return res.json();
}

const round = (x, n) => Math.round(x * 10 ** n) / 10 ** n;
const ra360 = (ra) => round(ra < 0 ? ra + 360 : ra, 4);

async function main() {
  const [stars, names, lines, cons] = await Promise.all([
    get('stars.6.json'),
    get('starnames.json'),
    get('constellations.lines.json'),
    get('constellations.json'),
  ]);

  const out = { stars: [], lines: {}, names: {} };
  for (const f of stars.features) {
    const { mag, bv } = f.properties;
    if (mag > MAG_LIMIT) continue;
    const [ra, dec] = f.geometry.coordinates;
    const n = names[f.id] || {};
    const desig = n.bayer || n.flam || '';
    const label = n.name || (desig && n.c ? `${desig} ${n.c}` : '');
    out.stars.push([ra360(ra), round(dec, 4), mag, round(Number(bv) || 0, 2), label, f.id]);
  }
  out.stars.sort((a, b) => a[2] - b[2]);

  for (const f of lines.features) {
    out.lines[f.id] = f.geometry.coordinates.map((seg) =>
      seg.flatMap(([ra, dec]) => [ra360(ra), round(dec, 4)])
    );
  }
  for (const f of cons.features) {
    const [ra, dec] = f.geometry.coordinates;
    out.names[f.id] = [f.properties.name, ra360(ra), round(dec, 2)];
  }

  fs.writeFileSync(OUT, JSON.stringify(out) + '\n');
  const kb = Math.round(fs.statSync(OUT).size / 1024);
  console.log(`wrote ${path.relative(process.cwd(), OUT)}: ${out.stars.length} stars, ${kb} KB`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
