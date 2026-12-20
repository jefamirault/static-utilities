// Run with: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../units/convert.js');

// Relative tolerance, with an absolute floor for results that should be 0.
function close(actual, expected, rel, msg) {
  rel = rel || 1e-12;
  const ok = Math.abs(actual - expected) <= rel * Math.max(Math.abs(expected), 1e-9);
  assert.ok(ok, (msg || '') + ` expected ${expected}, got ${actual}`);
}

test('every category has unique unit ids and a unit with factor 1 and no offset', () => {
  assert.equal(U.CATEGORIES.length, 10);
  for (const c of U.CATEGORIES) {
    const ids = c.units.map((x) => x.id);
    assert.equal(new Set(ids).size, ids.length, c.id);
    assert.ok(c.units.some((x) => x.factor === 1 && x.offset === 0), c.id + ' base unit');
    for (const x of c.units) assert.ok(x.factor > 0 && Number.isFinite(x.factor), x.id);
  }
});

test('round trips for every unit pair in every category', () => {
  const values = [1, 0.3, 123.456, -7.25, 1e-5, 98765.4321, 1e9];
  let pairs = 0;
  for (const c of U.CATEGORIES) {
    for (const a of c.units) {
      for (const b of c.units) {
        pairs++;
        for (const v of values) {
          const there = U.convert(v, c.id, a.id, b.id);
          const back = U.convert(there, c.id, b.id, a.id);
          // An offset (°C, °F) sets the scale of the rounding error: adding
          // 273.15 to 0.00001 keeps only ~11 of its digits.
          const scale = Math.abs(v) + a.offset + b.offset;
          assert.ok(Math.abs(back - v) <= 1e-12 * scale, `${c.id} ${a.id}→${b.id}→${a.id} of ${v}: got ${back}`);
        }
      }
    }
  }
  assert.ok(pairs > 900);
});

test('going through any third unit agrees with converting directly', () => {
  for (const c of U.CATEGORIES) {
    for (const a of c.units) {
      for (const b of c.units) {
        const direct = U.convert(42.5, c.id, a.id, b.id);
        const via = U.convert(U.convert(42.5, c.id, a.id, c.units[0].id), c.id, c.units[0].id, b.id);
        close(via, direct, 1e-11, `${c.id} ${a.id}→${b.id}:`);
      }
    }
  }
});

test('exact definitions', () => {
  close(U.convert(1, 'length', 'in', 'cm'), 2.54);
  close(U.convert(1, 'length', 'ft', 'm'), 0.3048);
  close(U.convert(1, 'length', 'mi', 'km'), 1.609344);
  close(U.convert(1, 'length', 'nmi', 'm'), 1852);
  close(U.convert(1, 'mass', 'lb', 'kg'), 0.45359237);
  close(U.convert(1, 'mass', 'lb', 'oz'), 16);
  close(U.convert(1, 'mass', 'st', 'lb'), 14);
  close(U.convert(1, 'volume', 'gal', 'l'), 3.785411784);
  close(U.convert(1, 'volume', 'gal', 'in3'), 231);
  close(U.convert(1, 'volume', 'cup', 'floz'), 8);
  close(U.convert(1, 'volume', 'tbsp', 'tsp'), 3);
  close(U.convert(1, 'volume', 'impgal', 'l'), 4.54609);
  close(U.convert(1, 'volume', 'impgal', 'impfloz'), 160);
  close(U.convert(1, 'area', 'ac', 'm2'), 4046.8564224);
  close(U.convert(1, 'area', 'mi2', 'ac'), 640);
  close(U.convert(1, 'area', 'ha', 'm2'), 10000);
  close(U.convert(100, 'speed', 'kmh', 'mps'), 27.77777777777778);
  close(U.convert(60, 'speed', 'mph', 'kmh'), 96.56064);
  close(U.convert(1, 'speed', 'kn', 'kmh'), 1.852);
  close(U.convert(1, 'time', 'd', 's'), 86400);
  close(U.convert(1, 'time', 'yr', 'd'), 365.25);
  close(U.convert(1, 'time', 'wk', 'h'), 168);
  close(U.convert(1, 'pressure', 'atm', 'Pa'), 101325);
  close(U.convert(1, 'pressure', 'atm', 'torr'), 760);
  close(U.convert(1, 'pressure', 'psi', 'Pa'), 6894.757293168361);
  close(U.convert(1, 'pressure', 'inHg', 'mmHg'), 25.4);
  close(U.convert(1, 'pressure', 'bar', 'kPa'), 100);
  close(U.convert(1, 'energy', 'kWh', 'MJ'), 3.6);
  close(U.convert(1, 'energy', 'kcal', 'kJ'), 4.184);
  close(U.convert(1, 'energy', 'BTU', 'J'), 1055.05585262);
  close(U.convert(1, 'energy', 'ftlbf', 'J'), 1.3558179483314004);
});

test('data: decimal and binary prefixes are different units', () => {
  close(U.convert(1, 'data', 'kB', 'B'), 1000);
  close(U.convert(1, 'data', 'KiB', 'B'), 1024);
  close(U.convert(1, 'data', 'GiB', 'MiB'), 1024);
  close(U.convert(1, 'data', 'GiB', 'GB'), 1.073741824);
  close(U.convert(1, 'data', 'TB', 'GiB'), 931.3225746154785);
  close(U.convert(1, 'data', 'B', 'bit'), 8);
  close(U.convert(100, 'data', 'Mbit', 'MB'), 12.5);
});

test('temperature uses offsets', () => {
  close(U.convert(0, 'temperature', 'c', 'f'), 32);
  close(U.convert(100, 'temperature', 'c', 'f'), 212);
  close(U.convert(-40, 'temperature', 'c', 'f'), -40);
  close(U.convert(37, 'temperature', 'c', 'f'), 98.6);
  close(U.convert(0, 'temperature', 'c', 'k'), 273.15);
  close(U.convert(212, 'temperature', 'f', 'c'), 100);
  close(U.convert(-459.67, 'temperature', 'f', 'k'), 0);
  close(U.convert(0, 'temperature', 'k', 'c'), -273.15);
  close(U.convert(491.67, 'temperature', 'r', 'f'), 32);
  close(U.convert(300, 'temperature', 'k', 'r'), 540);
});

test('unknown units throw; lookups return null', () => {
  assert.throws(() => U.convert(1, 'length', 'in', 'kg'));
  assert.equal(U.unit('length', 'parsec'), null);
  assert.equal(U.category('vibes'), null);
  assert.equal(U.unit('mass', 'lb').name, 'pound');
});

test('parseNumber reads what people type', () => {
  const cases = {
    '12': 12, ' 2.54 ': 2.54, '-3': -3, '+4': 4, '.5': 0.5, '5.': 5, '\u22122': -2,
    '1e3': 1000, '1.5E-7': 1.5e-7, '3x10^8': 3e8, '6.02\u00d710^23': 6.02e23,
    '1,000': 1000, '12,345,678': 12345678, '1,000.5': 1000.5, '1.000,5': 1000.5,
    '2,5': 2.5, '0,125': 0.125, '0,001': 0.001, ',123': 0.123, '1234,567': 1234.567, '-1,000': -1000,
    '1.5e\u22127': 1.5e-7, '3\u00d710^\u22128': 3e-8, '\u22121,5': -1.5, '1 000 000': 1e6, "1'000": 1000, '1_000': 1000
  };
  for (const [text, n] of Object.entries(cases)) assert.equal(U.parseNumber(text), n, JSON.stringify(text));
  for (const bad of ['', '  ', 'abc', '1.2.3', '1,2,3', '--1', 'e5', '1e', 'Infinity', 'NaN', '1e999', null, undefined]) {
    assert.equal(U.parseNumber(bad), null, JSON.stringify(bad));
  }
});

test('format: significant digits, no float noise, scientific at the extremes', () => {
  assert.equal(U.format(0.1 + 0.2), '0.3');
  assert.equal(U.format(2.54), '2.54');
  assert.equal(U.format(100), '100');
  assert.equal(U.format(-40), '-40');
  assert.equal(U.format(0), '0');
  assert.equal(U.format(-0), '0');
  assert.equal(U.format(1 / 3), '0.3333333333');
  assert.equal(U.format(2 / 3, 4), '0.6667');
  assert.equal(U.format(27.77777777777778), '27.77777778');
  assert.equal(U.format(1234567890), '1234567890');
  assert.equal(U.format(12345678901), '1.23456789e10');
  assert.equal(U.format(9999999999.9), '1e10');
  assert.equal(U.format(1.5e21), '1.5e21');
  assert.equal(U.format(1.602176634e-19), '1.602176634e-19');
  assert.equal(U.format(0.000001), '0.000001');
  assert.equal(U.format(0.0000009999), '9.999e-7');
  assert.equal(U.format(-2.5e-9), '-2.5e-9');
  // Whatever format writes, parseNumber reads back to the same digits.
  for (const n of [0.3, 2.54, 1.5e21, 1.602176634e-19, 123456.789, -98.6, 1e-6]) {
    assert.equal(U.parseNumber(U.format(n)), Number(n.toPrecision(10)));
  }
});

test('parts and group, for the table', () => {
  assert.deepEqual(U.parts(1.5e21), { mantissa: '1.5', exponent: 21 });
  assert.deepEqual(U.parts(42), { mantissa: '42', exponent: null });
  assert.equal(U.group('1234'), '1234');
  assert.equal(U.group('12345'), '12\u202f345');
  assert.equal(U.group('1234567.891'), '1\u202f234\u202f567.891');
  assert.equal(U.group('-1000000'), '-1\u202f000\u202f000');
  assert.equal(U.group('0.123456'), '0.123456');
});
