// Run with: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../picker/pick.js');

function seq(values) {
  let i = 0;
  return function () {
    if (i >= values.length) throw new Error('ran out of values');
    return values[i++];
  };
}
const MAX = 0xFFFFFFFF;
const names = (n) => Array.from({ length: n }, (_, i) => 'p' + i);

test('randomBelow rejects the biased tail', () => {
  // 2^32 mod 5 = 1: only the top value is redrawn.
  assert.equal(P.randomBelow(5, seq([MAX, 7])), 2);
  assert.equal(P.randomBelow(5, seq([MAX - 1])), (MAX - 1) % 5);
  assert.throws(() => P.randomBelow(0, seq([0])), RangeError);
});

test('parseList trims, skips blanks, caps size', () => {
  assert.deepEqual(P.parseList('  Ann \n\nBo\r\n  \n Cy'), ['Ann', 'Bo', 'Cy']);
  assert.deepEqual(P.parseList(''), []);
  assert.deepEqual(P.parseList(null), []);
  assert.deepEqual(P.parseList('a\na'), ['a', 'a'], 'duplicates kept');
  assert.equal(P.parseList(names(1500).join('\n')).length, P.MAX_ITEMS);
  assert.equal(P.parseList('x'.repeat(500))[0].length, P.MAX_LENGTH);
});

test('shuffle is a permutation and leaves the input alone', () => {
  const list = names(30);
  const copy = list.slice();
  for (let k = 0; k < 100; k++) {
    const s = P.shuffle(list);
    assert.deepEqual(s.slice().sort(), copy.slice().sort());
  }
  assert.deepEqual(list, copy);
  assert.deepEqual(P.shuffle([]), []);
  assert.deepEqual(P.shuffle(['a']), ['a']);
});

test('shuffle follows Fisher–Yates on known draws', () => {
  // i = 2: j = 0 → swap a,c → c b a; i = 1: j = 1 → no swap.
  assert.deepEqual(P.shuffle(['a', 'b', 'c'], seq([0, 1])), ['c', 'b', 'a']);
});

test('all 6 orders of 3 are about equally likely', () => {
  const counts = {};
  const n = 60000;
  for (let i = 0; i < n; i++) {
    const key = P.shuffle(['a', 'b', 'c']).join('');
    counts[key] = (counts[key] || 0) + 1;
  }
  assert.equal(Object.keys(counts).length, 6);
  const e = n / 6;
  const chi = Object.values(counts).reduce((s, c) => s + (c - e) ** 2 / e, 0);
  assert.ok(chi < 20.52, `chi-square ${chi.toFixed(2)} (5 df, 0.1%): ${JSON.stringify(counts)}`);
});

test('pickIndices: distinct, in range, clamped count', () => {
  for (let k = 0; k < 200; k++) {
    const idx = P.pickIndices(10, 4);
    assert.equal(idx.length, 4);
    assert.equal(new Set(idx).size, 4);
    assert.ok(idx.every((i) => Number.isInteger(i) && i >= 0 && i < 10));
  }
  assert.equal(P.pickIndices(10, 50).length, 10);
  assert.equal(P.pickIndices(10, 0).length, 1);
  assert.equal(P.pickIndices(10, 'x').length, 1);
  assert.deepEqual(P.pickIndices(0, 3), []);
  assert.deepEqual(P.pickIndices(3, 3).sort(), [0, 1, 2]);
});

test('every item is equally likely to be picked', () => {
  const counts = new Array(5).fill(0);
  const n = 50000;
  for (let i = 0; i < n; i++) counts[P.pickIndices(5, 1)[0]]++;
  const e = n / 5;
  const chi = counts.reduce((s, c) => s + (c - e) ** 2 / e, 0);
  assert.ok(chi < 18.47, `chi-square ${chi.toFixed(2)} (4 df, 0.1%): ${counts}`);
});

test('teamCount by number of teams or by size', () => {
  assert.equal(P.teamCount(10, { teams: 3 }), 3);
  assert.equal(P.teamCount(10, { teams: 30 }), 10);
  assert.equal(P.teamCount(10, { teams: 0 }), 1);
  assert.equal(P.teamCount(10, { size: 3 }), 4);
  assert.equal(P.teamCount(10, { size: 5 }), 2);
  assert.equal(P.teamCount(10, { size: 10 }), 1);
  assert.equal(P.teamCount(10, { size: 99 }), 1);
  assert.equal(P.teamCount(10, { size: 0 }), 10);
  assert.equal(P.teamCount(0, { teams: 3 }), 0);
});

test('teams: everyone once, sizes differ by at most one, size limit kept', () => {
  for (let n = 1; n <= 40; n++) {
    const list = names(n);
    for (const how of [{ teams: 1 }, { teams: 2 }, { teams: 3 }, { teams: 7 }, { size: 2 }, { size: 3 }, { size: 4 }, { size: 6 }]) {
      const t = P.teams(list, how);
      assert.equal(t.length, P.teamCount(n, how));
      const flat = t.flat();
      assert.equal(flat.length, n, `${n} ${JSON.stringify(how)}`);
      assert.deepEqual(flat.slice().sort(), list.slice().sort());
      const sizes = t.map((team) => team.length);
      assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `${n} ${JSON.stringify(how)}: ${sizes}`);
      assert.ok(sizes.every((s) => s > 0));
      if (how.size) assert.ok(sizes.every((s) => s <= how.size), `${n} ${JSON.stringify(how)}: ${sizes}`);
    }
  }
  // 10 people in teams of 3: 4 teams of 3, 3, 2, 2, not 3, 3, 3, 1.
  assert.deepEqual(P.teams(names(10), { size: 3 }).map((t) => t.length), [3, 3, 2, 2]);
});

test('without removes positions, not equal values', () => {
  assert.deepEqual(P.without(['a', 'b', 'a', 'c'], [2]), ['a', 'b', 'c']);
  assert.deepEqual(P.without(['a', 'b'], []), ['a', 'b']);
  assert.deepEqual(P.without(['a', 'b'], [0, 1]), []);
});
