// Satellite worker for /sky/: downloads CelesTrak's orbital elements, runs
// SGP4 for every object once a second, and posts back the ones above the
// observer's horizon as east/north/up directions at two instants a second
// apart, so the page can slide each dot smoothly between updates.
//
// Messages in:  { type: 'load', extras: bool }   (re)load the catalogue
//               { type: 'observer', lat, lon, hKm }
//               { type: 'run', on: bool }        pause while the page is hidden
//               { type: 'track', index }         always report this one (−1: none)
// Messages out: { type: 'status' | 'error', text }
//               { type: 'catalog', names, ids, cospar, kinds, fetchedAt }
//               { type: 'frame', t0, idx, dir, range, height, speed, lit }

// satellite.js's dist files are plain ES modules with relative imports, so
// the few this needs load straight from the CDN (its index also pulls in a
// WebAssembly runtime that isn't needed here).
import { json2satrec } from 'https://cdn.jsdelivr.net/npm/satellite.js@7.2.0/dist/io.js';
import { sgp4, gstime } from 'https://cdn.jsdelivr.net/npm/satellite.js@7.2.0/dist/propagation.js';
import { sunPos } from 'https://cdn.jsdelivr.net/npm/satellite.js@7.2.0/dist/sun.js';
import { shadowFraction } from 'https://cdn.jsdelivr.net/npm/satellite.js@7.2.0/dist/shadow.js';

const GP = 'https://celestrak.org/NORAD/elements/gp.php?FORMAT=csv&GROUP=';
// Every payload CelesTrak lists as active (Starlink and the stations among
// them), plus, when asked, the four big debris clouds it tracks as groups.
const MAIN_GROUPS = ['active'];
const EXTRA_GROUPS = [
  'cosmos-1408-debris',
  'fengyun-1c-debris',
  'iridium-33-debris',
  'cosmos-2251-debris',
];
// CelesTrak refreshes elements every couple of hours and asks clients not to
// fetch more often than that; a few hours old is plenty for pointing.
const FRESH_MS = 6 * 3600e3;
const CACHE = 'sky-gp-v1';

const KIND = { other: 0, starlink: 1, station: 2, debris: 3, rocket: 4 };

const STATION =
  /^(ISS \(ZARYA\)|ISS \(NAUKA\)|CSS \(TIANHE\)|CSS \(WENTIAN\)|CSS \(MENGTIAN\)|TIANGONG|HST$|HUBBLE)/;

function kindOf(name) {
  if (/^STARLINK/.test(name)) return KIND.starlink;
  if (STATION.test(name)) return KIND.station;
  if (/\bDEB\b/.test(name)) return KIND.debris;
  if (/\bR\/B\b/.test(name)) return KIND.rocket;
  return KIND.other;
}

// A CSV line, honouring double-quoted fields.
function splitCsv(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

async function cachedText(url) {
  let cache = null;
  try {
    cache = await caches.open(CACHE);
  } catch {}
  let stale = null;
  if (cache) {
    const hit = await cache.match(url);
    if (hit) {
      const at = Number(hit.headers.get('x-fetched-at')) || 0;
      const text = await hit.text();
      if (Date.now() - at < FRESH_MS) return { text, at };
      stale = { text, at };
    }
  }
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const text = await res.text();
    // CelesTrak answers some errors (unknown group, rate limit) with 200 text.
    if (!/^OBJECT_NAME/.test(text)) throw new Error(text.slice(0, 120).trim() || 'empty');
    const at = Date.now();
    if (cache) {
      await cache
        .put(url, new Response(text, { headers: { 'x-fetched-at': String(at) } }))
        .catch(() => {});
    }
    return { text, at };
  } catch (err) {
    if (stale) return stale;
    throw err;
  }
}

let sats = []; // { rec, kind }
let observer = null;
let running = true;
let timer = 0;
let loadToken = 0;
let tracked = -1;

async function load(extras) {
  const token = ++loadToken;
  const groups = extras ? MAIN_GROUPS.concat(EXTRA_GROUPS) : MAIN_GROUPS;
  const seen = new Set();
  const next = [];
  const names = [];
  const ids = [];
  const cospar = [];
  let oldest = Infinity;
  for (const g of groups) {
    postMessage({ type: 'status', text: `loading ${g} satellites…` });
    let got;
    try {
      got = await cachedText(GP + g);
    } catch (err) {
      postMessage({ type: 'error', text: `couldn't load ${g} from CelesTrak (${err.message})` });
      continue;
    }
    if (token !== loadToken) return;
    oldest = Math.min(oldest, got.at);
    const lines = got.text.split(/\r?\n/);
    const head = splitCsv(lines[0]);
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i]) continue;
      const f = splitCsv(lines[i]);
      const o = {};
      head.forEach((h, j) => (o[h] = f[j]));
      const id = Number(o.NORAD_CAT_ID);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      let rec;
      try {
        rec = json2satrec(o);
      } catch {
        continue;
      }
      if (rec.error) continue;
      next.push({ rec, kind: kindOf(o.OBJECT_NAME) });
      names.push(o.OBJECT_NAME);
      ids.push(id);
      cospar.push(o.OBJECT_ID || '');
    }
  }
  if (token !== loadToken) return;
  sats = next;
  tracked = -1;
  postMessage({
    type: 'catalog',
    names,
    ids,
    cospar,
    kinds: Uint8Array.from(next, (s) => s.kind),
    fetchedAt: oldest === Infinity ? 0 : oldest,
  });
  schedule(0);
}

// WGS 84 observer position, km, Earth-fixed.
function observerEcf({ lat, lon, hKm }) {
  const a = 6378.137;
  const f = 1 / 298.257223563;
  const e2 = f * (2 - f);
  const phi = (lat * Math.PI) / 180;
  const lam = (lon * Math.PI) / 180;
  const n = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  return {
    x: (n + hKm) * Math.cos(phi) * Math.cos(lam),
    y: (n + hKm) * Math.cos(phi) * Math.sin(lam),
    z: (n * (1 - e2) + hKm) * Math.sin(phi),
    sinLat: Math.sin(phi),
    cosLat: Math.cos(phi),
    sinLon: Math.sin(lam),
    cosLon: Math.cos(lam),
  };
}

const JD_UNIX = 2440587.5;
const jdOf = (ms) => ms / 864e5 + JD_UNIX;

// The satellite's direction from the observer as east, north, up, and its
// distance; null if SGP4 fails (decayed or bad elements).
function look(rec, jd, gmst, o, out) {
  const pv = sgp4(rec, (jd - rec.jdsatepoch) * 1440);
  if (!pv || !pv.position || Number.isNaN(pv.position.x)) return null;
  const p = pv.position;
  // TEME to Earth-fixed by Earth rotation alone (polar motion is negligible).
  const cg = Math.cos(gmst);
  const sg = Math.sin(gmst);
  const x = p.x * cg + p.y * sg - o.x;
  const y = -p.x * sg + p.y * cg - o.y;
  const z = p.z - o.z;
  const e = -o.sinLon * x + o.cosLon * y;
  const n = -o.sinLat * o.cosLon * x - o.sinLat * o.sinLon * y + o.cosLat * z;
  const u = o.cosLat * o.cosLon * x + o.cosLat * o.sinLon * y + o.sinLat * z;
  const r = Math.hypot(e, n, u);
  out[0] = e / r;
  out[1] = n / r;
  out[2] = u / r;
  out[3] = r;
  out[4] = pv;
  return out;
}

const STEP_MS = 1000;
const MIN_UP = -0.05; // keep objects a few degrees under the horizon, too

function tick() {
  timer = 0;
  if (!running || !observer || !sats.length) return;
  const started = performance.now();
  const t0 = Date.now() + 300;
  const jd0 = jdOf(t0);
  const jd1 = jdOf(t0 + STEP_MS);
  const g0 = gstime(jd0);
  const g1 = gstime(jd1);
  const o = observerEcf(observer);
  const sun = sunPos(jd0).rsun;

  const idx = [];
  const dir = [];
  const range = [];
  const height = [];
  const speed = [];
  const lit = [];
  const a = [];
  const b = [];
  for (let i = 0; i < sats.length; i++) {
    const rec = sats[i].rec;
    if (!look(rec, jd0, g0, o, a) || (a[2] < MIN_UP && i !== tracked)) continue;
    if (!look(rec, jd1, g1, o, b)) continue;
    const p = a[4].position;
    const v = a[4].velocity;
    idx.push(i);
    dir.push(a[0], a[1], a[2], b[0], b[1], b[2]);
    range.push(a[3]);
    height.push(Math.hypot(p.x, p.y, p.z) - 6371);
    speed.push(Math.hypot(v.x, v.y, v.z));
    lit.push(Math.round((1 - shadowFraction(sun, p)) * 255));
  }
  const msg = {
    type: 'frame',
    t0,
    step: STEP_MS,
    idx: Int32Array.from(idx),
    dir: Float32Array.from(dir),
    range: Float32Array.from(range),
    height: Float32Array.from(height),
    speed: Float32Array.from(speed),
    lit: Uint8Array.from(lit),
  };
  const bufs = ['idx', 'dir', 'range', 'height', 'speed', 'lit'].map((k) => msg[k].buffer);
  postMessage(msg, bufs);
  // Aim for one update a second, but leave the phone room on slow passes.
  const spent = performance.now() - started;
  schedule(Math.max(STEP_MS - spent, spent));
}

function schedule(ms) {
  clearTimeout(timer);
  timer = setTimeout(tick, ms);
}

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'load') load(!!m.extras);
  else if (m.type === 'observer') {
    observer = { lat: m.lat, lon: m.lon, hKm: m.hKm || 0 };
    schedule(0);
  } else if (m.type === 'track') {
    tracked = m.index;
    schedule(0);
  } else if (m.type === 'run') {
    running = m.on;
    if (running) schedule(0);
  }
};

// Messages sent before this ran would have found no handler; the page waits
// for this before sending any.
postMessage({ type: 'ready' });
