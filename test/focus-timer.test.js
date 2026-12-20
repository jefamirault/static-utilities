// Run with: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../focus-timer/cycle.js');

test('sanitize falls back to defaults and clamps', () => {
  assert.deepEqual(C.sanitize(null), C.DEFAULTS);
  assert.deepEqual(C.sanitize('junk'), C.DEFAULTS);
  assert.deepEqual(C.sanitize({ work: '50', short: '', long: 'x', every: 99, auto: false }),
    { work: 50, short: 5, long: 15, every: 12, auto: false });
  assert.deepEqual(C.sanitize({ work: 0, short: -3, long: 999, every: 2.6, auto: 'yes' }),
    { work: 1, short: 1, long: 120, every: 3, auto: true });
  assert.equal(C.sanitize({ work: null }).work, 25);
});

test('a long break after every Nth focus phase, short ones otherwise', () => {
  const s = C.sanitize({});
  let state = { phase: 'work', done: 0 };
  const seen = [];
  for (let i = 0; i < 16; i++) {
    state = C.next(state.phase, state.done, s);
    seen.push(state.phase);
  }
  assert.deepEqual(seen.slice(0, 8), ['short', 'work', 'short', 'work', 'short', 'work', 'long', 'work']);
  assert.deepEqual(seen.slice(8), seen.slice(0, 8));
  assert.equal(state.done, 8);
});

test('every = 1 makes every break long; breaks never count as work', () => {
  const s = C.sanitize({ every: 1 });
  assert.deepEqual(C.next('work', 0, s), { phase: 'long', done: 1 });
  assert.deepEqual(C.next('long', 1, s), { phase: 'work', done: 1 });
  assert.deepEqual(C.next('short', 3, s), { phase: 'work', done: 3 });
});

test('durations come from the settings in minutes', () => {
  const s = C.sanitize({ work: 50, short: 10, long: 30 });
  assert.equal(C.durationMs('work', s), 3000000);
  assert.equal(C.durationMs('short', s), 600000);
  assert.equal(C.durationMs('long', s), 1800000);
});

test('dots fill with finished focus phases and stay full through the long break', () => {
  assert.deepEqual(C.dots('work', 0, 4), [false, false, false, false]);
  assert.deepEqual(C.dots('short', 1, 4), [true, false, false, false]);
  assert.deepEqual(C.dots('work', 3, 4), [true, true, true, false]);
  assert.deepEqual(C.dots('long', 4, 4), [true, true, true, true]);
  assert.deepEqual(C.dots('work', 4, 4), [false, false, false, false]);
  assert.deepEqual(C.dots('long', 0, 4), [false, false, false, false]);
});

test('progress text names the next session during a break, never "4 of 4" at the start', () => {
  assert.equal(C.progressText('work', 0, 4), 'Session 1 of 4');
  assert.equal(C.progressText('work', 5, 4), 'Session 2 of 4 · 5 done');
  assert.equal(C.progressText('short', 1, 4), 'Break · session 2 of 4 next · 1 done');
  // A break picked by hand before any focus session (review item 7).
  assert.equal(C.progressText('short', 0, 4), 'Break · session 1 of 4 next');
  assert.equal(C.progressText('long', 0, 4), 'Break · session 1 of 4 next');
  assert.equal(C.progressText('long', 4, 4), 'Set complete · 4 focus sessions done');
  assert.equal(C.progressText('long', 1, 1), 'Set complete · 1 focus session done');
  assert.equal(C.progressText('long', 2, 4), 'Break · session 3 of 4 next · 2 done');
});
