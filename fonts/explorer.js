(function () {
  const meta = window.googleFontsMeta || { categories: [], fonts: {} };
  const typefree = window.typefreeFonts || {};
  const allFonts = (window.googleFonts || [])
    .concat(Object.keys(typefree))
    .sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));

  // Generic fallback per category, shown (dimmed) until the real woff2 loads.
  const FALLBACKS = ['sans-serif', 'serif', 'serif', 'cursive', 'monospace'];

  const listEl = document.getElementById('list');
  const sentinelEl = document.getElementById('sentinel');
  const inputEl = document.getElementById('sample-input');
  const countEl = document.getElementById('count');
  const catSelectEl = document.getElementById('cat-select');
  const sourceSelectEl = document.getElementById('source-select');
  const sortSelectEl = document.getElementById('sort-select');
  const sizeButtonsEl = document.getElementById('size-buttons');
  const centerToggleEl = document.getElementById('center-toggle');
  const minimalToggleEl = document.getElementById('minimal-toggle');
  const menuEl = document.getElementById('menu');
  const menuToggleEl = document.getElementById('menu-toggle');
  const oneLineToggleEl = document.getElementById('one-line-toggle');

  const searchInputEl = document.getElementById('search-input');
  // The menu's controls and where each sits (set up with the menu, below).
  let barItems = null;

  const BATCH = 24;
  const state = { cat: 'all', source: 'all', sort: 'random', text: '', query: [] };
  // Every font in the current sort order; filtered is the visible subset.
  let ordered = [];
  let filtered = [];
  let rendered = 0;

  function catOf(font) {
    const m = meta.fonts[font] || typefree[font];
    return m ? m[0] : -1;
  }
  function dateOf(font) {
    const m = meta.fonts[font] || typefree[font];
    return m ? m[1] : '';
  }
  // 'google', or for the hand-picked list, 'fontshare' or 'typefree'.
  function sourceOf(font) {
    const t = typefree[font];
    if (!t) return 'google';
    return t[2].includes('fontshare.com') ? 'fontshare' : 'typefree';
  }

  const addedBySlug = {};
  for (const [date, slugs] of Object.entries(window.fontsAdded || {})) {
    for (const slug of slugs) addedBySlug[slug] = date;
  }
  const added = {};
  for (const font of allFonts) added[font] = addedBySlug[Common.slugifyFont(font)] || '';

  // Descending, with empty values last.
  function compareDesc(a, b) {
    if (a === b) return 0;
    if (!a) return 1;
    if (!b) return -1;
    return a < b ? 1 : -1;
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  }

  function sortFonts() {
    ordered = allFonts.slice();
    if (state.sort === 'random') {
      shuffle(ordered);
    } else if (state.sort === 'new') {
      // Date added to the site, then release date, then name (allFonts order).
      ordered.sort((a, b) => compareDesc(added[a], added[b]) || compareDesc(dateOf(a), dateOf(b)));
    }
  }

  // A font matches when its name contains every word of the query.
  function matchesQuery(font) {
    if (!state.query.length) return true;
    const name = font.toLowerCase();
    return state.query.every((word) => name.includes(word));
  }

  function buildFiltered() {
    filtered = ordered.filter(
      (f) =>
        (state.cat === 'all' || catOf(f) === state.cat) &&
        (state.source === 'all' || sourceOf(f) === state.source) &&
        matchesQuery(f)
    );
    countEl.textContent = `${filtered.length} font${filtered.length === 1 ? '' : 's'}`;
  }

  function sampleFor(font) {
    return state.text || font;
  }

  function familyFor(font) {
    return `'${font}', ${FALLBACKS[catOf(font)] || 'serif'}`;
  }

  const SOURCE_NAMES = { google: 'Google Fonts', fontshare: 'Fontshare', typefree: 'Typefree' };

  // Name · date · source, with the source linking to the font's home page.
  function fillInfo(el, font) {
    let text = font;
    if (state.sort === 'new' && added[font]) text += ` · ${added[font]}`;
    else if (dateOf(font)) text += ` · ${dateOf(font)}`;
    el.textContent = `${text} · `;
    const link = document.createElement('a');
    link.href = Common.fontPageUrl(font);
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = SOURCE_NAMES[sourceOf(font)];
    el.appendChild(link);
  }

  function makeCard(font) {
    const card = document.createElement('div');
    card.className = 'card';

    const sample = document.createElement('div');
    sample.className = 'sample';
    sample.style.fontFamily = familyFor(font);
    sample.textContent = sampleFor(font);
    card.appendChild(sample);

    const info = document.createElement('div');
    info.className = 'info';
    fillInfo(info, font);
    card.appendChild(info);

    // Clicking the sample itself opens the single view; the rest of the row
    // (whitespace, metadata) stays inert.
    sample.addEventListener('click', () => openSingle(font));

    Common.loadGoogleFont(font).then(() => card.classList.add('loaded'));
    return card;
  }

  function appendBatch() {
    const frag = document.createDocumentFragment();
    const end = Math.min(rendered + BATCH, filtered.length);
    for (; rendered < end; rendered++) {
      frag.appendChild(makeCard(filtered[rendered]));
    }
    listEl.appendChild(frag);
  }

  function sentinelNear() {
    return sentinelEl.getBoundingClientRect().top < window.innerHeight + 1200;
  }

  function fill() {
    while (rendered < filtered.length && sentinelNear()) {
      appendBatch();
    }
  }

  // Searching keeps the current order (no reshuffle on every keystroke);
  // changing the sort or category deals a fresh one.
  function reset({ reorder = true } = {}) {
    if (reorder) sortFonts();
    buildFiltered();
    listEl.textContent = '';
    rendered = 0;
    window.scrollTo(0, 0);
    fill();
  }

  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) fill();
    },
    { rootMargin: '1200px' }
  );
  observer.observe(sentinelEl);

  // A select is as wide as its longest option; fit it to the chosen one so
  // the caret hugs the label. (The bar is monospace, so ch counts exactly.)
  function fitSelect(el) {
    const n = el.selectedOptions[0].textContent.length;
    el.style.width = `calc(${n} * (1ch + 0.05em) + 1.1em)`;
    // Its width in the bar changed, so let layoutBar measure it afresh.
    const item = barItems && barItems.find((it) => it.control.contains(el));
    if (item) item.width = null;
  }

  meta.categories.forEach((label, i) => {
    catSelectEl.add(new Option(label.toLowerCase(), String(i)));
  });

  catSelectEl.addEventListener('change', () => {
    state.cat = catSelectEl.value === 'all' ? 'all' : Number(catSelectEl.value);
    fitSelect(catSelectEl);
    reset();
  });
  fitSelect(catSelectEl);

  sourceSelectEl.addEventListener('change', () => {
    state.source = sourceSelectEl.value;
    fitSelect(sourceSelectEl);
    reset();
  });

  sortSelectEl.addEventListener('change', () => {
    state.sort = sortSelectEl.value;
    fitSelect(sortSelectEl);
    reset();
  });
  fitSelect(sortSelectEl);

  // Search (in the menu): a name filter that applies as you type.
  function applyQuery() {
    state.query = searchInputEl.value.toLowerCase().split(/\s+/).filter(Boolean);
    reset({ reorder: false });
  }

  searchInputEl.addEventListener('input', applyQuery);

  sizeButtonsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn) bumpSampleSize(Number(btn.dataset.size));
  });

  centerToggleEl.addEventListener('click', () => {
    centerToggleEl.classList.toggle('active', listEl.classList.toggle('centered'));
  });

  minimalToggleEl.addEventListener('click', () => {
    const on = listEl.classList.toggle('minimal');
    minimalToggleEl.classList.toggle('active', on);
    // One line only applies to minimal's tiles.
    oneLineToggleEl.disabled = !on;
    // Tiled cards are much shorter, so top the list back up right away.
    fill();
  });

  oneLineToggleEl.addEventListener('click', () => {
    oneLineToggleEl.classList.toggle('active', listEl.classList.toggle('one-line'));
    fill();
  });

  // Menu: sort, filters, size and layout live in a dropdown under the bar.
  // It stays open while you change things, and closes on a click outside it,
  // Escape, or the menu button again.
  function setMenuOpen(open) {
    menuEl.hidden = !open;
    menuToggleEl.classList.toggle('active', open);
    menuToggleEl.setAttribute('aria-expanded', String(open));
  }

  menuToggleEl.addEventListener('click', () => setMenuOpen(menuEl.hidden));

  document.addEventListener('pointerdown', (e) => {
    if (menuEl.hidden || menuEl.contains(e.target) || menuToggleEl.contains(e.target)) return;
    setMenuOpen(false);
  });

  // When the bar has room, the menu's controls sit in it instead (without
  // their labels), in menu order; as it narrows, they fold back into the
  // menu from the last one up, and the menu button only shows while
  // something is folded. The first `shown` items are inline.
  const filtersEl = document.getElementById('filters');
  const inlineEl = document.getElementById('inline');
  const sampleEl = document.getElementById('sample');
  // Unfolding needs this much room to spare, so a control at the edge doesn't
  // flicker in and out as the sample field nudges by a character.
  const SLACK = 24;
  barItems = [...menuEl.querySelectorAll('.row')].map((row) => ({
    row,
    control: row.lastElementChild,
    width: null, // its width inline, measured whenever it's there
  }));
  let shown = 0;

  function gapOf(el) {
    return parseFloat(getComputedStyle(el).columnGap) || 0;
  }

  // Room left in the bar's flexible part: negative when it overflows.
  function freeSpace() {
    const kids = [...filtersEl.children].filter((el) => el.getClientRects().length);
    let used = gapOf(filtersEl) * (kids.length - 1);
    for (const el of kids) used += el.getBoundingClientRect().width;
    return filtersEl.clientWidth - used;
  }

  // Moving a node drops its focus; put it back so typing isn't interrupted.
  function moveKeepingFocus(node, parent) {
    const focused = node.contains(document.activeElement) ? document.activeElement : null;
    parent.appendChild(node);
    if (focused) focused.focus({ preventScroll: true });
  }

  function setShown(n) {
    while (shown < n) {
      const item = barItems[shown++];
      moveKeepingFocus(item.control, inlineEl);
      item.row.hidden = true;
      item.width = item.control.getBoundingClientRect().width;
    }
    while (shown > n) {
      const item = barItems[--shown];
      item.row.hidden = false;
      // Folding away the field being typed in opens the menu to keep it.
      if (item.control.contains(document.activeElement)) setMenuOpen(true);
      moveKeepingFocus(item.control, item.row);
    }
    const allShown = shown === barItems.length;
    menuToggleEl.hidden = allShown;
    if (allShown) setMenuOpen(false);
  }

  function layoutBar() {
    while (shown > 0 && freeSpace() < 0) setShown(shown - 1);
    while (shown < barItems.length) {
      const next = barItems[shown];
      // Skip the trial move when the last known width says it can't fit.
      if (next.width != null) {
        let room = freeSpace() - next.width - (shown ? gapOf(inlineEl) : gapOf(filtersEl));
        if (shown === barItems.length - 1) {
          room += menuToggleEl.getBoundingClientRect().width + gapOf(menuToggleEl.parentElement);
        }
        if (room < SLACK) break;
      }
      setShown(shown + 1);
      if (freeSpace() < SLACK) {
        setShown(shown - 1);
        break;
      }
    }
  }

  // Re-fit when the bar resizes, the sample text grows or shrinks, or a
  // control changes width (a new dropdown choice); once per frame at most.
  let layoutQueued = false;
  const barObserver = new ResizeObserver(() => {
    if (layoutQueued) return;
    layoutQueued = true;
    requestAnimationFrame(() => {
      layoutQueued = false;
      layoutBar();
    });
  });
  barObserver.observe(filtersEl);
  barObserver.observe(sampleEl);
  for (const item of barItems) barObserver.observe(item.control);

  // Single font view: a fixed overlay over the untouched list, so closing it
  // lands back exactly where the user was.
  const singleEl = document.getElementById('single');
  const singleInfoEl = document.getElementById('single-info');
  const singleInputEl = document.getElementById('single-input');
  const singleTilesEl = document.getElementById('single-tiles');
  const singleCloseEl = document.getElementById('single-close');
  let singleFont = null;

  function retileSingle() {
    const text = sampleFor(singleFont);
    const reps = Math.max(1, Math.ceil(5000 / (text.length + 1)));
    singleTilesEl.textContent = new Array(reps).fill(text).join(' ');
  }

  function openSingle(font) {
    singleFont = font;
    fillInfo(singleInfoEl, font);
    singleTilesEl.style.fontFamily = familyFor(font);
    // Match the list's current sample size.
    const sample = listEl.querySelector('.card .sample');
    singleTilesEl.style.fontSize = sample ? getComputedStyle(sample).fontSize : '';
    singleInputEl.value = inputEl.value;
    singleInputEl.style.setProperty('--chars', String(singleInputEl.value.length));
    retileSingle();
    singleTilesEl.scrollTop = 0;
    singleEl.hidden = false;
    document.body.style.overflow = 'hidden';
    setMenuOpen(false);
    Common.loadGoogleFont(font);
  }

  function closeSingle() {
    singleEl.hidden = true;
    document.body.style.overflow = '';
  }

  singleCloseEl.addEventListener('click', closeSingle);

  // Retype existing cards in place so edits don't reset scroll or refetch.
  function applyText(raw) {
    state.text = raw.trim();
    for (const el of [inputEl, singleInputEl]) el.style.setProperty('--chars', String(el.value.length));
    const samples = listEl.querySelectorAll('.card .sample');
    for (let i = 0; i < samples.length; i++) {
      samples[i].textContent = sampleFor(filtered[i]);
    }
  }

  inputEl.addEventListener('input', () => applyText(inputEl.value));

  // The single view's input mirrors the main one, so the sample text stays
  // put when hopping between fonts or back to the list.
  singleInputEl.addEventListener('input', () => {
    inputEl.value = singleInputEl.value;
    applyText(singleInputEl.value);
    retileSingle();
  });

  function clearText(fieldEl) {
    inputEl.value = '';
    singleInputEl.value = '';
    applyText('');
    if (!singleEl.hidden) retileSingle();
    fieldEl.focus();
  }

  document.getElementById('sample-clear').addEventListener('click', () => clearText(inputEl));
  document.getElementById('single-clear').addEventListener('click', () => clearText(singleInputEl));

  // Inline style beats the stylesheet's desktop/mobile defaults for
  // --sample-size, so the first bump reads the effective size and takes over.
  function bumpSampleSize(delta) {
    const sample = listEl.querySelector('.card .sample');
    const cur = sample ? parseFloat(getComputedStyle(sample).fontSize) : 34;
    const next = Math.min(240, Math.max(10, cur + delta));
    listEl.style.setProperty('--sample-size', `${next}px`);
    if (!singleEl.hidden) singleTilesEl.style.fontSize = `${next}px`;
  }

  document.getElementById('single-size-buttons').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-size]');
    if (btn) bumpSampleSize(Number(btn.dataset.size));
  });

  document.addEventListener('keydown', (e) => {
    const t = e.target;
    // In an input, Escape/Enter just unfocus it; a second Escape (below)
    // closes the single view.
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) {
      if (e.key === 'Escape' || e.key === 'Enter') t.blur();
      return;
    }
    if (e.key === 'Escape' && !menuEl.hidden) {
      setMenuOpen(false);
      menuToggleEl.focus();
      return;
    }
    if (e.key === 'Escape' && !singleEl.hidden) {
      closeSingle();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/') {
      e.preventDefault();
      (singleEl.hidden ? inputEl : singleInputEl).focus();
    } else if (e.key === '+' || e.key === '=') {
      bumpSampleSize(4);
    } else if (e.key === '-' || e.key === '_') {
      bumpSampleSize(-4);
    }
  });

  // ?source=google|typefree|fontshare starts filtered to that source.
  const params = new URLSearchParams(location.search);
  const linkedSource = params.get('source');
  if (linkedSource && [...sourceSelectEl.options].some((o) => o.value === linkedSource)) {
    sourceSelectEl.value = linkedSource;
    state.source = linkedSource;
  }
  fitSelect(sourceSelectEl);

  reset();
  layoutBar();

  // ?font=Name opens that font's single view; ?text= sets the sample text.
  const linkedText = params.get('text');
  if (linkedText) {
    inputEl.value = linkedText;
    applyText(linkedText);
  }
  const linkedFont = params.get('font');
  if (linkedFont && allFonts.includes(linkedFont)) openSingle(linkedFont);
})();
