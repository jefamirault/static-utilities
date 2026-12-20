// Run with: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const J = require('../json/jsontool.js');

function err(text) {
  const r = J.parse(text);
  assert.equal(r.ok, false, 'expected an error for ' + JSON.stringify(text));
  return r.error;
}

test('formatting matches JSON.stringify for 2, 4, tab and minified', () => {
  const src = '{"a":[1,2,{"b":null,"c":"x\\"y"}],"e":{},"f":[],"g":true,"h":-0.5e-3,"u":"\\u00e9 😀"}';
  const obj = JSON.parse(src);
  const tree = J.parse(src).tree;
  assert.equal(J.format(tree, 2), JSON.stringify(obj, null, 2).replace('"é 😀"', '"\\u00e9 😀"').replace('-0.0005', '-0.5e-3'));
  assert.equal(J.format(tree, 0), src);
  assert.equal(J.format(tree, ''), src);
  const plain = '{"a":[1,{"b":[]}],"c":"d"}';
  const pt = J.parse(plain).tree;
  assert.equal(J.format(pt, 4), JSON.stringify(JSON.parse(plain), null, 4));
  assert.equal(J.format(pt, '\t'), JSON.stringify(JSON.parse(plain), null, '\t'));
  assert.equal(J.format(J.parse('  7 ').tree, 2), '7');
});

test('numbers, escapes and duplicate keys stay exactly as written', () => {
  const src = '{"id":12345678901234567890,"f":1.0,"e":1E+2,"s":"\\u0041\\/","k":1,"k":2}';
  assert.equal(J.format(J.parse(src).tree, 0), src);
});

test('sort keys: recursive, by decoded key, stable for duplicates, arrays keep their order', () => {
  const src = '{"b":1,"a":{"z":1,"y":[{"d":1,"c":2}]},"\\u0061a":0,"k":"first","k":"second","B":2}';
  const out = J.format(J.parse(src).tree, 0, { sortKeys: true });
  assert.equal(out, '{"B":2,"a":{"y":[{"c":2,"d":1}],"z":1},"\\u0061a":0,"b":1,"k":"first","k":"second"}');
  // Sorting never changes the data.
  assert.deepEqual(JSON.parse(out), JSON.parse(src));
});

test('empty and whitespace-only input is "empty", not an error', () => {
  assert.deepEqual(J.parse(''), { ok: false, empty: true });
  assert.deepEqual(J.parse(' \n\t\r '), { ok: false, empty: true });
});

test('error messages point at the offending character', () => {
  assert.deepEqual(err('{"a":1,}'), { message: 'Trailing comma before \'}\'', offset: 6, line: 1, column: 7 });
  assert.equal(err('[1,2,]').offset, 4);
  assert.match(err('{a:1}').message, /double quotes/);
  assert.match(err('{\'a\':1}').message, /single quotes/);
  assert.match(err('{"a" 1}').message, /Expected ':'/);
  assert.match(err('{"a":1 "b":2}').message, /missing comma/);
  assert.match(err('[1 2]').message, /Expected ',' or '\]'/);
  assert.match(err('{"a":"x\ny"}').message, /line break/);
  assert.match(err('"\\q"').message, /Invalid escape \\q/);
  assert.match(err('"\\u12"').message, /four hex digits/);
  assert.equal(err('01').message, 'Invalid number');
  assert.equal(err('1.').message, 'Invalid number');
  assert.equal(err('-').message, 'Invalid number');
  assert.match(err('NaN').message, /not valid JSON/);
  assert.match(err('True').message, /lowercase/);
  assert.match(err('[1]x').message, /after the end/);
  assert.match(err('// hi\n{}').message, /Comments/);
  assert.match(err('{"a":').message, /end of input/);
  assert.equal(err('{"a":').offset, 5);
  assert.match(err('"abc').message, /Unterminated/);
  assert.equal(err('"abc').offset, 0);
  assert.match(err('"a\tb"').message, /Unescaped a tab/);
});

test('line and column: \\n, \\r\\n and \\r line breaks, emoji as one column', () => {
  assert.deepEqual(J.lineCol('abc', 0), { line: 1, column: 1 });
  assert.deepEqual(J.lineCol('abc', 3), { line: 1, column: 4 });
  assert.deepEqual(J.lineCol('a\nbc', 3), { line: 2, column: 2 });
  assert.deepEqual(J.lineCol('a\r\nbc', 4), { line: 2, column: 2 });
  assert.deepEqual(J.lineCol('a\r\nbc', 2), { line: 1, column: 2 }); // on the \n of \r\n
  assert.deepEqual(J.lineCol('a\rbc', 3), { line: 2, column: 2 });
  assert.deepEqual(J.lineCol('😀😀x', 4), { line: 1, column: 3 });
  const e = err('{\r\n  "a": 1,\r\n  "b": [1, 2,],\r\n}');
  assert.deepEqual([e.line, e.column, e.message], [3, 13, 'Trailing comma before \']\'']);
  const e2 = err('{\n  "emoji": "😀",\n  "x": tru\n}');
  assert.deepEqual([e2.line, e2.column], [3, 8]);
});

test('accepts exactly what JSON.parse accepts (random mutations of valid JSON)', () => {
  const base = '{"a":[1,-2.5e3,true,false,null,"s\\n\\u00e9"],"b":{"c":{}},"d":[]}';
  const alphabet = '{}[]",:.-+eE0123456789 \n\\tuaflnsx\'/';
  let seed = 42;
  const rand = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let k = 0; k < 5000; k++) {
    let s = base;
    const edits = 1 + rand(3);
    for (let e = 0; e < edits; e++) {
      const at = rand(s.length + 1);
      const op = rand(3);
      const ch = alphabet[rand(alphabet.length)];
      if (op === 0) s = s.slice(0, at) + ch + s.slice(at);
      else if (op === 1) s = s.slice(0, at) + s.slice(at + 1);
      else s = s.slice(0, at) + ch + s.slice(at + 1);
    }
    let native = true;
    try { JSON.parse(s); } catch (e) { native = false; }
    const ours = J.parse(s);
    assert.equal(ours.ok, native, 'disagree on ' + JSON.stringify(s));
    if (ours.ok) assert.deepEqual(JSON.parse(J.format(ours.tree, 2)), JSON.parse(s));
    else if (!ours.empty) assert.ok(ours.error.offset >= 0 && ours.error.offset <= s.length);
  }
});

test('deep nesting is an error, not a crash', () => {
  const ok = '['.repeat(500) + ']'.repeat(500);
  assert.equal(J.parse(ok).ok, true);
  const deep = '['.repeat(J.MAX_DEPTH + 10) + ']'.repeat(J.MAX_DEPTH + 10);
  assert.match(err(deep).message, /Nested deeper/);
});

test('a 1 MB document parses and formats quickly', () => {
  const big = JSON.stringify(Array.from({ length: 12000 }, (_, i) => ({ id: i, name: 'item ' + i, tags: ['a', 'b'], v: i * 1.5, ok: true })));
  assert.ok(big.length > 700000);
  const t0 = Date.now();
  const r = J.parse(big);
  const out = J.format(r.tree, 2, { sortKeys: true });
  assert.ok(Date.now() - t0 < 1500, 'took ' + (Date.now() - t0) + ' ms');
  assert.deepEqual(JSON.parse(out).length, 12000);
});

test('summary, byte sizes', () => {
  assert.deepEqual(J.summarize(J.parse('{"a":[1,{"b":2}],"c":3}').tree), { keys: 3, values: 6, depth: 4 });
  assert.equal(J.byteSize('aé😀'), 1 + 2 + 4);
  assert.equal(J.formatBytes(999), '999 B');
  assert.equal(J.formatBytes(1234), '1.23 KB');
  assert.equal(J.formatBytes(123456), '123.5 KB');
  assert.equal(J.formatBytes(1048576), '1.05 MB');
});

test('review #9: byteSize matches TextEncoder, lone surrogates included', () => {
  for (const s of ['abc', 'é', '😀', '\ud800', '\udc00', '\ud800x', 'x\ud83d', '\ud83d\ud83d\ude00', 'a😀\udc00é']) {
    assert.equal(J.byteSize(s), new TextEncoder().encode(s).length, JSON.stringify(s));
  }
});
