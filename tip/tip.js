// Tip & Split. The arithmetic (integer minor units, rounding rules, the even
// split) lives in money.js (window.TipMath); this file wires it to the page.
//
// Currency: Intl can format any currency but can't say which one a locale
// uses, so money.js maps the region of the browser's language to one
// (en-US → USD, fr-FR → EUR) and the picker at the bottom overrides it. The
// currency's own minor-unit digits drive parsing and rounding (cents for
// USD, whole yen for JPY), and "round up" goes to the next whole unit.
//
// Saved in localStorage['tip:settings']: the tip %, before/after tax, the
// rounding mode, and the currency if the visitor picked one. The bill, tax
// and number of people are per-meal, so they're not kept.
(function () {
  const M = window.TipMath;
  const $ = function (id) { return document.getElementById(id); };
  const KEY = 'tip:settings';
  const locale = navigator.language || 'en-US';
  const PRESETS = [1500, 1800, 2000, 2500];

  const state = { bp: 1800, preTax: false, round: 'none', currency: null };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved) {
      if (Number.isInteger(saved.bp) && saved.bp >= 0 && saved.bp <= 100000) state.bp = saved.bp;
      state.preTax = saved.preTax === true;
      if (['none', 'total', 'each'].indexOf(saved.round) >= 0) state.round = saved.round;
      if (M.CURRENCIES.indexOf(saved.currency) >= 0) state.currency = saved.currency;
    }
  } catch (e) {}

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }

  function currency() { return state.currency || M.currencyFor(locale); }
  function money(minor) { return M.format(minor, currency(), locale); }

  const bill = $('bill');
  const tax = $('tax');
  const custom = $('custom');
  const people = $('people');
  const chips = Array.prototype.slice.call(document.querySelectorAll('#presets .chip'));

  // ── Currency picker ─────────────────────────────────────────────────────
  const select = $('currency');
  let names = null;
  try { names = new Intl.DisplayNames([locale], { type: 'currency' }); } catch (e) {}
  M.CURRENCIES.forEach(function (code) {
    const o = document.createElement('option');
    o.value = code;
    o.textContent = code + (names ? ' \u2013 ' + names.of(code) : '');
    select.appendChild(o);
  });

  function showCurrency() {
    select.value = currency();
    const sym = M.symbol(currency(), locale);
    document.querySelectorAll('.cur').forEach(function (el) { el.textContent = sym; });
    const digits = M.digitsOf(currency(), locale);
    const placeholder = digits ? '0.' + '0'.repeat(digits) : '0';
    bill.placeholder = placeholder;
    tax.placeholder = placeholder;
  }

  // ── Drawing ─────────────────────────────────────────────────────────────
  function pressed(container, attr, value) {
    container.querySelectorAll('button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute(attr) === value));
    });
  }

  function showTipChoice() {
    const preset = PRESETS.indexOf(state.bp);
    chips.forEach(function (c, i) { c.setAttribute('aria-pressed', String(i === preset)); });
    // Away from the field, it shows the % in use (blank for a preset), which
    // is always valid: drop any error mark left from typing.
    if (document.activeElement !== custom) {
      custom.value = preset >= 0 ? '' : M.percentText(state.bp);
      invalid(custom, false);
    }
    custom.classList.toggle('is-set', preset < 0);
    pressed($('base'), 'data-base', state.preTax ? 'pre' : 'post');
    pressed($('round'), 'data-round', state.round);
  }

  function peopleCount() {
    const n = Math.floor(Number(people.value));
    return Number.isFinite(n) ? Math.min(M.MAX_PEOPLE, Math.max(1, n)) : 1;
  }

  function setText(id, text) { $(id).textContent = text; }

  function invalid(el, bad) {
    if (bad) el.setAttribute('aria-invalid', 'true');
    else el.removeAttribute('aria-invalid');
  }

  function update() {
    showTipChoice();
    const digits = M.digitsOf(currency(), locale);
    const status = $('status');
    status.textContent = '';
    const billMinor = bill.value.trim() ? M.parseAmount(bill.value, digits) : 0;
    const taxMinor = tax.value.trim() ? M.parseAmount(tax.value, digits) : 0;
    invalid(bill, billMinor === null);
    invalid(tax, taxMinor === null);
    const n = peopleCount();
    const shares = $('shares');
    shares.textContent = '';

    let problem = billMinor === null ? 'The bill isn\u2019t an amount: try 42.50.'
      : taxMinor === null ? 'The tax isn\u2019t an amount: try 3.40.' : '';
    let r = null;
    if (!problem) {
      r = M.calculate({ bill: billMinor, tax: taxMinor, bp: state.bp, preTax: state.preTax,
        people: n, round: state.round, unit: Math.pow(10, digits) });
      if (r.error) { problem = 'The tax can\u2019t be more than the bill.'; r = null; }
    }
    if (problem) status.textContent = problem;
    $('results').classList.toggle('is-empty', !r || billMinor === 0);
    if (!r) {
      ['r-tip', 'r-total', 'r-each'].forEach(function (id) { setText(id, '\u2013'); });
      ['r-tip-note', 'r-total-note', 'r-each-note'].forEach(function (id) { setText(id, ''); });
      return;
    }

    setText('r-tip', money(r.tip));
    const pctNote = M.percentText(state.bp) + '% of ' + money(r.tipBase);
    setText('r-tip-note', r.roundedBy > 0 && r.tipBase > 0
      ? pctNote + ', rounded to ' + M.percentText(r.effectiveBp) + '%' : pctNote);
    setText('r-total', money(r.total));
    setText('r-total-note', r.roundedBy > 0 ? 'rounded up by ' + money(r.roundedBy) : '');
    setText('r-each', money(r.shares[0]));
    setText('r-each-note', n === 1 ? 'just you' : 'split ' + n + ' ways');

    // Uneven split: say exactly who pays the extra minor unit.
    if (r.extra > 0) {
      setText('r-each-note', r.groups.map(function (g) {
        return (g.last - g.first + 1) + ' \u00d7 ' + money(g.amount);
      }).join(', '));
      r.groups.forEach(function (g) {
        const li = document.createElement('li');
        const who = document.createElement('span');
        who.textContent = g.first === g.last ? 'Person ' + g.first : 'People ' + g.first + '\u2013' + g.last;
        const amt = document.createElement('span');
        amt.className = 'amount';
        amt.textContent = money(g.amount);
        li.append(who, amt);
        shares.appendChild(li);
      });
      const li = document.createElement('li');
      li.className = 'why';
      li.textContent = r.extra === 1
        ? 'Person 1 pays ' + money(1) + ' more so the shares add up to the total.'
        : 'People 1\u2013' + r.extra + ' pay ' + money(1) + ' more each so the shares add up to the total.';
      shares.appendChild(li);
    }
  }

  // ── Events ──────────────────────────────────────────────────────────────
  function setBp(bp) {
    state.bp = bp;
    save();
    update();
  }

  chips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      custom.value = '';
      setBp(Number(chip.dataset.pct) * 100);
    });
  });

  custom.addEventListener('input', function () {
    const bp = M.parsePercent(custom.value);
    invalid(custom, custom.value.trim() !== '' && bp === null);
    if (bp !== null) setBp(bp);
  });
  custom.addEventListener('blur', update);

  $('base').addEventListener('click', function (e) {
    const b = e.target.closest('button');
    if (!b) return;
    state.preTax = b.dataset.base === 'pre';
    save();
    update();
  });

  function setRound(mode) {
    state.round = mode;
    save();
    update();
  }

  $('round').addEventListener('click', function (e) {
    const b = e.target.closest('button');
    if (b) setRound(b.dataset.round);
  });

  function stepPeople(d) {
    people.value = String(Math.min(M.MAX_PEOPLE, Math.max(1, peopleCount() + d)));
    update();
  }
  $('fewer').addEventListener('click', function () { stepPeople(-1); });
  $('more').addEventListener('click', function () { stepPeople(1); });
  people.addEventListener('input', update);
  people.addEventListener('blur', function () { people.value = String(peopleCount()); update(); });

  [bill, tax].forEach(function (el) { el.addEventListener('input', update); });

  select.addEventListener('change', function () {
    // Picking the locale's own currency means "follow the locale" again.
    state.currency = select.value === M.currencyFor(locale) ? null : select.value;
    save();
    showCurrency();
    update();
  });

  // Shortcuts are off while typing in a field.
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest('input, select, textarea')) return;
    const i = '1234'.indexOf(e.key);
    if (i >= 0 && e.key.length === 1) {
      custom.value = '';
      setBp(PRESETS[i]);
    } else if (e.key === '+' || e.key === '=') {
      stepPeople(1);
    } else if (e.key === '-' || e.key === '_') {
      stepPeople(-1);
    } else if (e.key === 'r' || e.key === 'R') {
      const modes = ['none', 'total', 'each'];
      setRound(modes[(modes.indexOf(state.round) + 1) % modes.length]);
    } else if (e.key === '/') {
      e.preventDefault();
      bill.focus();
      bill.select();
    }
  });

  // ── Start ───────────────────────────────────────────────────────────────
  showCurrency();
  update();
})();
