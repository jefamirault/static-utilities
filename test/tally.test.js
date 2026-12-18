// Run with: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../tally/counters.js');

const values = (s) => s.counters.map((c) => c.value);
const names = (s) => s.counters.map((c) => c.name);

test('starts with two counters at zero', () => {
  const s = T.initial();
  assert.deepEqual(names(s), ['Counter 1', 'Counter 2']);
  assert.deepEqual(values(s), [0, 0]);
  assert.equal(s.step, 1);
  assert.equal(s.scoreboard, false);
});

test('bump by any step, never past the limits, without touching the old state', () => {
  const s0 = T.initial();
  const s1 = T.bump(T.bump(s0, 1, 5), 2, -3);
  assert.deepEqual(values(s1), [5, -3]);
  assert.deepEqual(values(s0), [0, 0]);
  assert.equal(T.bump(s1, 1, T.MAX_VALUE * 2).counters[0].value, T.MAX_VALUE);
  assert.equal(T.bump(s1, 1, -T.MAX_VALUE * 2).counters[0].value, -T.MAX_VALUE);
  assert.deepEqual(values(T.bump(s1, 99, 1)), [5, -3]); // unknown id: no change
});

test('add gives the lowest free default name and a fresh id', () => {
  let s = T.initial();
  s = T.remove(s, 1);
  s = T.add(s);
  assert.deepEqual(names(s), ['Counter 2', 'Counter 1']);
  assert.equal(s.counters[1].id, 3);
  s = T.add(s, '  Team   Blue  ');
  assert.equal(s.counters[2].name, 'Team Blue');
  assert.equal(s.nextId, 5);
  for (let i = 0; i < 40; i++) s = T.add(s);
  assert.equal(s.counters.length, T.MAX_COUNTERS);
});

test('rename trims, caps the length and refuses blanks', () => {
  let s = T.rename(T.initial(), 1, 'Alice');
  assert.equal(s.counters[0].name, 'Alice');
  s = T.rename(s, 1, '   ');
  assert.equal(s.counters[0].name, 'Counter 1');
  s = T.rename(s, 2, 'x'.repeat(100));
  assert.equal(s.counters[1].name.length, T.MAX_NAME);
});

test('remove and reset all', () => {
  let s = T.bump(T.bump(T.initial(), 1, 4), 2, 7);
  assert.deepEqual(names(T.remove(s, 1)), ['Counter 2']);
  assert.deepEqual(values(T.resetAll(s)), [0, 0]);
  assert.deepEqual(names(T.resetAll(s)), names(s));
});

test('step parsing', () => {
  assert.equal(T.parseStep('5'), 5);
  assert.equal(T.parseStep('2.9'), 2);
  assert.equal(T.parseStep('0'), 1);
  assert.equal(T.parseStep('-4'), 1);
  assert.equal(T.parseStep(''), 1);
  assert.equal(T.parseStep('abc'), 1);
  assert.equal(T.parseStep('5000'), T.MAX_STEP);
  assert.equal(T.setStep(T.initial(), '10').step, 10);
});

test('standings: highest first, stable ties, leaders only when someone is ahead', () => {
  let s = T.add(T.initial());
  assert.deepEqual(T.standings(s.counters).leaders, []);
  s = T.bump(T.bump(s, 2, 3), 3, 3);
  const st = T.standings(s.counters);
  assert.deepEqual(st.order.map((c) => c.id), [2, 3, 1]);
  assert.deepEqual(st.leaders, [2, 3]);
  s = T.bump(s, 1, 10);
  assert.deepEqual(T.standings(s.counters).leaders, [1]);
  assert.deepEqual(T.standings([{ id: 1, name: 'a', value: 5 }]).leaders, []);
  // Negative scores: the least negative leads.
  assert.deepEqual(T.standings([{ id: 1, name: 'a', value: -5 }, { id: 2, name: 'b', value: -2 }]).leaders, [2]);
});

test('sanitize repairs whatever is in storage', () => {
  assert.deepEqual(T.sanitize(null), T.initial());
  assert.deepEqual(T.sanitize({ counters: 'x' }), T.initial());
  const s = T.sanitize({
    counters: [
      { id: 4, name: ' Ann ', value: '12' },
      { id: 4, name: 'dupe', value: 1 },
      { id: -1, name: 'bad id', value: 1 },
      null,
      { id: 9, name: '', value: 'NaN' },
      { id: 10, name: 'huge', value: 1e20 }
    ],
    step: 'nope', scoreboard: 'yes', nextId: 2
  });
  assert.deepEqual(s.counters, [
    { id: 4, name: 'Ann', value: 12 },
    { id: 9, name: 'Counter 1', value: 0 },
    { id: 10, name: 'huge', value: T.MAX_VALUE }
  ]);
  assert.equal(s.step, 1);
  assert.equal(s.scoreboard, false);
  assert.equal(s.nextId, 11);
  // An empty list is kept: the visitor removed everything.
  assert.deepEqual(T.sanitize({ counters: [] }).counters, []);
  // Round-trips through JSON.
  const t = T.bump(T.add(T.initial(), 'Bo'), 3, 2);
  assert.deepEqual(T.sanitize(JSON.parse(JSON.stringify(t))), t);
});
