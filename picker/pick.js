// Random picking, shuffling and team splitting with no DOM, so test/ can
// require() it. In the browser it's window.Picker.
//
// Everything is built on one Fisher–Yates shuffle driven by
// crypto.getRandomValues, with rejection sampling (randomBelow) so every
// order is exactly as likely. Picking N is the first N of a shuffle; teams
// deal a shuffled list round-robin, so team sizes never differ by more than
// one.
(function (root) {
  const TWO_32 = 4294967296;
  const MAX_ITEMS = 1000;
  const MAX_LENGTH = 200;

  function cryptoU32() {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0];
  }

  // A uniform integer in [0, n): values from the top of the 32-bit range
  // that would make small results more likely are redrawn.
  function randomBelow(n, u32) {
    if (!Number.isInteger(n) || n < 1 || n > TWO_32) throw new RangeError('n must be an integer from 1 to 2^32');
    const next = u32 || cryptoU32;
    const limit = TWO_32 - (TWO_32 % n);
    for (;;) {
      const x = next();
      if (x < limit) return x % n;
    }
  }

  // One item per line, trimmed; blank lines skipped. At most 1000 items of
  // 200 characters, so a stray paste can't bog the page down.
  function parseList(text) {
    return String(text == null ? '' : text).split(/\r?\n/)
      .map(function (line) { return line.trim().slice(0, MAX_LENGTH); })
      .filter(function (line) { return line.length > 0; })
      .slice(0, MAX_ITEMS);
  }

  // A shuffled copy (Fisher–Yates: each position swaps with a uniformly
  // chosen one at or before it).
  function shuffle(items, u32) {
    const a = items.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = randomBelow(i + 1, u32);
      const tmp = a[i];
      a[i] = a[j];
      a[j] = tmp;
    }
    return a;
  }

  function clampInt(value, min, max) {
    const n = Math.floor(Number(value));
    if (!Number.isFinite(n)) return min;
    return Math.min(max, Math.max(min, n));
  }

  // n distinct positions in [0, length), in the order they were drawn.
  // Positions rather than items, so duplicate lines are told apart when the
  // picked ones are removed.
  function pickIndices(length, n, u32) {
    if (length < 1) return [];
    const count = clampInt(n, 1, length);
    const all = [];
    for (let i = 0; i < length; i++) all.push(i);
    return shuffle(all, u32).slice(0, count);
  }

  // How many teams: { teams: K } asks for K teams, { size: S } for teams of
  // at most S. Never more teams than people, never fewer than one.
  function teamCount(length, how) {
    if (length < 1) return 0;
    if (how && how.size !== undefined) return clampInt(Math.ceil(length / clampInt(how.size, 1, length)), 1, length);
    return clampInt(how && how.teams, 1, length);
  }

  // Split into teams of balanced sizes: shuffle, then deal like cards.
  function teams(items, how, u32) {
    const k = teamCount(items.length, how);
    const out = [];
    for (let i = 0; i < k; i++) out.push([]);
    shuffle(items, u32).forEach(function (item, i) { out[i % k].push(item); });
    return out;
  }

  function without(items, indices) {
    const drop = new Set(indices);
    return items.filter(function (item, i) { return !drop.has(i); });
  }

  const api = {
    MAX_ITEMS: MAX_ITEMS,
    MAX_LENGTH: MAX_LENGTH,
    randomBelow: randomBelow,
    parseList: parseList,
    shuffle: shuffle,
    pickIndices: pickIndices,
    teamCount: teamCount,
    teams: teams,
    without: without
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Picker = api;
})(this);
