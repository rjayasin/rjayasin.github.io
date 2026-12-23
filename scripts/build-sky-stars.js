#!/usr/bin/env node
// Builds sky/stars.json, the star catalogue for /sky/, from d3-celestial's
// data files (stars to magnitude 6 from the HYG database, star names, and
// constellation stick figures and names) Hipparcos parallaxes, and
// Wikipedia article titles:
//   node scripts/build-sky-stars.js
// Downloads the files from jsDelivr the parallaxes from ESA's archive
// and the titles from Wikidata, keeps stars down to MAG_LIMIT, and writes compact arrays:
//   stars: [ra°, dec°, mag, b−v, label, hip, ly, rough, wiki] (J2000; label is
//          the proper name, else the Bayer or Flamsteed designation with its
//          constellation; ly is the distance in light-years, 0 when it's
//          uncertain by 30% or more; rough is 1 when it's uncertain by 10% or
//          more; wiki is the English Wikipedia article's title, or '')
//   lines: { abbr: [[ra°, dec°, ra°, dec°, …], …] } constellation stick figures
//   names: { abbr: [name, ra°, dec°] } with d3-celestial's label position
// d3-celestial: BSD-3-Clause, © Olaf Frohn. HYG database: CC BY-SA, David Nash.
// Parallaxes: Hipparcos, the new reduction (van Leeuwen 2007), ESA.
// Wikidata: CC0.

const fs = require('node:fs');
const path = require('node:path');

const BASE = 'https://cdn.jsdelivr.net/gh/ofrohn/d3-celestial@master/data/';
const OUT = path.resolve(__dirname, '..', 'sky', 'stars.json');
const MAG_LIMIT = 5.5;
const ESA_TAP = 'https://gea.esac.esa.int/tap-server/tap/sync';
const WIKIDATA = 'https://query.wikidata.org/sparql';
// Stars Wikidata doesn't tie to their article.
const WIKI_TITLES = { 60718: 'Acrux' };
const LY_PER_PARSEC = 3.261564;

async function get(name) {
  const res = await fetch(BASE + name);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return res.json();
}

// Hipparcos number to [parallax, its error] in milliarcseconds.
async function getParallaxes(hips) {
  const out = new Map();
  for (let i = 0; i < hips.length; i += 1000) {
    const ids = hips.slice(i, i + 1000).join(',');
    const res = await fetch(ESA_TAP, {
      method: 'POST',
      body: new URLSearchParams({
        REQUEST: 'doQuery',
        LANG: 'ADQL',
        FORMAT: 'csv',
        QUERY: `SELECT hip, plx, e_plx FROM public.hipparcos_newreduction WHERE hip IN (${ids})`,
      }),
    });
    if (!res.ok) throw new Error(`parallaxes: HTTP ${res.status}`);
    for (const line of (await res.text()).trim().split('\n').slice(1)) {
      const [hip, plx, err] = line.split(',').map(Number);
      out.set(hip, [plx, err]);
    }
  }
  return out;
}

async function sparql(query) {
  const res = await fetch(WIKIDATA, {
    method: 'POST',
    headers: {
      accept: 'application/sparql-results+json',
      'user-agent': 'build-sky-stars/1.0',
    },
    body: new URLSearchParams({ query }),
  });
  if (!res.ok) throw new Error(`Wikidata: HTTP ${res.status}`);
  return (await res.json()).results.bindings.map((b) => ({
    hip: Number(b.hip.value.match(/^HIP (\d+)/)?.[1]),
    title: b.title.value,
  }));
}

// Hipparcos number to English Wikipedia title: from the star's own article, one
// that goes by its HIP number, or that of the double or multiple star it's in.
async function getWikiTitles(hips) {
  const article =
    '?a schema:about ?w ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title .';
  const out = new Map(Object.entries(WIKI_TITLES).map(([hip, t]) => [Number(hip), t]));
  const add = (rows) => rows.forEach((r) => out.has(r.hip) || out.set(r.hip, r.title));
  add(
    await sparql(`SELECT ?hip ?title WHERE {
      ?w p:P528 ?st . ?st ps:P528 ?hip ; pq:P972 wd:Q537199 . ${article} } ORDER BY ?hip ?title`)
  );
  const missing = () => hips.filter((h) => !out.has(h)).map((h) => `"HIP ${h}"`);
  add(
    await sparql(`SELECT ?hip ?title WHERE {
      VALUES ?hip { ${missing()
        .map((h) => `${h}@en`)
        .join(' ')} }
      ?w rdfs:label|skos:altLabel ?hip . ${article} } ORDER BY ?hip ?title`)
  );
  // Stars are also "part of" clusters and constellations: keep to star systems.
  add(
    await sparql(`SELECT DISTINCT ?hip ?title WHERE {
      VALUES ?hip { ${missing().join(' ')} }
      ?s p:P528/ps:P528 ?hip . ?s wdt:P361|^wdt:P527|wdt:P397 ?w . ${article}
      ?w wdt:P31/rdfs:label ?type .
      FILTER(LANG(?type) = "en" && REGEX(?type, "(star|star system|pair of stars|binary)$"))
      } ORDER BY ?hip ?title`)
  );
  return out;
}

// [ly, rough], to as many figures as the parallax is good for.
function distance([plx, err] = [0, 0]) {
  const rel = plx > 0 ? err / plx : Infinity;
  if (rel >= 0.3) return [0, 0];
  const ly = Number(((1000 / plx) * LY_PER_PARSEC).toPrecision(rel < 0.02 ? 3 : 2));
  return [ly, rel < 0.1 ? 0 : 1];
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
  const hips = out.stars.map((s) => s[5]);
  const [parallaxes, titles] = await Promise.all([getParallaxes(hips), getWikiTitles(hips)]);
  for (const s of out.stars) s.push(...distance(parallaxes.get(s[5])), titles.get(s[5]) || '');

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
