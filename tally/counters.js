// Tally counter rules with no DOM, so test/tally.test.js can require() them.
// In the browser they're window.Tally.
//
// The state is { counters: [{ id, name, value }], step, scoreboard, nextId }.
// Every function returns a new state and leaves the old one alone, so the
// page can keep the previous state around for Undo.
(function (root) {
  const MAX_COUNTERS = 24;
  const MAX_VALUE = 999999999;
  const MAX_STEP = 1000;
  const MAX_NAME = 40;

  function clampValue(n) {
    return Math.max(-MAX_VALUE, Math.min(MAX_VALUE, n));
  }

  // A step from a form field: a whole number from 1 to 1000, else 1.
  function parseStep(v) {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n >= 1 ? Math.min(MAX_STEP, n) : 1;
  }

  // "Counter 3": the lowest number no counter is already called.
  function defaultName(counters) {
    const taken = {};
    counters.forEach(function (c) { taken[c.name] = true; });
    let n = 1;
    while (taken['Counter ' + n]) n++;
    return 'Counter ' + n;
  }

  function cleanName(name) {
    return String(name === undefined || name === null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  }

  function initial() {
    return { counters: [{ id: 1, name: 'Counter 1', value: 0 }, { id: 2, name: 'Counter 2', value: 0 }],
             step: 1, scoreboard: false, nextId: 3 };
  }

  // Anything from storage → a valid state (or the starting one).
  function sanitize(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.counters)) return initial();
    const seen = {};
    const counters = [];
    raw.counters.forEach(function (c) {
      if (!c || typeof c !== 'object' || counters.length >= MAX_COUNTERS) return;
      const id = Math.floor(Number(c.id));
      if (!(id > 0) || seen[id]) return;
      seen[id] = true;
      const value = Math.round(Number(c.value));
      counters.push({ id: id, name: cleanName(c.name) || defaultName(counters),
                      value: Number.isFinite(value) ? clampValue(value) : 0 });
    });
    const maxId = counters.reduce(function (m, c) { return Math.max(m, c.id); }, 0);
    const nextId = Math.floor(Number(raw.nextId));
    return { counters: counters, step: parseStep(raw.step), scoreboard: raw.scoreboard === true,
             nextId: nextId > maxId ? nextId : maxId + 1 };
  }

  function withCounters(state, counters) {
    return { counters: counters, step: state.step, scoreboard: state.scoreboard, nextId: state.nextId };
  }

  function add(state, name) {
    if (state.counters.length >= MAX_COUNTERS) return state;
    const c = { id: state.nextId, name: cleanName(name) || defaultName(state.counters), value: 0 };
    const next = withCounters(state, state.counters.concat([c]));
    next.nextId = state.nextId + 1;
    return next;
  }

  function bump(state, id, delta) {
    return withCounters(state, state.counters.map(function (c) {
      return c.id === id ? { id: c.id, name: c.name, value: clampValue(c.value + delta) } : c;
    }));
  }

  // A blank name gets a default one rather than an empty card.
  function rename(state, id, name) {
    const others = state.counters.filter(function (c) { return c.id !== id; });
    const clean = cleanName(name) || defaultName(others);
    return withCounters(state, state.counters.map(function (c) {
      return c.id === id ? { id: c.id, name: clean, value: c.value } : c;
    }));
  }

  function remove(state, id) {
    return withCounters(state, state.counters.filter(function (c) { return c.id !== id; }));
  }

  function resetAll(state) {
    return withCounters(state, state.counters.map(function (c) {
      return { id: c.id, name: c.name, value: 0 };
    }));
  }

  function setStep(state, v) {
    const next = withCounters(state, state.counters);
    next.step = parseStep(v);
    return next;
  }

  function setScoreboard(state, on) {
    const next = withCounters(state, state.counters);
    next.scoreboard = !!on;
    return next;
  }

  // Scoreboard order: highest first, ties keep the order they were added in.
  // Leaders are the counters with the top score, but only when the scores
  // aren't all the same (nobody leads a 0–0).
  function standings(counters) {
    const order = counters.map(function (c, i) { return { c: c, i: i }; })
      .sort(function (a, b) { return b.c.value - a.c.value || a.i - b.i; })
      .map(function (x) { return x.c; });
    const values = counters.map(function (c) { return c.value; });
    const top = Math.max.apply(null, values);
    const allSame = values.every(function (v) { return v === values[0]; });
    const leaders = counters.length > 1 && !allSame
      ? counters.filter(function (c) { return c.value === top; }).map(function (c) { return c.id; })
      : [];
    return { order: order, leaders: leaders };
  }

  const api = { MAX_COUNTERS: MAX_COUNTERS, MAX_VALUE: MAX_VALUE, MAX_STEP: MAX_STEP, MAX_NAME: MAX_NAME,
                parseStep: parseStep, defaultName: defaultName, initial: initial, sanitize: sanitize,
                add: add, bump: bump, rename: rename, remove: remove, resetAll: resetAll,
                setStep: setStep, setScoreboard: setScoreboard, standings: standings };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Tally = api;
})(this);
