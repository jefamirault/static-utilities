// Run with: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../tip/money.js');

test('parseAmount reads what people type, in minor units', () => {
  const cases = {
    '12': 1200, '12.5': 1250, '12.50': 1250, '$12.34': 1234, '12,34 \u20ac': 1234, 'USD 7': 700,
    '1,234.56': 123456, '1.234,56': 123456, '1 234,56': 123456, '12,345': 1234500,
    '1,234,567': 123456700, '1234.567': 123457, '00.123': 12, '.125': 13, '.5': 50, '0.125': 13, '0.124': 12, '10.0051': 1001, '10.005': 1000500 /* a lone mark before three digits groups */, '5.': 500, '0': 0
  };
  for (const [text, minor] of Object.entries(cases)) assert.equal(M.parseAmount(text), minor, JSON.stringify(text));
  for (const bad of ['', 'abc', '$', '-5', '\u22125', '1,23,4', '1.2.3,4.5', ',123,456', '.123.456', '0,123,456', '99999999999', null]) {
    assert.equal(M.parseAmount(bad), null, JSON.stringify(bad));
  }
});

test('parseAmount follows the currency\'s digits', () => {
  assert.equal(M.parseAmount('1234', 0), 1234);
  assert.equal(M.parseAmount('1,234', 0), 1234);
  assert.equal(M.parseAmount('99.5', 0), 100);
  assert.equal(M.parseAmount('1.234', 3), 1234);
});

test('parsePercent gives basis points', () => {
  assert.equal(M.parsePercent('18'), 1800);
  assert.equal(M.parsePercent('17.5'), 1750);
  assert.equal(M.parsePercent('17,5'), 1750);
  assert.equal(M.parsePercent(' 20% '), 2000);
  assert.equal(M.parsePercent('0'), 0);
  assert.equal(M.parsePercent('1000'), 100000);
  for (const bad of ['', 'x', '-5', '1001', '1e2']) assert.equal(M.parsePercent(bad), null, bad);
});

test('percentOf rounds half up to the minor unit', () => {
  assert.equal(M.percentOf(1025, 1800), 185); // 184.5 → 185
  assert.equal(M.percentOf(1000, 1500), 150);
  assert.equal(M.percentOf(333, 2000), 67);   // 66.6
  assert.equal(M.percentOf(1, 4900), 0);      // 0.49
  assert.equal(M.percentOf(1, 5000), 1);      // 0.5
  assert.equal(M.percentOf(9999999999, 100000), 99999999990); // exact at the extremes
});

test('split: shares add up, leftover cents go one each to the first people', () => {
  assert.deepEqual(M.split(1000, 3), { base: 333, extra: 1, shares: [334, 333, 333] });
  assert.deepEqual(M.split(1001, 4).shares, [251, 250, 250, 250]);
  assert.deepEqual(M.split(1003, 4).shares, [251, 251, 251, 250]);
  assert.deepEqual(M.split(999, 1).shares, [999]);
  assert.deepEqual(M.split(2, 5).shares, [1, 1, 0, 0, 0]);
  for (let total = 0; total < 500; total += 7) {
    for (let n = 1; n <= 12; n++) {
      const s = M.split(total, n).shares;
      assert.equal(s.reduce((a, b) => a + b, 0), total);
      assert.ok(Math.max(...s) - Math.min(...s) <= 1);
    }
  }
});

test('groups compresses runs of equal shares', () => {
  assert.deepEqual(M.groups([334, 333, 333]), [{ first: 1, last: 1, amount: 334 }, { first: 2, last: 3, amount: 333 }]);
  assert.deepEqual(M.groups([500, 500]), [{ first: 1, last: 2, amount: 500 }]);
});

test('calculate: tip on the whole bill, exact split', () => {
  const r = M.calculate({ bill: 8437, tax: 0, bp: 1800, preTax: false, people: 3, round: 'none', unit: 100 });
  assert.equal(r.tip, 1519);           // 15.1866 → 15.19
  assert.equal(r.total, 9956);
  assert.deepEqual(r.shares, [3319, 3319, 3318]);
  assert.equal(r.extra, 2);
  assert.equal(r.roundedBy, 0);
});

test('calculate: tip before tax', () => {
  const r = M.calculate({ bill: 10800, tax: 800, bp: 2000, preTax: true, people: 1, round: 'none' });
  assert.equal(r.tipBase, 10000);
  assert.equal(r.tip, 2000);
  assert.equal(r.total, 12800);
  const after = M.calculate({ bill: 10800, tax: 800, bp: 2000, preTax: false, people: 1, round: 'none' });
  assert.equal(after.tip, 2160);
  assert.deepEqual(M.calculate({ bill: 500, tax: 600, bp: 2000, preTax: true, people: 1 }), { error: 'tax-exceeds-bill' });
});

test('calculate: round the total up to a whole unit', () => {
  const r = M.calculate({ bill: 4210, tax: 0, bp: 1800, preTax: false, people: 2, round: 'total', unit: 100 });
  // 42.10 + 7.58 = 49.68 → 50.00
  assert.equal(r.total, 5000);
  assert.equal(r.tip, 790);
  assert.equal(r.roundedBy, 32);
  assert.deepEqual(r.shares, [2500, 2500]);
  assert.equal(r.effectiveBp, 1876);
  // Already whole: unchanged.
  assert.equal(M.calculate({ bill: 1000, bp: 2000, people: 1, round: 'total', unit: 100 }).total, 1200);
});

test('calculate: round each share up to a whole unit', () => {
  const r = M.calculate({ bill: 8437, tax: 0, bp: 1800, preTax: false, people: 3, round: 'each', unit: 100 });
  // 99.56 / 3 = 33.19 → 34 each
  assert.deepEqual(r.shares, [3400, 3400, 3400]);
  assert.equal(r.total, 10200);
  assert.equal(r.tip, 1763);
  assert.equal(r.extra, 0);
});

test('calculate: invariants over many inputs', () => {
  for (const round of ['none', 'total', 'each']) {
    for (let bill = 1; bill < 20000; bill += 997) {
      for (const bp of [0, 1500, 1750, 2000, 2500]) {
        for (let people = 1; people <= 9; people += 2) {
          const r = M.calculate({ bill, tax: Math.floor(bill / 10), bp, preTax: bill % 2 === 0, people, round, unit: 100 });
          assert.equal(r.shares.reduce((a, b) => a + b, 0), r.total);
          assert.equal(r.total, bill + r.tip);
          assert.ok(r.tip >= M.percentOf(r.tipBase, bp));
          assert.ok(r.roundedBy >= 0 && r.roundedBy < (round === 'each' ? 100 * people : round === 'total' ? 100 : 1));
          if (round !== 'none') assert.equal(r.shares[0] % 100 === 0 || round === 'total', true);
        }
      }
    }
  }
});

test('calculate clamps people to 1–99', () => {
  assert.equal(M.calculate({ bill: 100, bp: 0, people: 0 }).people, 1);
  assert.equal(M.calculate({ bill: 100, bp: 0, people: 500 }).people, 99);
});

test('currency from the locale, written by Intl', () => {
  assert.equal(M.regionOf('en-US'), 'US');
  assert.equal(M.regionOf('de-CH'), 'CH');
  assert.equal(M.regionOf('fr'), 'FR');
  assert.equal(M.regionOf('not a locale!'), null);
  assert.equal(M.currencyFor('en-US'), 'USD');
  assert.equal(M.currencyFor('fr-FR'), 'EUR');
  assert.equal(M.currencyFor('ja'), 'JPY');
  assert.equal(M.currencyFor('en-GB'), 'GBP');
  assert.equal(M.currencyFor('xx'), 'USD');
  assert.equal(M.digitsOf('USD', 'en-US'), 2);
  assert.equal(M.digitsOf('JPY', 'ja-JP'), 0);
  assert.equal(M.format(123456, 'USD', 'en-US'), '$1,234.56');
  assert.equal(M.format(1234, 'JPY', 'en-US'), '\u00a51,234');
  assert.equal(M.format(1234, 'EUR', 'de-DE'), '12,34\u00a0\u20ac');
  assert.equal(M.symbol('USD', 'en-US'), '$');
  assert.equal(M.symbol('EUR', 'fr-FR'), '\u20ac');
  assert.ok(M.CURRENCIES.includes('EUR') && M.CURRENCIES.includes('USD'));
  assert.equal(new Set(M.CURRENCIES).size, M.CURRENCIES.length);
  assert.equal(M.percentText(1750), '17.5');
});
