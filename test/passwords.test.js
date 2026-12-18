// Run with: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../passwords/passgen.js');
const WORDS = require('../passwords/wordlist.js');

// A fake 32-bit source that plays back the given values, then fails loudly.
function seq(values) {
  let i = 0;
  return function () {
    if (i >= values.length) throw new Error('ran out of values');
    return values[i++];
  };
}

const MAX = 0xFFFFFFFF;

test('randomBelow rejects the biased tail and keeps the rest', () => {
  // 2^32 = 6·715827882 + 4, so the top 4 values are rejected for n = 6.
  assert.equal(G.randomBelow(6, seq([MAX, MAX - 3, 11])), 5);
  assert.equal(G.randomBelow(6, seq([MAX - 4])), (MAX - 4) % 6);
  // 2^32 ≡ 1 (mod 3): only the very top value goes.
  assert.equal(G.randomBelow(3, seq([MAX, MAX - 1])), (MAX - 1) % 3);
  // Powers of two divide 2^32: nothing is ever rejected.
  assert.equal(G.randomBelow(16, seq([MAX])), 15);
  assert.equal(G.randomBelow(1, seq([MAX])), 0);
  assert.equal(G.randomBelow(2 ** 32, seq([MAX])), MAX);
});

test('randomBelow refuses bad ranges', () => {
  for (const n of [0, -1, 1.5, NaN, 2 ** 32 + 1, '6']) {
    assert.throws(() => G.randomBelow(n, seq([1])), RangeError, String(n));
  }
});

test('randomBelow with crypto covers the whole range evenly', () => {
  const n = 7;
  const counts = new Array(n).fill(0);
  const draws = 70000;
  for (let i = 0; i < draws; i++) {
    const r = G.randomBelow(n);
    assert.ok(Number.isInteger(r) && r >= 0 && r < n);
    counts[r]++;
  }
  // Chi-square with 6 degrees of freedom: 22.46 is the 0.1% critical value.
  const expected = draws / n;
  const chi = counts.reduce((sum, c) => sum + (c - expected) ** 2 / expected, 0);
  assert.ok(chi < 22.46, `chi-square ${chi.toFixed(2)} for ${counts}`);
});

test('word list: the EFF short list #1, intact', () => {
  assert.equal(WORDS.length, 1296);
  assert.equal(new Set(WORDS).size, 1296);
  assert.ok(WORDS.every((w) => /^[a-z]+(-[a-z]+)?$/.test(w)));
  assert.equal(WORDS[0], 'acid');
  assert.equal(WORDS[1295], 'zoom');
});

test('options are clamped and never empty', () => {
  assert.equal(G.passwordOptions({ length: 3 }).length, 8);
  assert.equal(G.passwordOptions({ length: 500 }).length, 128);
  assert.equal(G.passwordOptions({ length: 'x' }).length, 20);
  const none = G.passwordOptions({ lower: false, upper: false, digits: false, symbols: false });
  assert.equal(none.lower, true);
  assert.equal(G.passphraseOptions({ words: 1 }).words, 3);
  assert.equal(G.passphraseOptions({ words: 40 }).words, 12);
  assert.equal(G.passphraseOptions({ separator: '<b>' }).separator, '-');
});

test('look-alikes are removed only when asked', () => {
  const all = G.pools({}).join('');
  for (const c of G.LOOK_ALIKES) assert.ok(all.includes(c), c);
  const safe = G.pools({ avoidLookAlikes: true }).join('');
  for (const c of G.LOOK_ALIKES) assert.ok(!safe.includes(c), c);
  assert.equal(safe.length, all.length - G.LOOK_ALIKES.length);
  assert.ok(!/["'`\\ ]/.test(all), 'no quotes, backslash or space');
});

test('passwords have the length, only pool characters, and every chosen class', () => {
  const cases = [
    {},
    { length: 8, avoidLookAlikes: true },
    { length: 128 },
    { length: 8, lower: false, upper: false, symbols: false },
    { length: 9, lower: false, digits: false },
    { length: 8, upper: false, digits: false, symbols: false }
  ];
  for (const opts of cases) {
    const o = G.passwordOptions(opts);
    const classes = G.pools(o);
    for (let k = 0; k < 200; k++) {
      const p = G.password(o);
      assert.equal(p.length, o.length);
      for (const ch of p) assert.ok(classes.some((c) => c.includes(ch)), ch);
      for (const c of classes) assert.ok([...p].some((ch) => c.includes(ch)), `${JSON.stringify(opts)} ${p}`);
    }
  }
});

test('a draw missing a class is thrown away whole', () => {
  // Digits only + lower: pool 'abc…z0…9' (36). Index 0 = 'a', 26 = '0'.
  const o = { length: 8, upper: false, symbols: false };
  const firstTry = new Array(8).fill(0);                  // aaaaaaaa: no digit
  const secondTry = [26, 0, 0, 0, 0, 0, 0, 1];             // 0aaaaaab
  assert.equal(G.password(o, seq([...firstTry, ...secondTry])), '0aaaaaab');
});

test('password entropy counts exactly the strings that satisfy the rule', () => {
  // One class: plain L·log2(N).
  assert.equal(G.passwordCount({ length: 8, upper: false, digits: false, symbols: false }), 26n ** 8n);
  // Two classes, inclusion–exclusion written out by hand:
  // strings of length 8 over 36 chars with ≥1 letter and ≥1 digit.
  assert.equal(G.passwordCount({ length: 8, upper: false, symbols: false }), 36n ** 8n - 26n ** 8n - 10n ** 8n);
  // Four classes is below the naive L·log2(N) but close to it.
  const bits = G.passwordEntropy({ length: 20 });
  const naive = 20 * Math.log2(90);
  assert.ok(bits < naive && bits > naive - 0.5, `${bits} vs ${naive}`);
  // Large values stay accurate.
  const long = G.passwordEntropy({ length: 128, upper: false, digits: false, symbols: false });
  assert.ok(Math.abs(long - 128 * Math.log2(26)) < 1e-9, String(long));
});

test('log2Big agrees with Math.log2 and scales past doubles', () => {
  assert.equal(G.log2Big(1024n), 10);
  assert.ok(Math.abs(G.log2Big(3n ** 30n) - 30 * Math.log2(3)) < 1e-9);
  assert.ok(Math.abs(G.log2Big(2n ** 2000n * 3n) - (2000 + Math.log2(3))) < 1e-9);
});

test('passphrases: word count, separator, capitals, number', () => {
  for (let k = 0; k < 200; k++) {
    const plain = G.passphrase({ words: 4, separator: '.' }, WORDS);
    const parts = plain.split('.');
    assert.equal(parts.length, 4);
    assert.ok(parts.every((w) => WORDS.includes(w)), plain);

    const fancy = G.passphrase({ words: 6, separator: ' ', capitalize: true, number: true }, WORDS);
    const words = fancy.split(' ');
    assert.equal(words.length, 6);
    assert.ok(words.every((w) => /^[A-Z]/.test(w)), fancy);
    assert.equal(fancy.replace(/\D/g, '').length, 1, fancy);
    assert.ok(words.every((w) => WORDS.includes(w.replace(/\d$/, '').toLowerCase())), fancy);
  }
});

test('the number goes on a chosen word, as a chosen digit', () => {
  const list = ['ant', 'bee', 'cat'];
  // words: ant, bee, cat; then which word (1 → bee), then the digit (7).
  assert.equal(G.passphrase({ words: 3, number: true }, list, seq([0, 1, 2, 1, 7])), 'ant-bee7-cat');
});

test('passphrase entropy', () => {
  assert.ok(Math.abs(G.passphraseEntropy({ words: 5 }, 1296) - 5 * Math.log2(1296)) < 1e-9);
  assert.ok(Math.abs(G.passphraseEntropy({ words: 5, number: true }, 1296) - (5 * Math.log2(1296) + Math.log2(50))) < 1e-9);
  // Capitals and separators are fixed choices: they add nothing.
  assert.equal(G.passphraseEntropy({ words: 5, capitalize: true, separator: ' ' }, 1296), G.passphraseEntropy({ words: 5 }, 1296));
});

test('strength labels', () => {
  assert.equal(G.strength(30), 'weak');
  assert.equal(G.strength(50), 'fair');
  assert.equal(G.strength(77), 'strong');
  assert.equal(G.strength(130), 'very strong');
});
