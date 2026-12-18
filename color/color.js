// Color Picker & Contrast. Conversions, parsing and the WCAG math live in
// colormath.js (window.ColorMath); this file wires them to the page.
//
// Three colors: the picked one (shown in four notations plus its tints and
// shades) and a text / background pair for the contrast check. Each is
// 8-bit sRGB, so every field and the native color input agree exactly.
//
// Typing in a field updates everything else as soon as the text parses,
// but leaves the field itself alone while it has focus (rewriting it would
// fight the cursor). Enter, Tab (change) or leaving the field rewrites it in
// its tidy form; Escape throws the typing away. A field accepts its own
// notation and also anything unambiguous (paste "#ff0000" into RGB).
//
// Saved in localStorage['color:state'] as three hex strings.
(function () {
  const C = window.ColorMath;
  const $ = function (id) { return document.getElementById(id); };
  const KEY = 'color:state';

  const state = {
    pick: C.parseHex('#549934'),
    fg: C.parseHex('#777777'),
    bg: C.parseHex('#ffffff')
  };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved) ['pick', 'fg', 'bg'].forEach(function (k) {
      const c = C.parseHex(saved[k]);
      if (c) state[k] = c;
    });
  } catch (e) {}

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ pick: C.toHex(state.pick), fg: C.toHex(state.fg), bg: C.toHex(state.bg) }));
    } catch (e) {}
  }

  const status = $('status');
  function say(text, isError) {
    status.textContent = text;
    status.classList.toggle('is-error', !!isError);
  }

  // Which color a text field shows, and in what notation.
  const FORMAT = { hex: C.toHex, rgb: C.toRgbString, hsl: C.toHslString, oklch: C.toOklchString };
  const FIELDS = [
    { el: $('f-hex'), key: 'pick' }, { el: $('f-rgb'), key: 'pick' },
    { el: $('f-hsl'), key: 'pick' }, { el: $('f-oklch'), key: 'pick' },
    { el: $('fg-hex'), key: 'fg' }, { el: $('bg-hex'), key: 'bg' }
  ];
  const SWATCHES = [{ el: $('pick'), key: 'pick' }, { el: $('fg-pick'), key: 'fg' }, { el: $('bg-pick'), key: 'bg' }];

  function canonical(field) {
    return FORMAT[field.el.dataset.format](state[field.key]);
  }

  function invalid(el, bad) {
    if (bad) el.setAttribute('aria-invalid', 'true');
    else el.removeAttribute('aria-invalid');
  }

  // ── Drawing ─────────────────────────────────────────────────────────────
  // `except`: the field being typed in, left as the visitor wrote it.
  function draw(except) {
    FIELDS.forEach(function (f) {
      if (f.el !== except) {
        f.el.value = canonical(f);
        invalid(f.el, false);
      }
    });
    SWATCHES.forEach(function (s) { s.el.value = C.toHex(state[s.key]); });
    drawPalette();
    drawContrast();
  }

  const palette = $('palette');
  function drawPalette() {
    // Rebuilding drops keyboard focus to <body>: put it back on the swatch in
    // the same position.
    const focused = Array.prototype.indexOf.call(palette.children, document.activeElement);
    palette.textContent = '';
    C.palette(state.pick).forEach(function (sw, i) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch' + (sw.kind === 'base' ? ' is-base' : '');
      const hex = C.toHex(sw.color);
      b.style.background = hex;
      b.style.color = C.toHex(C.readableOn(sw.color));
      b.textContent = hex;
      b.setAttribute('aria-label', (sw.kind === 'base' ? 'The color itself' :
        (sw.kind === 'tint' ? 'Tint, ' : 'Shade, ') + Math.round(sw.amount * 100) + '% ' + (sw.kind === 'tint' ? 'white' : 'black')) + ': ' + hex);
      b.addEventListener('click', function () {
        state.pick = sw.color;
        changed();
        say('Picked ' + hex);
      });
      palette.appendChild(b);
      if (i === focused) b.focus();
    });
  }

  function drawContrast() {
    const ratio = C.contrast(state.fg, state.bg);
    $('ratio').textContent = C.ratioText(ratio);
    const g = C.grades(ratio);
    document.querySelectorAll('#badges li').forEach(function (li) {
      const pass = g[li.dataset.grade];
      li.classList.toggle('is-pass', pass);
      li.classList.toggle('is-fail', !pass);
      li.querySelector('.verdict-word').textContent = pass ? '\u2713 Pass' : '\u2717 Fail';
    });
    const sample = $('sample');
    sample.style.color = C.toHex(state.fg);
    sample.style.background = C.toHex(state.bg);
  }

  // Each badge gets a Pass / Fail word (not only a color).
  document.querySelectorAll('#badges li').forEach(function (li) {
    const word = document.createElement('span');
    word.className = 'verdict-word';
    li.appendChild(word);
  });

  function changed(except) {
    draw(except);
    save();
  }

  // ── Fields ──────────────────────────────────────────────────────────────
  FIELDS.forEach(function (f) {
    f.el.addEventListener('input', function () {
      const r = C.parseAny(f.el.value, f.el.dataset.format);
      if (!r) {
        const typed = f.el.value.trim() !== '';
        invalid(f.el, typed);
        if (typed) say('Not a color yet: try ' + canonical(f), true);
        else clearError();
        return;
      }
      invalid(f.el, false);
      say(r.adjusted ? 'Outside the sRGB range: chroma lowered to ' + C.toOklchString(r.color) + ' to fit.' : '');
      state[f.key] = r.color;
      changed(f.el);
    });
    let before = null;
    f.el.addEventListener('focus', function () { before = state[f.key]; });
    f.el.addEventListener('change', function () { tidy(f); });
    f.el.addEventListener('blur', function () { tidy(f); });
    f.el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        tidy(f);
        before = state[f.key]; // Enter commits: Escape now goes back to here
        f.el.select();
      } else if (e.key === 'Escape') {
        if (before) state[f.key] = before;
        changed();
        say('');
      }
    });
  });

  function clearError() {
    if (status.classList.contains('is-error')) say('');
  }

  function tidy(f) {
    f.el.value = canonical(f);
    invalid(f.el, false);
    clearError();
  }

  SWATCHES.forEach(function (s) {
    s.el.addEventListener('input', function () {
      const c = C.parseHex(s.el.value);
      if (!c) return;
      state[s.key] = c;
      clearError();
      changed(s.el);
    });
  });

  // ── Buttons ─────────────────────────────────────────────────────────────
  $('use-fg').addEventListener('click', function () {
    state.fg = state.pick;
    changed();
    say('Text color set to ' + C.toHex(state.pick));
  });
  $('use-bg').addEventListener('click', function () {
    state.bg = state.pick;
    changed();
    say('Background set to ' + C.toHex(state.pick));
  });

  function swap() {
    const fg = state.fg;
    state.fg = state.bg;
    state.bg = fg;
    changed();
    say('Swapped text and background');
  }
  $('swap').addEventListener('click', swap);

  // Copy: the Clipboard API where allowed; otherwise select the text so
  // Ctrl+C / Cmd+C does it.
  document.querySelectorAll('[data-copy]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const field = FIELDS.find(function (f) { return f.el.id === btn.dataset.copy; });
      const text = canonical(field);
      field.el.value = text;
      invalid(field.el, false);
      function fallback() {
        field.el.focus();
        field.el.select();
        say('Selected ' + text + ': press Ctrl+C (\u2318C) to copy');
      }
      try {
        navigator.clipboard.writeText(text).then(function () { say('Copied ' + text); }, fallback);
      } catch (err) {
        fallback();
      }
    });
  });

  // Shortcuts are off while typing in a field.
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest('input, select, textarea')) return;
    if (e.key === 's' || e.key === 'S') swap();
  });

  draw();
})();
