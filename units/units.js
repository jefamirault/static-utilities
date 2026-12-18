// Unit Converter. The conversion tables, parsing and formatting live in
// convert.js (window.UnitConvert); this file wires them to the page.
//
// Two-way editing: whichever box was typed in last is the "source". Its text
// is left exactly as typed and everything else (the other box, the sentence
// under them, the table of every unit) is recomputed from it. Changing a
// unit keeps the source's number and recomputes the rest; Swap swaps the
// units and the two boxes, so the quantity on each side stays the same.
//
// Saved in localStorage['units:state']: the category, the unit pair last
// used in each category, the source text and which side it was on.
(function () {
  const U = window.UnitConvert;
  const $ = function (id) { return document.getElementById(id); };
  const KEY = 'units:state';

  // A sensible first pair for each category (from → to).
  const DEFAULT_PAIRS = {
    length: ['in', 'cm'], mass: ['lb', 'kg'], temperature: ['f', 'c'], volume: ['gal', 'l'],
    area: ['ft2', 'm2'], speed: ['mph', 'kmh'], time: ['h', 'min'], data: ['GB', 'GiB'],
    pressure: ['psi', 'kPa'], energy: ['kcal', 'kJ']
  };

  const sides = {
    a: { input: $('val-a'), select: $('unit-a') },
    b: { input: $('val-b'), select: $('unit-b') }
  };
  const cats = $('cats');
  const status = $('status');
  const table = $('all');

  const state = { cat: 'length', pairs: {}, text: '1', source: 'a' };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved && U.category(saved.cat)) {
      state.cat = saved.cat;
      if (saved.pairs && typeof saved.pairs === 'object') state.pairs = saved.pairs;
      if (typeof saved.text === 'string') state.text = saved.text.slice(0, 64);
      if (saved.source === 'b') state.source = 'b';
    }
  } catch (e) {}

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }

  function other(side) { return side === 'a' ? 'b' : 'a'; }

  // The unit pair for a category, falling back to the default when a saved
  // id no longer exists.
  function pair(catId) {
    const c = U.category(catId);
    const p = state.pairs[catId];
    if (Array.isArray(p) && p.length === 2 && c.byId[p[0]] && c.byId[p[1]]) return p.slice();
    return DEFAULT_PAIRS[catId].slice();
  }

  function unitLabel(unit) {
    return unit.name + ' (' + unit.symbol + ')';
  }

  // Plural for the sentence: "1 inch", "2 inches", "0.5 feet". Decided on
  // the number as displayed: 2.54 cm is 1.0000000000000002 in, shown as "1",
  // so it reads "1 inch".
  function named(unit, shown) {
    if (shown === '1' || shown === '-1') return unit.name;
    const special = { foot: 'feet', 'degree Celsius': 'degrees Celsius', 'degree Fahrenheit': 'degrees Fahrenheit',
      'degree Rankine': 'degrees Rankine', inch: 'inches', kelvin: 'kelvin', 'square foot': 'square feet',
      'cubic foot': 'cubic feet', 'square inch': 'square inches', 'cubic inch': 'cubic inches',
      'kilometer per hour': 'kilometers per hour', 'mile per hour': 'miles per hour', 'meter per second': 'meters per second',
      'foot per second': 'feet per second', 'pound per square inch': 'pounds per square inch',
      'millimeter of mercury': 'millimeters of mercury', 'inch of mercury': 'inches of mercury', torr: 'torr' };
    if (special[unit.name]) return special[unit.name];
    // "short ton (US)" → "short tons (US)": pluralize before the bracket.
    return unit.name.replace(/^([^(]+?)( \(.*\))?$/, function (_, word, rest) { return word + 's' + (rest || ''); });
  }

  // ── Building the controls ───────────────────────────────────────────────
  U.CATEGORIES.forEach(function (c) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.dataset.cat = c.id;
    b.textContent = c.name;
    b.addEventListener('click', function () { setCategory(c.id); });
    cats.appendChild(b);
  });

  function fillSelects() {
    const c = U.category(state.cat);
    const p = pair(state.cat);
    ['a', 'b'].forEach(function (side, i) {
      const select = sides[side].select;
      select.textContent = '';
      c.units.forEach(function (unit) {
        const o = document.createElement('option');
        o.value = unit.id;
        o.textContent = unitLabel(unit);
        select.appendChild(o);
      });
      select.value = p[i];
    });
  }

  // ── Recomputing ─────────────────────────────────────────────────────────
  function update() {
    const c = U.category(state.cat);
    const src = sides[state.source];
    const dst = sides[other(state.source)];
    const from = c.byId[src.select.value];
    const to = c.byId[dst.select.value];
    const text = src.input.value;
    const n = U.parseNumber(text);

    src.input.removeAttribute('aria-invalid');
    dst.input.removeAttribute('aria-invalid');
    if (n === null) {
      dst.input.value = '';
      if (text.trim()) {
        src.input.setAttribute('aria-invalid', 'true');
        status.textContent = 'Not a number: try 12, 3.5 or 1.2e6';
        status.classList.add('is-error');
      } else {
        status.textContent = '';
        status.classList.remove('is-error');
      }
      drawTable(null, from);
      return;
    }
    const result = U.convert(n, state.cat, from.id, to.id);
    dst.input.value = U.format(result);
    status.classList.remove('is-error');
    const a = U.format(n);
    const b = U.format(result);
    status.textContent = a + ' ' + named(from, a) + ' = ' + b + ' ' + named(to, b);
    drawTable(n, from);
  }

  // The table: the source value in every unit of the category. Each row's
  // name is a button that makes that unit the target.
  function drawTable(n, from) {
    const c = U.category(state.cat);
    const target = sides[other(state.source)].select.value;
    // Rebuilding the rows would drop keyboard focus to <body>: note which
    // row's button had it and focus its replacement.
    const active = document.activeElement;
    const focusedUnit = active && active.classList.contains('pick') && table.contains(active) ? active.dataset.unit : null;
    table.textContent = '';
    c.units.forEach(function (unit) {
      const tr = document.createElement('tr');
      if (unit.id === target) tr.className = 'is-target';
      if (unit.id === from.id) tr.classList.add('is-source');
      const th = document.createElement('th');
      th.scope = 'row';
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'pick';
      pick.textContent = unit.name;
      pick.dataset.unit = unit.id;
      pick.setAttribute('aria-label', 'Convert to ' + unit.name);
      pick.addEventListener('click', function () {
        sides[other(state.source)].select.value = unit.id;
        unitsChanged();
      });
      th.appendChild(pick);
      const td = document.createElement('td');
      td.className = 'num';
      if (n !== null) appendNumber(td, U.convert(n, state.cat, from.id, unit.id));
      const sym = document.createElement('td');
      sym.className = 'sym';
      sym.textContent = unit.symbol;
      tr.append(th, td, sym);
      table.appendChild(tr);
      if (unit.id === focusedUnit) pick.focus();
    });
  }

  // "1.5 × 10²¹" with real superscripts, grouped digits for big numbers.
  function appendNumber(el, value) {
    const p = U.parts(value);
    el.appendChild(document.createTextNode(U.group(p.mantissa)));
    if (p.exponent !== null) {
      el.appendChild(document.createTextNode(' \u00d7 10'));
      const sup = document.createElement('sup');
      sup.textContent = String(p.exponent);
      el.appendChild(sup);
    }
  }

  function rememberPair() {
    state.pairs[state.cat] = [sides.a.select.value, sides.b.select.value];
  }

  function unitsChanged() {
    rememberPair();
    update();
    save();
  }

  function setCategory(id, focusChip) {
    state.cat = id;
    cats.querySelectorAll('.chip').forEach(function (chip) {
      const on = chip.dataset.cat === id;
      chip.setAttribute('aria-pressed', String(on));
      if (on && focusChip) chip.focus();
    });
    fillSelects();
    update();
    save();
  }

  function swap() {
    const ua = sides.a.select.value;
    sides.a.select.value = sides.b.select.value;
    sides.b.select.value = ua;
    const va = sides.a.input.value;
    sides.a.input.value = sides.b.input.value;
    sides.b.input.value = va;
    state.source = other(state.source);
    state.text = sides[state.source].input.value;
    unitsChanged();
  }

  // ── Events ──────────────────────────────────────────────────────────────
  ['a', 'b'].forEach(function (side) {
    sides[side].input.addEventListener('input', function () {
      state.source = side;
      state.text = sides[side].input.value;
      update();
      save();
    });
    sides[side].select.addEventListener('change', unitsChanged);
  });
  $('swap').addEventListener('click', swap);

  // Shortcuts are off while typing in a field.
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest('input, select, textarea')) return;
    const i = U.CATEGORIES.findIndex(function (c) { return c.id === state.cat; });
    const n = U.CATEGORIES.length;
    if (e.key === 's' || e.key === 'S') {
      swap();
    } else if (e.key === '[' || e.key === ']') {
      setCategory(U.CATEGORIES[(i + (e.key === ']' ? 1 : n - 1)) % n].id);
    } else if (e.key === '/') {
      e.preventDefault();
      sides[state.source].input.focus();
      sides[state.source].input.select();
    }
  });

  // ── Start ───────────────────────────────────────────────────────────────
  sides[state.source].input.value = state.text;
  setCategory(state.cat);
})();
