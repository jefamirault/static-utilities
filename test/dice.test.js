// Run with: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../dice/notation.js');

// A fake 32-bit source that plays back the given values, then fails loudly.
function seq(values) {
  let i = 0;
  return function () {
    if (i >= values.length) throw new Error('ran out of values');
    return values[i++];
  };
}
// Values that come out as the given faces (randomBelow(n) = x % n, +1).
const faces = (...f) => seq(f.map((v) => v - 1));

const MAX = 0xFFFFFFFF;

test('randomBelow rejects the biased tail', () => {
  // 2^32 = 6·715827882 + 4: the top 4 values are redrawn for a d6.
  assert.equal(D.randomBelow(6, seq([MAX, MAX - 1, MAX - 2, MAX - 3, 8])), 2);
  assert.equal(D.randomBelow(6, seq([MAX - 4])), (MAX - 4) % 6);
  // 2^32 mod 20 = 16: the top 16 go.
  assert.equal(D.randomBelow(20, seq([MAX - 15, 3])), 3);
  assert.equal(D.randomBelow(20, seq([MAX - 16])), (MAX - 16) % 20);
  assert.throws(() => D.randomBelow(0, seq([1])), RangeError);
});

test('parses the usual forms', () => {
  const p = (s) => { const r = D.parse(s); assert.ok(r.ok, `${s}: ${r.error}`); return r; };
  assert.deepEqual(p('3d6').terms, [{ kind: 'dice', sign: 1, count: 3, sides: 6, keep: null }]);
  assert.deepEqual(p('d20').terms[0].count, 1);
  assert.equal(p('d%').terms[0].sides, 100);
  assert.deepEqual(p('2d20kh1').terms[0].keep, { op: 'kh', n: 1 });
  assert.deepEqual(p('2d20k').terms[0].keep, { op: 'kh', n: 1 });
  assert.deepEqual(p('2D20KL').terms[0].keep, { op: 'kl', n: 1 });
  assert.deepEqual(p('4d6dl1').terms[0].keep, { op: 'dl', n: 1 });
  assert.deepEqual(p('4d6dh2').terms[0].keep, { op: 'dh', n: 2 });
  const mixed = p(' 1d20 + 1d4 - 2 + 3 ');
  assert.deepEqual(mixed.terms.map((t) => [t.kind, t.sign]), [['dice', 1], ['dice', 1], ['num', -1], ['num', 1]]);
  assert.equal(mixed.dice, 2);
  assert.equal(p('-1d4+10').terms[0].sign, -1);
  assert.equal(p('7').terms[0].value, 7);
});

test('format writes one standard form that parses back the same', () => {
  const cases = [['3d6', '3d6'], [' D20 + 5 ', '1d20+5'], ['d%-3', '1d100-3'], ['2d20k', '2d20kh1'], ['-2+4d6dl1', '-2+4d6dl1']];
  for (const [input, out] of cases) {
    const parsed = D.parse(input);
    assert.equal(D.format(parsed), out);
    assert.deepEqual(D.parse(out), parsed);
  }
});

test('refuses junk with a message, never throws', () => {
  const junk = [
    '', '   ', 'abc', '3 d6', '1 0', '2d20 kh1', 'd', '3d', '3d6+', '+', '3d6 2', '3d6++2', '2d1', '0d6', 'd0',
    '101d6', '60d6+50d8', '1d1001', '2d20kh3', '2d20kh0', '2d20dl2', '4d6x', '1d6*2',
    '1d6/2', '(1d6)', '1e3', '1.5d6', 'd6d6', '200000', '1d6;alert(1)', '<b>1d6</b>',
    'x'.repeat(201), '1+'.repeat(20) + '1', null, undefined, 42, {}
  ];
  for (const input of junk) {
    let r;
    assert.doesNotThrow(() => { r = D.parse(input); }, String(input));
    assert.equal(r.ok, false, `${JSON.stringify(input)} should fail`);
    assert.equal(typeof r.error, 'string');
    assert.ok(r.error.length > 0);
  }
});

test('limits are inclusive: 100 dice, 1000 sides, 20 terms', () => {
  assert.ok(D.parse('100d6').ok);
  assert.ok(D.parse('50d6+50d8').ok);
  assert.ok(D.parse('1d1000').ok);
  assert.ok(D.parse('1+'.repeat(19) + '1').ok);
  assert.ok(D.parse('100000').ok);
});

test('rolls use the faces drawn and add the modifiers', () => {
  const r = D.roll(D.parse('3d6+2'), faces(1, 6, 4));
  assert.deepEqual(r.terms[0].rolls, [1, 6, 4]);
  assert.equal(r.terms[0].total, 11);
  assert.equal(r.total, 13);
  const neg = D.roll(D.parse('10-1d4'), faces(3));
  assert.equal(neg.total, 7);
  assert.equal(neg.terms[1].total, -3);
});

test('keep and drop pick the right dice, ties to the earlier one', () => {
  const kh = D.roll(D.parse('2d20kh1'), faces(7, 15));
  assert.deepEqual(kh.terms[0].kept, [false, true]);
  assert.equal(kh.total, 15);
  const kl = D.roll(D.parse('2d20kl1'), faces(7, 15));
  assert.equal(kl.total, 7);
  const dl = D.roll(D.parse('4d6dl1'), faces(3, 1, 5, 1));
  // Two 1s: the earlier one is kept, so the later one is dropped.
  assert.deepEqual(dl.terms[0].kept, [true, true, true, false]);
  assert.equal(dl.total, 9);
  const dh = D.roll(D.parse('4d6dh2'), faces(6, 2, 6, 3));
  assert.deepEqual(dh.terms[0].kept, [false, true, false, true]);
  assert.equal(dh.total, 5);
  assert.deepEqual(D.keptMask([4, 4, 4], { op: 'kh', n: 2 }), [true, true, false]);
  assert.deepEqual(D.keptMask([4, 4, 4], { op: 'kl', n: 1 }), [true, false, false]);
});

test('every roll stays in range, and kept counts are right', () => {
  const exprs = ['1d4', '3d6+2', '2d20kh1', '4d6dl1', 'd%', '10d10dh3-5', '-2d8+1d12kl1+3', '100d6'];
  for (const e of exprs) {
    const parsed = D.parse(e);
    const { min, max } = D.range(parsed);
    for (let k = 0; k < 500; k++) {
      const r = D.roll(parsed);
      assert.ok(r.total >= min && r.total <= max, `${e}: ${r.total} not in ${min}..${max}`);
      r.terms.filter((t) => t.kind === 'dice').forEach((t) => {
        assert.equal(t.rolls.length, t.count);
        assert.ok(t.rolls.every((v) => Number.isInteger(v) && v >= 1 && v <= t.sides));
        const want = !t.keep ? t.count : t.keep.op[0] === 'k' ? t.keep.n : t.count - t.keep.n;
        assert.equal(t.kept.filter(Boolean).length, want);
      });
    }
  }
  assert.deepEqual(D.range(D.parse('3d6+2')), { min: 5, max: 20 });
  assert.deepEqual(D.range(D.parse('2d20kh1')), { min: 1, max: 20 });
  assert.deepEqual(D.range(D.parse('10-1d4')), { min: 6, max: 9 });
});

test('a d6 is fair (chi-square) and a coin is too', () => {
  const counts = new Array(7).fill(0);
  const n = 60000;
  const parsed = D.parse('1d6');
  for (let i = 0; i < n; i++) counts[D.roll(parsed).total]++;
  assert.equal(counts[0], 0);
  const e = n / 6;
  const chi = counts.slice(1).reduce((s, c) => s + (c - e) ** 2 / e, 0);
  assert.ok(chi < 20.52, `chi-square ${chi.toFixed(2)} (5 df, 0.1%): ${counts}`);

  let heads = 0;
  for (let i = 0; i < 20000; i++) if (D.coin() === 'heads') heads++;
  // 5 standard deviations either side of 10000.
  assert.ok(Math.abs(heads - 10000) < 5 * Math.sqrt(5000), String(heads));
  assert.equal(D.coin(seq([0])), 'heads');
  assert.equal(D.coin(seq([1])), 'tails');
});

test('addDie merges into a plain term or adds one before the modifiers', () => {
  assert.equal(D.addDie('', 6), '1d6');
  assert.equal(D.addDie('1d6', 6), '2d6');
  assert.equal(D.addDie('1d20+5', 6), '1d20+1d6+5');
  assert.equal(D.addDie('2d20kh1', 20), '2d20kh1+1d20');
  assert.equal(D.addDie('-1d6', 6), '-1d6+1d6');
  assert.equal(D.addDie('nonsense', 8), '1d8');
  assert.equal(D.addDie('100d6', 6), '100d6');
  assert.equal(D.addDie('99d6', 4), '99d6+1d4');
});
