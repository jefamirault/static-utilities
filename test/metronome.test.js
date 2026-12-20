// Run with: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../metronome/tempo.js');

const close = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

test('clamping and sanitizing settings', () => {
  assert.equal(T.clampBpm(10), 30);
  assert.equal(T.clampBpm(999), 300);
  assert.equal(T.clampBpm('96.6'), 97);
  assert.equal(T.clampBpm('', 88), 88);
  assert.equal(T.clampBpm('abc'), 120);
  assert.equal(T.clampBeats(0), 1);
  assert.equal(T.clampBeats(20), 12);
  assert.deepEqual(T.sanitize(null), { bpm: 120, beats: 4, subdiv: 'none' });
  assert.deepEqual(T.sanitize({ bpm: 72, beats: 3, subdiv: 'triplets' }), { bpm: 72, beats: 3, subdiv: 'triplets' });
  assert.deepEqual(T.sanitize({ bpm: 'x', beats: 'y', subdiv: 'toString' }), { bpm: 120, beats: 4, subdiv: 'none' });
});

test('tempo markings', () => {
  assert.equal(T.marking(30), 'Grave');
  assert.equal(T.marking(60), 'Larghetto');
  assert.equal(T.marking(120), 'Allegro');
  assert.equal(T.marking(300), 'Prestissimo');
});

test('tap tempo averages steady taps', () => {
  let taps = [];
  for (let i = 0; i < 5; i++) taps = T.addTap(taps, 1000 + i * 500);
  assert.equal(taps.length, 5);
  assert.equal(T.tapBpm(taps), 120);
  assert.equal(T.tapBpm([1000]), null);
  assert.equal(T.tapBpm([]), null);
});

test('one sloppy tap barely moves the average', () => {
  const taps = [0, 500, 1040, 1500, 2000]; // the third tap 40 ms late
  assert.equal(T.tapBpm(taps), 120);
});

test('a pause of over 2 s starts a new tap sequence', () => {
  let taps = T.addTap(T.addTap([], 0), 600);
  taps = T.addTap(taps, 600 + T.TAP_RESET_MS + 1);
  assert.deepEqual(taps, [2601]);
  assert.equal(T.tapBpm(taps), null);
  // Exactly 2 s still counts (30 BPM is in range).
  assert.equal(T.tapBpm(T.addTap([0], 2000)), 30);
});

test('only the last taps count, so the tempo follows a change', () => {
  let taps = [];
  let t = 0;
  for (let i = 0; i < 10; i++) taps = T.addTap(taps, (t += 1000)); // 60 BPM
  for (let i = 0; i < T.MAX_TAPS; i++) taps = T.addTap(taps, (t += 400)); // 150 BPM
  assert.equal(taps.length, T.MAX_TAPS);
  assert.equal(T.tapBpm(taps), 150);
});

test('taps out of range are clamped; non-increasing times restart', () => {
  assert.equal(T.tapBpm([0, 100, 200]), 300);
  assert.deepEqual(T.addTap([500], 500), [500]);
  assert.deepEqual(T.addTap([500], 400), [400]);
});

test('tick lengths per subdivision', () => {
  assert.equal(T.tickSeconds(120, 'none'), 0.5);
  assert.equal(T.tickSeconds(120, 'eighths'), 0.25);
  assert.ok(close(T.tickSeconds(120, 'triplets'), 1 / 6));
  assert.equal(T.tickSeconds(60, 'sixteenths'), 0.25);
});

test('plan schedules evenly spaced clicks with the accent on beat 1', () => {
  const settings = { bpm: 120, beats: 3, subdiv: 'none' };
  const r = T.plan(T.startState(10), 10, 12.01, settings);
  assert.deepEqual(r.ticks.map((k) => k.time), [10, 10.5, 11, 11.5, 12]);
  assert.deepEqual(r.ticks.map((k) => k.kind), ['accent', 'beat', 'beat', 'accent', 'beat']);
  assert.deepEqual(r.state, { nextTime: 12.5, beat: 2, sub: 0 });
});

test('plan in 25 ms steps never repeats or skips a click', () => {
  const settings = { bpm: 137, beats: 4, subdiv: 'triplets' };
  let state = T.startState(0);
  const times = [];
  for (let now = 0; now < 30; now += 0.025) {
    const r = T.plan(state, now, now + 0.1, settings);
    state = r.state;
    r.ticks.forEach((k) => times.push(k));
  }
  const dur = T.tickSeconds(137, 'triplets');
  times.forEach((k, i) => {
    assert.ok(close(k.time, i * dur, 1e-6), `click ${i} at ${k.time}`);
    assert.equal(k.sub, i % 3);
    assert.equal(k.beat, Math.floor(i / 3) % 4);
    assert.equal(k.kind, i % 12 === 0 ? 'accent' : i % 3 === 0 ? 'beat' : 'sub');
  });
});

test('a tempo change applies from the next click', () => {
  let r = T.plan(T.startState(0), 0, 1.01, { bpm: 60, beats: 4, subdiv: 'none' });
  assert.deepEqual(r.ticks.map((k) => k.time), [0, 1]);
  r = T.plan(r.state, 1.01, 3.01, { bpm: 120, beats: 4, subdiv: 'none' });
  assert.deepEqual(r.ticks.map((k) => k.time), [2, 2.5, 3]);
});

test('fewer beats or subdivisions than the position points at', () => {
  let r = T.plan({ nextTime: 0, beat: 5, sub: 0 }, 0, 0.01, { bpm: 60, beats: 3, subdiv: 'none' });
  assert.equal(r.ticks[0].kind, 'accent');
  r = T.plan({ nextTime: 0, beat: 1, sub: 3 }, 0, 0.01, { bpm: 60, beats: 4, subdiv: 'eighths' });
  assert.deepEqual([r.ticks[0].beat, r.ticks[0].sub], [2, 0]);
});

test('missed clicks are dropped, not burst, and the bar stays in time', () => {
  const settings = { bpm: 120, beats: 4, subdiv: 'none' };
  // Asleep for 10.2 s: 20 clicks are gone; the next one is beat 21 = bar beat 1 (0-based).
  const r = T.plan(T.startState(0), 10.2, 10.3, settings);
  assert.deepEqual(r.ticks, []);
  assert.deepEqual(r.state, { nextTime: 10.5, beat: 1, sub: 0 });
  // An hour-long gap is skipped in one step.
  const h = T.plan(T.startState(0), 3600.1, 3600.2, settings);
  assert.ok(close(h.state.nextTime, 3600.5));
  assert.equal(h.state.beat, 1);
});

test('one beat per bar has no accent', () => {
  const r = T.plan(T.startState(0), 0, 2.01, { bpm: 60, beats: 1, subdiv: 'none' });
  assert.deepEqual(r.ticks.map((k) => k.kind), ['beat', 'beat', 'beat']);
});
