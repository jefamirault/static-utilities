// Dice & Coin page. Parsing, rolling and the fair random draws live in
// notation.js (see its header); this file wires them to the page.
//
// - The die buttons edit the notation box (2 taps on d6 → "2d6"), so there is
//   one thing to roll and R always rerolls exactly what's in the box.
// - The coin's spin is decoration: the result is drawn first and announced
//   at once. The face changes halfway through the spin, or straight away when
//   the visitor prefers reduced motion (base.css turns animations off then).
// - The notation and the last 12 results are kept in localStorage
//   (dice:notation, dice:history).
(function () {
  const D = window.DiceNotation;
  const $ = function (id) { return document.getElementById(id); };
  const HISTORY_MAX = 12;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const el = {
    form: $('roll-form'),
    notation: $('notation'),
    clear: $('clear'),
    error: $('error'),
    total: $('total'),
    breakdown: $('breakdown'),
    range: $('range'),
    coin: $('coin'),
    coinFace: $('coin').firstElementChild,
    flip: $('flip'),
    coinResult: $('coin-result'),
    history: $('history'),
    clearHistory: $('clear-history')
  };

  let history = [];
  try {
    const saved = JSON.parse(localStorage.getItem('dice:history'));
    if (Array.isArray(saved)) history = saved.filter(function (h) { return h && typeof h.label === 'string' && typeof h.value === 'string'; }).slice(0, HISTORY_MAX);
    el.notation.value = localStorage.getItem('dice:notation') || '1d20';
  } catch (e) {
    el.notation.value = '1d20';
  }

  function store() {
    try {
      localStorage.setItem('dice:history', JSON.stringify(history));
      localStorage.setItem('dice:notation', el.notation.value);
    } catch (e) {}
  }

  // ── Rolling ───────────────────────────────────────────────────────────────
  function rollNow() {
    const parsed = D.parse(el.notation.value);
    if (!parsed.ok) {
      el.error.textContent = parsed.error;
      el.notation.setAttribute('aria-invalid', 'true');
      return;
    }
    el.error.textContent = '';
    el.notation.removeAttribute('aria-invalid');
    const notation = D.format(parsed);
    el.notation.value = notation;
    const result = D.roll(parsed);
    showRoll(result);
    const r = D.range(parsed);
    el.range.textContent = notation + ' · can be ' + r.min + ' to ' + r.max;
    addHistory(notation, String(result.total), detail(result));
  }

  function showRoll(result) {
    el.total.textContent = result.total;
    el.breakdown.replaceChildren();
    result.terms.forEach(function (t, i) {
      if (i > 0 || t.sign < 0) {
        const op = document.createElement('span');
        op.className = 'op';
        op.textContent = t.sign < 0 ? '−' : '+';
        el.breakdown.appendChild(op);
      }
      if (t.kind === 'num') {
        const n = document.createElement('span');
        n.className = 'mod';
        n.textContent = t.value;
        el.breakdown.appendChild(n);
        return;
      }
      const group = document.createElement('span');
      group.className = 'group';
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', t.count + 'd' + t.sides + ': ' + t.rolls.map(function (v, k) { return v + (t.kept[k] ? '' : ' (dropped)'); }).join(', '));
      t.rolls.forEach(function (v, k) {
        const face = document.createElement('span');
        face.className = 'face d' + t.sides + (t.kept[k] ? '' : ' is-dropped') +
          (v === t.sides ? ' is-max' : v === 1 ? ' is-min' : '');
        face.textContent = v;
        face.style.animationDelay = Math.min(k, 20) * 15 + 'ms';
        group.appendChild(face);
      });
      el.breakdown.appendChild(group);
    });
  }

  // "3 + 6 + 1 + 2" with dropped dice in brackets, for the history line.
  function detail(result) {
    return result.terms.map(function (t, i) {
      const sign = t.sign < 0 ? '− ' : (i ? '+ ' : '');
      if (t.kind === 'num') return sign + t.value;
      return sign + '[' + t.rolls.map(function (v, k) { return t.kept[k] ? String(v) : '(' + v + ')'; }).join(' ') + ']';
    }).join(' ');
  }

  // ── History ───────────────────────────────────────────────────────────────
  function addHistory(label, value, extra) {
    history.unshift({ label: label, value: value, detail: extra || '' });
    history = history.slice(0, HISTORY_MAX);
    drawHistory();
    store();
  }

  function drawHistory() {
    el.history.replaceChildren();
    history.forEach(function (h) {
      const li = document.createElement('li');
      const label = document.createElement('span');
      label.className = 'h-label';
      label.textContent = h.label;
      const value = document.createElement('span');
      value.className = 'h-value';
      value.textContent = h.value;
      const extra = document.createElement('span');
      extra.className = 'h-detail';
      extra.textContent = h.detail || '';
      li.append(label, extra, value);
      el.history.appendChild(li);
    });
    el.clearHistory.hidden = history.length === 0;
  }

  // ── Coin ──────────────────────────────────────────────────────────────────
  let flipTimer = 0;
  function flip() {
    const side = D.coin();
    const word = side === 'heads' ? 'Heads' : 'Tails';
    el.coinResult.textContent = word;
    addHistory('Coin', word);
    clearTimeout(flipTimer);
    const land = function () {
      el.coinFace.textContent = side === 'heads' ? 'H' : 'T';
      el.coin.dataset.side = side;
    };
    if (reduceMotion.matches) {
      land();
      return;
    }
    el.coin.classList.remove('is-flipping');
    void el.coin.offsetWidth; // restart the animation
    el.coin.classList.add('is-flipping');
    flipTimer = setTimeout(land, 300);
  }

  // ── Wiring ────────────────────────────────────────────────────────────────
  document.querySelectorAll('.die-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      el.notation.value = D.addDie(el.notation.value, Number(btn.dataset.sides));
      el.error.textContent = '';
      el.notation.removeAttribute('aria-invalid');
      store();
    });
  });
  el.form.addEventListener('submit', function (e) {
    e.preventDefault();
    rollNow();
  });
  el.notation.addEventListener('input', function () {
    el.error.textContent = '';
    el.notation.removeAttribute('aria-invalid');
    store();
  });
  el.clear.addEventListener('click', function () {
    el.notation.value = '';
    el.error.textContent = '';
    el.notation.removeAttribute('aria-invalid');
    el.notation.focus();
    store();
  });
  el.flip.addEventListener('click', flip);
  el.coin.addEventListener('animationend', function () { el.coin.classList.remove('is-flipping'); });
  el.clearHistory.addEventListener('click', function () {
    history = [];
    drawHistory();
    store();
  });

  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.target.closest('input, select, textarea')) return;
    const key = e.key.toLowerCase();
    if (key === 'r') rollNow();
    else if (key === 'f') flip();
  });

  drawHistory();
})();
