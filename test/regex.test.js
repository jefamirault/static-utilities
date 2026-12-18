// Run with: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../regex/regexlib.js');

test('flags: known ones only, once each, in a fixed order', () => {
  assert.equal(R.normalizeFlags('yigg'), 'giy');
  assert.equal(R.normalizeFlags('xdq'), 'd');
  assert.equal(R.normalizeFlags(''), '');
  assert.equal(R.normalizeFlags(null), '');
});

test('invalid patterns report the engine message without the echoed pattern', () => {
  const r = R.run({ pattern: 'a(b', flags: 'g', text: 'ab' });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'Unterminated group');
  assert.equal(R.summary(r), 'Unterminated group');
  assert.equal(R.run({ pattern: '\\p{L', flags: 'u', text: '' }).ok, false);
  assert.equal(R.run({ pattern: '(?<a>x)(?<a>y)', flags: '', text: '' }).ok, false);
});

test('without g: only the first match; with g: all of them', () => {
  assert.deepEqual(R.run({ pattern: 'a', flags: '', text: 'banana' }).matches.map((m) => m.index), [1]);
  assert.deepEqual(R.run({ pattern: 'a', flags: 'g', text: 'banana' }).matches.map((m) => m.index), [1, 3, 5]);
  assert.deepEqual(R.run({ pattern: 'A', flags: 'gi', text: 'banana' }).matches.length, 3);
  assert.equal(R.summary(R.run({ pattern: 'a', flags: 'g', text: 'banana' })), '3 matches');
  assert.equal(R.summary(R.run({ pattern: 'q', flags: 'g', text: 'banana' })), 'No match');
});

test('sticky: matches only where the last one ended', () => {
  assert.deepEqual(R.run({ pattern: 'a', flags: 'y', text: 'ba' }).matches, []);
  assert.deepEqual(R.run({ pattern: 'a', flags: 'gy', text: 'aab' }).matches.map((m) => m.index), [0, 1]);
});

test('multiline and dotAll', () => {
  assert.equal(R.run({ pattern: '^\\w+$', flags: 'g', text: 'one\ntwo' }).matches.length, 0);
  assert.equal(R.run({ pattern: '^\\w+$', flags: 'gm', text: 'one\ntwo' }).matches.length, 2);
  assert.equal(R.run({ pattern: 'a.b', flags: '', text: 'a\nb' }).matches.length, 0);
  assert.equal(R.run({ pattern: 'a.b', flags: 's', text: 'a\nb' }).matches.length, 1);
});

test('empty matches advance by one character, or a whole code point with u', () => {
  assert.deepEqual(R.run({ pattern: '', flags: 'g', text: 'ab' }).matches.map((m) => m.index), [0, 1, 2]);
  assert.deepEqual(R.run({ pattern: '', flags: 'gu', text: 'a😀b' }).matches.map((m) => m.index), [0, 1, 3, 4]);
  assert.deepEqual(R.run({ pattern: 'x*', flags: 'g', text: 'axxb' }).matches.map((m) => [m.index, m.text]), [[0, ''], [1, 'xx'], [3, ''], [4, '']]);
});

test('match cap: at most max matches, flagged as truncated', () => {
  const r = R.run({ pattern: '.', flags: 'g', text: 'x'.repeat(50), max: 10 });
  assert.equal(r.matches.length, 10);
  assert.equal(r.truncated, true);
  assert.equal(R.summary(r), 'First 10 matches shown');
  assert.equal(R.run({ pattern: '.', flags: 'g', text: 'x'.repeat(5000) }).matches.length, R.MAX_MATCHES);
});

test('groups: numbered and named, unmatched is null, empty is "", d gives positions', () => {
  const r = R.run({ pattern: '(?<y>\\d{4})-(\\d{2})(x)?(z*)', flags: 'gd', text: 'on 2024-01!' });
  assert.deepEqual(r.matches, [{
    index: 3, end: 10, text: '2024-01',
    groups: [
      { n: 1, name: 'y', value: '2024', start: 3, end: 7 },
      { n: 2, name: null, value: '01', start: 8, end: 10 },
      { n: 3, name: null, value: null },
      { n: 4, name: null, value: '', start: 10, end: 10 }
    ]
  }]);
  // Without d there are no positions.
  assert.deepEqual(R.run({ pattern: '(a)', flags: '', text: 'a' }).matches[0].groups, [{ n: 1, name: null, value: 'a' }]);
});

test('groupNames reads group numbers from the pattern', () => {
  assert.deepEqual(R.groupNames('(a)(?<y>b)(c)'), [null, 'y', null]);
  assert.deepEqual(R.groupNames('(?:a)(?=b)(?!c)(?<=d)(?<!e)(?<n>f)'), ['n']);
  assert.deepEqual(R.groupNames('\\((x)\\)'), [null]);
  assert.deepEqual(R.groupNames('[(](y)[\\]()]'), [null]);
  assert.deepEqual(R.groupNames('[]()[^](q)'), [null, null]);
  // Agrees with the engine on how many groups there are.
  for (const p of ['(a)(?<y>b)(c)', '[(](y)', '[]()[^](q)', '(?:x)(((y)))', '\\\\(z)']) {
    assert.equal(R.groupNames(p).length, new RegExp(p + '|').exec('').length - 1, p);
  }
});

test('replace preview: $1, $<name>, $&, $$, and first-only without g', () => {
  const base = { pattern: '(?<y>\\d{4})-(\\d{2})', text: '2024-01 and 1999-12' };
  assert.equal(R.run({ ...base, flags: 'g', replacement: '$2/$<y>' }).replaced, '01/2024 and 12/1999');
  assert.equal(R.run({ ...base, flags: '', replacement: '[$&]' }).replaced, '[2024-01] and 1999-12');
  assert.equal(R.run({ ...base, flags: 'g', replacement: '$$1' }).replaced, '$1 and $1');
  assert.equal(R.run({ ...base, flags: 'g', replacement: '$9' }).replaced, '$9 and $9');
  assert.equal(R.run({ ...base, flags: 'g' }).replaced, undefined);
  // The replace uses a fresh regex: lastIndex from matching doesn't leak in.
  assert.equal(R.run({ pattern: 'a', flags: 'y', text: 'aab', replacement: 'X' }).replaced, 'Xab');
});

test('segments split text into plain and matched runs, empty matches included', () => {
  const text = 'banana';
  const r = R.run({ pattern: 'an', flags: 'g', text });
  assert.deepEqual(R.segments(text, r.matches), [
    { text: 'b', match: null }, { text: 'an', match: 0 }, { text: 'an', match: 1 }, { text: 'a', match: null }
  ]);
  const e = R.run({ pattern: '$', flags: 'g', text: 'ab' });
  assert.deepEqual(R.segments('ab', e.matches), [{ text: 'ab', match: null }, { text: '', match: 0 }]);
  assert.deepEqual(R.segments('', []), []);
  // Concatenating the segments always gives the text back.
  const t2 = 'one two  three';
  assert.equal(R.segments(t2, R.run({ pattern: '\\b|o', flags: 'g', text: t2 }).matches).map((s) => s.text).join(''), t2);
});
