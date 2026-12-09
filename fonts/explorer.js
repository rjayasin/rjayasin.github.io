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
  const viewEl = document.getElementById('view');
  const menuEl = document.getElementById('menu');
  const menuToggleEl = document.getElementById('menu-toggle');

  const searchInputEl = document.getElementById('search-input');
  let barGains = null;

  const BATCH = 24;
  const state = { cat: 'all', source: 'all', sort: 'random', text: '', query: [] };
  // Every font in the current sort order; filtered is the visible subset.
  let ordered = [];
  let filtered = [];
  let rendered = 0;
  // Index into filtered of the card highlighted by j/k, or -1.
  let current = -1;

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
    current = -1;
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

  function syncDropdown(el, { remeasure = true } = {}) {
    const wrap = el.parentElement;
    const isDefault = el.selectedIndex === 0;
    wrap.classList.toggle('default', isDefault);
    wrap.querySelector('.value').textContent =
      isDefault && wrap.closest('#inline') ? wrap.dataset.name : el.selectedOptions[0].textContent;
    if (remeasure && barGains) barGains.fill(null);
  }

  meta.categories.forEach((label, i) => {
    catSelectEl.add(new Option(label.toLowerCase(), String(i)));
  });

  catSelectEl.addEventListener('change', () => {
    state.cat = catSelectEl.value === 'all' ? 'all' : Number(catSelectEl.value);
    syncDropdown(catSelectEl);
    reset();
  });
  syncDropdown(catSelectEl);

  sourceSelectEl.addEventListener('change', () => {
    state.source = sourceSelectEl.value;
    syncDropdown(sourceSelectEl);
    reset();
  });

  sortSelectEl.addEventListener('change', () => {
    state.sort = sortSelectEl.value;
    syncDropdown(sortSelectEl);
    reset();
  });
  syncDropdown(sortSelectEl);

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
    const on = listEl.classList.toggle('centered');
    centerToggleEl.classList.toggle('active', on);
    centerToggleEl.setAttribute('aria-pressed', String(on));
  });

  viewEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-view]');
    if (!btn) return;
    const view = btn.dataset.view;
    listEl.classList.toggle('minimal', view !== 'full');
    listEl.classList.toggle('one-line', view === 'lines');
    for (const b of viewEl.querySelectorAll('button')) {
      const on = b === btn;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
    // Nameless samples are shorter, so top the list back up.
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

  // A click that dismisses the menu shouldn't also open a font.
  const controlsEl = document.getElementById('controls');
  let swallowClick = false;
  document.addEventListener('pointerdown', (e) => {
    swallowClick = false;
    if (menuEl.hidden || menuEl.contains(e.target) || menuToggleEl.contains(e.target)) return;
    setMenuOpen(false);
    swallowClick = !controlsEl.contains(e.target);
  });
  document.addEventListener(
    'click',
    (e) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.preventDefault();
      e.stopPropagation();
    },
    true
  );

  // Menu controls sit in the bar while they fit.
  const filtersEl = document.getElementById('filters');
  const inlineEl = document.getElementById('inline');
  const sampleEl = document.getElementById('sample');
  const sampleToggleEl = document.getElementById('sample-toggle');
  // Hysteresis, so controls at the edge don't flicker.
  const SLACK = 24;
  const items = [...menuEl.querySelectorAll('.row')].map((row, index) => ({
    row,
    index,
    control: row.lastElementChild,
    inline: false,
  }));

  function gapOf(el) {
    return parseFloat(getComputedStyle(el).columnGap) || 0;
  }

  function freeSpace() {
    const kids = [...filtersEl.children].filter((el) => el.getClientRects().length);
    let used = gapOf(filtersEl) * (kids.length - 1);
    for (const el of kids) used += el.getBoundingClientRect().width;
    return filtersEl.clientWidth - used;
  }

  function moveKeepingFocus(node, parent, before = null) {
    const focused = node.contains(document.activeElement) ? document.activeElement : null;
    parent.insertBefore(node, before);
    if (focused) focused.focus({ preventScroll: true });
  }

  function setInline(item, on) {
    if (item.inline === on) return;
    item.inline = on;
    item.row.hidden = on;
    if (on) {
      const next = items.find((it) => it.inline && it.index > item.index);
      moveKeepingFocus(item.control, inlineEl, next ? next.control : null);
    } else {
      // Keep a field being typed in visible.
      const active = document.activeElement;
      if (active && active.tagName === 'INPUT' && item.control.contains(active)) setMenuOpen(true);
      moveKeepingFocus(item.control, item.row);
    }
    for (const el of item.control.querySelectorAll('select')) syncDropdown(el, { remeasure: false });
    const allInline = items.every((it) => it.inline);
    menuToggleEl.hidden = allInline;
    if (allInline) setMenuOpen(false);
  }

  let sampleCompact = false;
  let sampleFocused = false;

  function syncSample() {
    const open = !sampleCompact || sampleFocused || inputEl.value !== '';
    sampleEl.classList.toggle('compact', sampleCompact);
    sampleEl.classList.toggle('open', open);
    sampleToggleEl.setAttribute('aria-expanded', String(open));
  }

  function setSampleCompact(on) {
    sampleCompact = on;
    // Skip the transition so layoutBar can measure.
    sampleEl.classList.add('instant');
    syncSample();
    void sampleEl.offsetWidth;
    sampleEl.classList.remove('instant');
  }

  function focusSample() {
    sampleFocused = true;
    syncSample();
    inputEl.focus();
  }

  sampleToggleEl.addEventListener('click', focusSample);
  inputEl.addEventListener('focus', () => {
    sampleFocused = true;
    syncSample();
  });
  inputEl.addEventListener('blur', () => {
    sampleFocused = false;
    syncSample();
  });

  // In the order the bar gives way.
  const byId = (id) => items.find((it) => it.control.id === id);
  const steps = [
    ...['search-input', 'layout', 'source', 'cat', 'sort'].map(byId),
    'compact',
    byId('size-buttons'),
  ].map((target) => (on) => (target === 'compact' ? setSampleCompact(on) : setInline(target, !on)));
  barGains = steps.map(() => null);
  let level = 0;

  function stepForward() {
    const before = freeSpace();
    steps[level](true);
    barGains[level] = freeSpace() - before;
    level++;
  }

  function layoutBar() {
    while (level < steps.length && freeSpace() < 0) stepForward();
    while (level > 0) {
      const free = freeSpace();
      const gain = barGains[level - 1];
      if (free < SLACK || (gain != null && free - gain < SLACK)) break;
      level--;
      steps[level](false);
      if (freeSpace() < SLACK) {
        stepForward();
        break;
      }
    }
  }

  for (const item of items) setInline(item, true);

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
  for (const item of items) barObserver.observe(item.control);

  // Single font view: a fixed overlay over the untouched list, so closing it
  // lands back exactly where the user was.
  const singleEl = document.getElementById('single');
  const singleInfoEl = document.getElementById('single-info');
  const singleInputEl = document.getElementById('single-input');
  const singleTilesEl = document.getElementById('single-tiles');
  const singleTextEl = document.getElementById('single-text');
  const singleCloseEl = document.getElementById('single-close');
  let singleFont = null;

  function retileSingle() {
    const text = sampleFor(singleFont);
    let reps = Math.max(1, Math.ceil(5000 / (text.length + 1)));
    singleTextEl.textContent = new Array(reps).fill(text).join(' ');
    if (singleEl.hidden) return;
    // Small sizes and big windows need more, so double until it overflows.
    while (singleTilesEl.scrollHeight <= singleTilesEl.clientHeight && reps * (text.length + 1) < 1e6) {
      reps *= 2;
      singleTextEl.textContent = new Array(reps).fill(text).join(' ');
    }
    centerSingle();
  }

  // Shift the left-aligned lines so the ragged right edge's slack is split
  // evenly between both sides; a transform keeps the wrapping unchanged.
  function centerSingle() {
    const range = document.createRange();
    range.selectNodeContents(singleTextEl);
    let left = Infinity;
    let right = -Infinity;
    for (const r of range.getClientRects()) {
      left = Math.min(left, r.left);
      right = Math.max(right, r.right);
    }
    const slack = singleTextEl.clientWidth - (right - left);
    singleTextEl.style.transform = slack > 0 ? `translateX(${slack / 2}px)` : '';
  }

  new ResizeObserver(() => {
    if (!singleEl.hidden) retileSingle();
  }).observe(singleTilesEl);

  function openSingle(font) {
    singleFont = font;
    const i = filtered.indexOf(font);
    if (i >= 0) highlight(i);
    fillInfo(singleInfoEl, font);
    singleTilesEl.style.fontFamily = familyFor(font);
    // Match the list's current sample size.
    const sample = listEl.querySelector('.card .sample');
    singleTilesEl.style.fontSize = sample ? getComputedStyle(sample).fontSize : '';
    singleInputEl.value = inputEl.value;
    singleInputEl.style.setProperty('--chars', String(singleInputEl.value.length));
    singleEl.hidden = false;
    retileSingle();
    singleTilesEl.scrollTop = 0;
    document.body.style.overflow = 'hidden';
    setMenuOpen(false);
    // The real font can set tighter than the fallback, so retile once it loads.
    Common.loadGoogleFont(font).then(() => {
      if (singleFont === font && !singleEl.hidden) retileSingle();
    });
  }

  function closeSingle() {
    singleEl.hidden = true;
    document.body.style.overflow = '';
    scrollToCurrent();
  }

  singleCloseEl.addEventListener('click', closeSingle);

  // Retype existing cards in place so edits don't reset scroll or refetch.
  function applyText(raw) {
    state.text = raw.trim();
    for (const el of [inputEl, singleInputEl]) el.style.setProperty('--chars', String(el.value.length));
    if (barGains) barGains.fill(null);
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
    if (!singleEl.hidden) {
      singleTilesEl.style.fontSize = `${next}px`;
      retileSingle();
    }
  }

  document.getElementById('single-size-buttons').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-size]');
    if (btn) bumpSampleSize(Number(btn.dataset.size));
  });

  function highlight(i) {
    listEl.children[current]?.classList.remove('current');
    current = i;
    while (rendered <= i) appendBatch();
    listEl.children[i].classList.add('current');
    if (singleEl.hidden) scrollToCurrent();
  }

  function scrollToCurrent() {
    const card = listEl.children[current];
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const top = controlsEl.getBoundingClientRect().bottom + 8;
    if (rect.top < top) window.scrollBy(0, rect.top - top);
    else if (rect.bottom > window.innerHeight - 8) window.scrollBy(0, rect.bottom - window.innerHeight + 8);
  }

  function isOnScreen(card) {
    const rect = card.getBoundingClientRect();
    return rect.bottom > controlsEl.getBoundingClientRect().bottom && rect.top < window.innerHeight;
  }

  // j/k step through the list, or swap the single view's font. If the
  // highlight was scrolled away, the list starts from the first card on screen.
  function step(delta) {
    if (!filtered.length) return;
    let i = current;
    if (singleEl.hidden && (i < 0 || !isOnScreen(listEl.children[i]))) {
      i = [...listEl.children].findIndex(isOnScreen);
      if (i < 0) i = 0;
    } else {
      i = Math.min(filtered.length - 1, Math.max(0, i + delta));
    }
    if (singleEl.hidden) highlight(i);
    else openSingle(filtered[i]);
  }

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
      if (singleEl.hidden) focusSample();
      else singleInputEl.focus();
    } else if (e.key === '+' || e.key === '=') {
      bumpSampleSize(4);
    } else if (e.key === '-' || e.key === '_') {
      bumpSampleSize(-4);
    } else if (e.key === 'j' || e.key === 'k') {
      e.preventDefault();
      step(e.key === 'j' ? 1 : -1);
    } else if (e.key === 'Enter' && singleEl.hidden && current >= 0) {
      // Beat a clicked (so focused) button, which Enter would otherwise press.
      e.preventDefault();
      t.blur?.();
      openSingle(filtered[current]);
    }
  });

  // ?source=google|typefree|fontshare starts filtered to that source.
  const params = new URLSearchParams(location.search);
  const linkedSource = params.get('source');
  if (linkedSource && [...sourceSelectEl.options].some((o) => o.value === linkedSource)) {
    sourceSelectEl.value = linkedSource;
    state.source = linkedSource;
  }
  syncDropdown(sourceSelectEl);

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
