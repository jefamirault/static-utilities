// Tally counter / scoreboard. The rules are in counters.js; this file keeps
// one state object, saves it on every change and draws it.
//
// Cards are keyed by counter id and updated in place, not rebuilt, so a
// focused button or name field keeps focus while the numbers change (and
// when scoreboard mode reorders the cards, focus is put back where it was).
// Keys 1–9 always mean the counters in the order they were added, which is
// what the small number on each card shows, even when the scoreboard sorts
// them by score. They are matched by e.code (Digit1…), so Shift+1 works on
// any keyboard layout.
//
// Undo covers the two destructive actions, removing a counter and resetting
// all of them. It restores the state from just before, so any other change
// closes the offer rather than being silently undone with it.
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const KEY = 'tally:state';
  const UNDO_MS = 8000;

  let state = Tally.initial();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw !== null) state = Tally.sanitize(JSON.parse(raw));
  } catch (e) {}

  const list = $('counters');
  const empty = $('empty');
  const stepInput = $('step');
  const addBtn = $('add');
  const boardBtn = $('scoreboard');
  const resetBtn = $('reset');
  const undoBar = $('undo-bar');
  const undoText = $('undo-text');
  const status = $('status');
  const cards = new Map();

  let undo = null;
  let undoTimer = 0;

  // Every change closes the Undo offer: Undo restores a whole earlier state,
  // so it would silently revert a rename, step or view change made since.
  function commit(next) {
    state = next;
    clearUndo();
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
    render();
  }

  // ── Undo ────────────────────────────────────────────────────────────────
  function offerUndo(previous, text) {
    undo = previous;
    undoText.textContent = text;
    undoBar.hidden = false;
    status.textContent = text + ' Undo is available.';
    clearTimeout(undoTimer);
    undoTimer = setTimeout(clearUndo, UNDO_MS);
  }

  function clearUndo() {
    undo = null;
    undoBar.hidden = true;
    clearTimeout(undoTimer);
  }

  function doUndo() {
    if (!undo) return;
    const previous = undo;
    clearUndo();
    commit(previous);
    status.textContent = 'Undone.';
  }

  // ── Cards ───────────────────────────────────────────────────────────────
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function counterById(id) {
    return state.counters.find(function (c) { return c.id === id; });
  }

  function bump(id, sign) {
    const c = counterById(id);
    if (!c) return;
    commit(Tally.bump(state, id, sign * state.step));
    const now = counterById(id);
    status.textContent = now.name + ': ' + now.value;
    const card = cards.get(id);
    if (card) {
      card.value.classList.remove('is-bumped');
      void card.value.offsetWidth; // restart the pulse
      card.value.classList.add('is-bumped');
    }
  }

  function makeCard(c) {
    const li = el('li', 'counter');
    li.dataset.id = String(c.id);

    const head = el('div', 'counter-head');
    const key = el('span', 'counter-key');
    key.setAttribute('aria-hidden', 'true');
    const name = el('input', 'counter-name');
    name.type = 'text';
    name.maxLength = Tally.MAX_NAME;
    name.autocomplete = 'off';
    name.spellcheck = false;
    name.addEventListener('input', function () {
      // Saved as typed; a blank field gets its default name back on leaving.
      if (name.value.trim()) commit(Tally.rename(state, c.id, name.value));
    });
    name.addEventListener('change', function () {
      commit(Tally.rename(state, c.id, name.value));
      name.value = counterById(c.id).name;
    });
    name.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === 'Escape') name.blur();
    });
    const remove = el('button', 'counter-remove', '\u00d7');
    remove.type = 'button';
    remove.addEventListener('click', function () {
      const gone = counterById(c.id);
      const previous = state;
      // Where the card is on screen (the scoreboard may have reordered it).
      const index = Array.prototype.indexOf.call(list.children, li);
      commit(Tally.remove(state, c.id));
      offerUndo(previous, 'Removed ' + gone.name + '.');
      // Keep focus nearby: the next card's remove button, or Add.
      const next = list.querySelectorAll('.counter-remove');
      (next[Math.min(index, next.length - 1)] || addBtn).focus();
    });
    head.append(key, name, remove);

    const value = el('div', 'counter-value');
    value.setAttribute('aria-hidden', 'true');
    const lead = el('span', 'counter-lead', 'Leader');

    const buttons = el('div', 'counter-buttons');
    const minus = el('button', 'btn counter-minus');
    minus.type = 'button';
    minus.addEventListener('click', function () { bump(c.id, -1); });
    const plus = el('button', 'btn btn--primary counter-plus');
    plus.type = 'button';
    plus.addEventListener('click', function () { bump(c.id, 1); });
    buttons.append(minus, plus);

    li.append(head, lead, value, buttons);
    return { li: li, key: key, name: name, remove: remove, value: value, minus: minus, plus: plus };
  }

  function render() {
    const focused = document.activeElement;
    const ids = {};
    state.counters.forEach(function (c) { ids[c.id] = true; });
    cards.forEach(function (card, id) {
      if (!ids[id]) { card.li.remove(); cards.delete(id); }
    });

    const st = Tally.standings(state.counters);
    const order = state.scoreboard ? st.order : state.counters;
    const stepText = String(state.step);

    state.counters.forEach(function (c, i) {
      let card = cards.get(c.id);
      if (!card) { card = makeCard(c); cards.set(c.id, card); }
      const n = i + 1;
      card.key.textContent = n <= 9 ? String(n) : '';
      if (document.activeElement !== card.name) card.name.value = c.name;
      card.name.setAttribute('aria-label', 'Name of counter ' + n);
      card.value.textContent = String(c.value);
      card.value.classList.toggle('is-long', String(c.value).length > 5);
      card.minus.textContent = '\u2212' + stepText;
      card.plus.textContent = '+' + stepText;
      card.minus.setAttribute('aria-label', 'Take ' + stepText + ' from ' + c.name + ', now ' + c.value);
      card.plus.setAttribute('aria-label', 'Add ' + stepText + ' to ' + c.name + ', now ' + c.value);
      card.remove.setAttribute('aria-label', 'Remove ' + c.name);
      const leader = state.scoreboard && st.leaders.indexOf(c.id) !== -1;
      card.li.classList.toggle('is-leader', leader);
    });

    // Put the cards in order, moving only what is out of place.
    order.forEach(function (c, i) {
      const li = cards.get(c.id).li;
      if (list.children[i] !== li) list.insertBefore(li, list.children[i] || null);
    });
    if (focused && focused !== document.activeElement && focused.isConnected) focused.focus();

    list.classList.toggle('is-scoreboard', state.scoreboard);
    empty.hidden = state.counters.length > 0;
    boardBtn.setAttribute('aria-pressed', String(state.scoreboard));
    addBtn.disabled = state.counters.length >= Tally.MAX_COUNTERS;
    resetBtn.disabled = !state.counters.some(function (c) { return c.value !== 0; });
    if (document.activeElement !== stepInput) stepInput.value = stepText;
  }

  // ── Toolbar ─────────────────────────────────────────────────────────────
  function addCounter() {
    if (state.counters.length >= Tally.MAX_COUNTERS) return;
    commit(Tally.add(state));
    const card = cards.get(state.counters[state.counters.length - 1].id);
    card.name.focus();
    card.name.select();
  }

  addBtn.addEventListener('click', addCounter);
  stepInput.addEventListener('input', function () {
    if (stepInput.value !== '') commit(Tally.setStep(state, stepInput.value));
  });
  stepInput.addEventListener('change', function () {
    commit(Tally.setStep(state, stepInput.value));
    stepInput.value = String(state.step);
  });
  stepInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') stepInput.blur();
  });
  boardBtn.addEventListener('click', function () {
    commit(Tally.setScoreboard(state, !state.scoreboard));
  });
  resetBtn.addEventListener('click', function () {
    const previous = state;
    commit(Tally.resetAll(state));
    offerUndo(previous, 'All counters reset to 0.');
  });
  $('undo').addEventListener('click', doUndo);

  // ── Keyboard ────────────────────────────────────────────────────────────
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest('input, select, textarea')) return;
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (digit) {
      const c = state.counters[Number(digit[1]) - 1];
      if (!c) return;
      e.preventDefault();
      bump(c.id, e.shiftKey ? -1 : 1);
      return;
    }
    if (e.repeat || e.shiftKey) return;
    const key = e.key.toLowerCase();
    if (key === 'a') { e.preventDefault(); addCounter(); }
    else if (key === 'u') doUndo();
  });

  render();
})();
