// A copy of the iPhone's keyboard without autocorrect, suggestions, emoji or
// dictation. A page can't hide the bar iOS puts above its own keyboard, so on
// iPhones the game never opens that one and uses this instead.
//
// PhoneKeyboard.create(host) adds it to the page, slid out of view. It holds
// no text itself: host has
//   before()       the text left of the caret, for capitalizing sentences
//   insert(text)   types text at the caret
//   erase(word)    deletes the character, or word, left of the caret
//   move(n)        moves the caret n characters
//   enter()        the blue key
window.PhoneKeyboard = (() => {
  const LAYERS = {
    abc: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
    123: ['1234567890', '-/:;()$&@"', ".,?!'"],
    '#+=': ['[]{}#%^*+=', '_\\|~<>€£¥•', ".,?!'"],
  };
  // Drawn at the screenshot's three pixels to a point.
  const icon = (w, h, body) =>
    `<svg viewBox="0 0 ${w} ${h}" width="${w / 3}" height="${h / 3}" aria-hidden="true">${body}</svg>`;
  const SHIFT = icon(
    60,
    62,
    '<path class="arrow" d="M30 7.5 56.5 34H41.5V54H18.5V34H3.5Z"/><path class="bar" d="M19 62H41"/>'
  );
  const DEL = icon(
    61,
    51,
    '<path d="M23 2.3H53a5.7 5.7 0 0 1 5.7 5.7V43a5.7 5.7 0 0 1-5.7 5.7H23a6 6 0 0 1-4.3-1.8L3.5 28.5a4.3 4.3 0 0 1 0-6L18.7 4.1A6 6 0 0 1 23 2.3ZM26 16 45.5 35M45.5 16 26 35"/>'
  );
  const ENTER = icon(51, 42, '<path d="M2.5 21H48M30 3 48.5 21 30 39"/>');

  const HOLD = 450;
  const DOUBLE = 300;
  // How far a finger on the trackpad goes for each character.
  const STEP = 9;

  function create(host) {
    const el = document.createElement('div');
    el.id = 'keys';
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'keyboard');
    // What each button types or does.
    const what = new Map();
    const button = (cls, act, html, label) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.className = cls;
      b.innerHTML = `<span>${html}</span>`;
      if (label) b.setAttribute('aria-label', label);
      what.set(b, act);
      return b;
    };
    const char = (c) => {
      const b = button('char', { type: 'char', c }, '');
      b.firstChild.textContent = c;
      return b;
    };
    const toLayer = (name) =>
      button('layer-key', { type: 'layer', name }, name === 'abc' ? 'ABC' : name);
    const layers = {};
    for (const [name, rows] of Object.entries(LAYERS)) {
      const layer = (layers[name] = document.createElement('div'));
      layer.className = 'layer';
      layer.dataset.layer = name;
      const [one, two, three, four] = ['', '', ' third', ''].map((c) => {
        const row = document.createElement('div');
        row.className = 'row' + c;
        layer.append(row);
        return row;
      });
      one.append(...[...rows[0]].map(char));
      two.append(...[...rows[1]].map(char));
      const mid = document.createElement('div');
      mid.className = 'mid';
      mid.append(...[...rows[2]].map(char));
      three.append(
        name === 'abc'
          ? button('shift', { type: 'shift' }, SHIFT, 'shift')
          : toLayer(name === '123' ? '#+=' : '123'),
        mid,
        button('del', { type: 'del' }, DEL, 'delete')
      );
      four.append(
        toLayer(name === 'abc' ? '123' : 'abc'),
        button('space', { type: 'space', c: ' ' }, '', 'space'),
        button('enter', { type: 'enter' }, ENTER, 'go')
      );
      el.append(layer);
    }
    const callout = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    callout.id = 'callout';
    callout.setAttribute('width', 1);
    callout.setAttribute('height', 1);
    callout.setAttribute('aria-hidden', 'true');
    callout.innerHTML = '<path/><text/>';
    el.append(callout);
    document.body.append(el);

    let up = false;
    let layer = 'abc';
    let shift = true;
    let caps = false;
    let shiftAt = -Infinity;
    // Whether anything was typed since leaving the letters, after which space
    // goes back to them.
    let symbols = false;
    // Presses by pointer id: { key, act, x, timer, ... }.
    const presses = new Map();

    const cased = (c) => (layer === 'abc' && (shift || caps) ? c.toUpperCase() : c);
    function paint() {
      for (const [name, l] of Object.entries(layers)) l.hidden = name !== layer;
      layers.abc.classList.toggle('upper', shift || caps);
      layers.abc.classList.toggle('caps', caps);
      for (const [b, act] of what)
        if (act.type === 'char' && layers.abc.contains(b))
          b.firstChild.textContent = shift || caps ? act.c.toUpperCase() : act.c;
    }
    const shiftHeld = () => [...presses.values()].some((p) => p.act.type === 'shift');
    // Shift turns itself on at the start of a sentence and off after a letter.
    function sync() {
      if (!shiftHeld()) shift = /(^|[.!?]\s+)$/.test(host.before());
      paint();
    }
    function setLayer(name) {
      layer = name;
      symbols = false;
      paint();
    }

    // The gaps between keys belong to the nearest key.
    function keyAt(x, y) {
      let best = null;
      let least = Infinity;
      for (const b of layers[layer].querySelectorAll('button')) {
        const r = b.getBoundingClientRect();
        const d = Math.hypot(
          Math.max(r.left - x, 0, x - r.right),
          Math.max(r.top - y, 0, y - r.bottom)
        );
        if (d < least) [best, least] = [b, d];
      }
      // Off the top of the keyboard is a way to let go without typing.
      return least < 40 ? best : null;
    }

    function drawCallout() {
      const p = [...presses.values()].findLast((p) => p.key && what.get(p.key).type === 'char');
      callout.toggleAttribute('hidden', !p);
      if (!p) return;
      const box = el.getBoundingClientRect();
      const k = p.key.getBoundingClientRect();
      const [l, r] = [k.left - box.left, k.right - box.left];
      const [t, b] = [k.top - box.top, k.bottom - box.top];
      const w = Math.max(k.width + 22, 54);
      const L = Math.min(Math.max((l + r - w) / 2, 2), box.width - w - 2);
      const R = L + w;
      const low = t - 9;
      const top = low - 46;
      const q = 12;
      const c = 8.5;
      callout.firstChild.setAttribute(
        'd',
        `M${L + q} ${top}H${R - q}Q${R} ${top} ${R} ${top + q}V${low - q}` +
          `C${R} ${low + 2} ${r} ${low} ${r} ${t + 10}V${b - c}Q${r} ${b} ${r - c} ${b}` +
          `H${l + c}Q${l} ${b} ${l} ${b - c}V${t + 10}C${l} ${low} ${L} ${low + 2} ${L} ${low - q}` +
          `V${top + q}Q${L} ${top} ${L + q} ${top}Z`
      );
      const text = callout.lastChild;
      text.textContent = cased(what.get(p.key).c);
      text.setAttribute('x', (L + R) / 2);
      text.setAttribute('y', top + 36);
    }

    function hold(p, key) {
      if (p.key === key) return;
      p.key?.classList.remove('down');
      key?.classList.add('down');
      p.key = key;
    }

    function type(c) {
      host.insert(cased(c));
      if (layer !== 'abc') {
        if (c === "'" || (c === ' ' && symbols)) setLayer('abc');
        else symbols = c !== ' ';
      }
      sync();
    }
    function pressShift() {
      const now = performance.now();
      if (caps) caps = shift = false;
      else if (now - shiftAt < DOUBLE) caps = shift = true;
      else shift = !shift;
      shiftAt = caps ? -Infinity : now;
      paint();
    }
    // A held delete repeats, then takes whole words.
    function eraseOn(p, n = 0) {
      host.erase(n > 20);
      sync();
      p.timer = setTimeout(() => eraseOn(p, n + 1), n === 0 ? HOLD : n > 20 ? 220 : 90);
    }

    function press(id, key, x) {
      const act = what.get(key);
      const p = { act, x, key: null, layer };
      presses.set(id, p);
      hold(p, key);
      if (act.type === 'shift') pressShift();
      else if (act.type === 'layer') setLayer(act.name);
      else if (act.type === 'del') eraseOn(p);
      else if (act.type === 'space')
        p.timer = setTimeout(() => {
          p.track = true;
          el.classList.add('trackpad');
        }, HOLD);
      drawCallout();
    }
    function release(id, cancelled) {
      const p = presses.get(id);
      if (!p) return;
      const { key, act } = p;
      const on = key && what.get(key);
      clearTimeout(p.timer);
      hold(p, null);
      presses.delete(id);
      if (p.track) el.classList.remove('trackpad');
      else if (cancelled) sync();
      else if (act.type === 'enter') {
        if (on) host.enter();
      } else if (on?.c && layers[layer].contains(key)) {
        type(on.c);
        // Sliding from 123 to a symbol types just the one.
        if (act.type === 'layer') setLayer(p.layer);
      }
      drawCallout();
    }

    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (!up || (e.pointerType === 'mouse' && e.button)) return;
      const key = keyAt(e.clientX, e.clientY);
      if (!key) return;
      // The next finger down types the letter the last one is still on.
      for (const [id, p] of [...presses]) if (p.act.c && !p.track) release(id);
      // The key may be on a layer that is about to go, so follow the finger
      // from the keyboard itself.
      el.setPointerCapture(e.pointerId);
      press(e.pointerId, key, e.clientX);
    });
    el.addEventListener('pointermove', (e) => {
      const p = presses.get(e.pointerId);
      if (!p) return;
      if (p.track) {
        const n = Math.trunc((e.clientX - p.x) / STEP);
        if (!n) return;
        p.x += n * STEP;
        host.move(n);
        sync();
        return;
      }
      if (p.act.type === 'del') return;
      const key = keyAt(e.clientX, e.clientY);
      const own = key && what.get(key).type === p.act.type;
      if (p.act.type === 'space' || p.act.type === 'enter') hold(p, own ? key : null);
      else hold(p, key && (own || what.get(key).c) ? key : null);
      drawCallout();
    });
    el.addEventListener('pointerup', (e) => release(e.pointerId));
    el.addEventListener('pointercancel', (e) => release(e.pointerId, true));
    // Keeps iOS from zooming, selecting or clicking on quick taps.
    for (const type of ['touchstart', 'touchend', 'mousedown', 'contextmenu'])
      el.addEventListener(type, (e) => e.preventDefault(), { passive: false });
    // A screen reader's clicks come without a pointer.
    el.addEventListener('click', (e) => {
      const key = e.target.closest('button');
      if (e.detail || !key) return;
      press('click', key, 0);
      release('click');
    });

    callout.toggleAttribute('hidden', true);
    el.inert = true;
    paint();
    return {
      el,
      sync,
      get up() {
        return up;
      },
      show() {
        if (up) return;
        up = true;
        caps = false;
        el.inert = false;
        el.classList.add('up');
        setLayer('abc');
        sync();
      },
      hide() {
        if (!up) return;
        up = false;
        for (const id of [...presses.keys()]) release(id, true);
        el.inert = true;
        el.classList.remove('up');
      },
    };
  }

  return { create };
})();
