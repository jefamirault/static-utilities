// Run with: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../shared/time.js');

test('stopwatch format rounds down and adds hours only when needed', () => {
  assert.equal(T.stopwatch(0), '00:00.00');
  assert.equal(T.stopwatch(9.99), '00:00.00');
  assert.equal(T.stopwatch(1239), '00:01.23');
  assert.equal(T.stopwatch(59999), '00:59.99');
  assert.equal(T.stopwatch(60000), '01:00.00');
  assert.equal(T.stopwatch(3599999), '59:59.99');
  assert.equal(T.stopwatch(3600000), '1:00:00.00');
  assert.equal(T.stopwatch(36 * 3600000 + 5000), '36:00:05.00');
  assert.equal(T.stopwatch(-5), '00:00.00');
});

test('countdown format rounds up so 00:00 means done', () => {
  assert.equal(T.countdown(0), '00:00');
  assert.equal(T.countdown(1), '00:01');
  assert.equal(T.countdown(1000), '00:01');
  assert.equal(T.countdown(1001), '00:02');
  assert.equal(T.countdown(300000), '05:00');
  assert.equal(T.countdown(299001), '05:00');
  assert.equal(T.countdown(3600000), '1:00:00');
  assert.equal(T.countdown(-100), '00:00');
});

test('fieldsToMs tolerates blanks, junk, overflow and negatives', () => {
  assert.equal(T.fieldsToMs('', '5', ''), 300000);
  assert.equal(T.fieldsToMs('1', '0', '0'), 3600000);
  assert.equal(T.fieldsToMs('', '', '90'), 90000);
  assert.equal(T.fieldsToMs('x', '-3', '2.7'), 2000);
  assert.equal(T.fieldsToMs('', '', ''), 0);
  assert.equal(T.fieldsToMs('500', '0', '0'), T.MAX_MS);
});

test('msToFields round-trips with fieldsToMs', () => {
  assert.deepEqual(T.msToFields(5400000 + 7000), { h: 1, m: 30, s: 7 });
  for (const ms of [0, 1000, 59000, 61000, 3600000, 3723000]) {
    const f = T.msToFields(ms);
    assert.equal(T.fieldsToMs(f.h, f.m, f.s), ms);
  }
});

test('lapExtremes marks fastest and slowest only when they differ', () => {
  assert.deepEqual(T.lapExtremes([]), { fastest: null, slowest: null });
  assert.deepEqual(T.lapExtremes([500]), { fastest: null, slowest: null });
  assert.deepEqual(T.lapExtremes([500, 500]), { fastest: null, slowest: null });
  assert.deepEqual(T.lapExtremes([500, 400, 600, 400]), { fastest: 1, slowest: 2 });
  // 1231 and 1239 both read 00:01.23: not fastest and slowest.
  assert.deepEqual(T.lapExtremes([1231, 1239]), { fastest: null, slowest: null });
  assert.deepEqual(T.lapExtremes([1231, 1239, 1300]), { fastest: 0, slowest: 2 });
});
