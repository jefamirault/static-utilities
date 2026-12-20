// Run with: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../color/colormath.js');

const c = (r, g, b) => ({ r, g, b });
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`);

// A spread of colors: corners of the cube, greys, and a pseudo-random sample.
const SAMPLE = [];
for (const r of [0, 1, 17, 119, 128, 200, 254, 255]) for (const g of [0, 64, 255]) for (const b of [0, 99, 255]) SAMPLE.push(c(r, g, b));
let seed = 7;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) % 256;
for (let i = 0; i < 400; i++) SAMPLE.push(c(rnd(), rnd(), rnd()));

test('hex', () => {
  assert.equal(C.toHex(c(255, 0, 170)), '#ff00aa');
  assert.equal(C.toHex(c(0, 0, 0)), '#000000');
  assert.deepEqual(C.parseHex('#ff00aa'), c(255, 0, 170));
  assert.deepEqual(C.parseHex(' FF00AA '), c(255, 0, 170));
  assert.deepEqual(C.parseHex('#777'), c(119, 119, 119));
  assert.deepEqual(C.parseHex('abc'), c(170, 187, 204));
  for (const bad of ['', '#12', '#1234', '#12345', '#ff00aa80', 'ggg', '#ff00aa;', null]) assert.equal(C.parseHex(bad), null, bad);
  for (const x of SAMPLE) assert.deepEqual(C.parseHex(C.toHex(x)), x);
});

test('rgb parsing is loose about syntax, strict about range', () => {
  assert.deepEqual(C.parseRgb('rgb(255, 0, 170)'), c(255, 0, 170));
  assert.deepEqual(C.parseRgb('rgb(255 0 170)'), c(255, 0, 170));
  assert.deepEqual(C.parseRgb('255,0,170'), c(255, 0, 170));
  assert.deepEqual(C.parseRgb('  RGB( 1 , 2 , 3 ) '), c(1, 2, 3));
  assert.deepEqual(C.parseRgb('rgb(100% 0% 50%)'), c(255, 0, 128));
  assert.deepEqual(C.parseRgb('rgba(1, 2, 3)'), c(1, 2, 3));
  assert.deepEqual(C.parseRgb('10.4 10.5 10.6'), c(10, 11, 11));
  for (const bad of ['rgb(256, 0, 0)', 'rgb(-1, 0, 0)', 'rgb(1, 2)', 'rgb(1, 2, 3, 4)', 'rgb(1 2 3 / 50%)', 'hsl(1, 2, 3)', 'rgb(a, b, c)', '', 'rgb(1deg 2 3)']) {
    assert.equal(C.parseRgb(bad), null, bad);
  }
  for (const x of SAMPLE) assert.deepEqual(C.parseRgb(C.toRgbString(x)), x);
});

test('hsl against known values', () => {
  assert.deepEqual(C.parseHsl('hsl(120, 100%, 25%)'), c(0, 128, 0));
  assert.deepEqual(C.parseHsl('hsl(0deg 100% 50%)'), c(255, 0, 0));
  assert.deepEqual(C.parseHsl('240 100 50'), c(0, 0, 255));
  assert.deepEqual(C.parseHsl('hsl(-120, 100%, 50%)'), c(0, 0, 255)); // hue wraps
  assert.deepEqual(C.parseHsl('hsl(480, 100%, 50%)'), c(0, 255, 0));
  assert.deepEqual(C.parseHsl('hsl(0, 0%, 100%)'), c(255, 255, 255));
  assert.equal(C.toHslString(c(119, 119, 119)), 'hsl(0, 0%, 46.7%)');
  assert.equal(C.toHslString(c(255, 0, 0)), 'hsl(0, 100%, 50%)');
  assert.equal(C.toHslString(c(0, 128, 0)), 'hsl(120, 100%, 25.1%)');
  assert.equal(C.toHslString(c(102, 51, 153)), 'hsl(270, 50%, 40%)'); // rebeccapurple
  for (const bad of ['hsl(10, 101%, 50%)', 'hsl(10, 50%, -1%)', 'hsl(10%, 50%, 50%)', 'hsl(1, 2)', 'rgb(1, 2, 3)']) {
    assert.equal(C.parseHsl(bad), null, bad);
  }
});

test('hsl round trips: the displayed text parses back to the same color', () => {
  for (const x of SAMPLE) assert.deepEqual(C.parseHsl(C.toHslString(x)), x, C.toHex(x));
  for (const x of SAMPLE) {
    const h = C.toHsl(x);
    assert.deepEqual(C.hslToRgb(h.h, h.s, h.l), x);
  }
});

test('oklch against CSS Color 4 reference values', () => {
  const ref = [
    ['#ff0000', 0.62796, 0.25768, 29.234],
    ['#00ff00', 0.86644, 0.29483, 142.495],
    ['#0000ff', 0.45201, 0.31321, 264.052],
    ['#ffffff', 1, 0, 0],
    ['#000000', 0, 0, 0]
  ];
  for (const [hex, l, ch, h] of ref) {
    const v = C.toOklch(C.parseHex(hex));
    near(v.l, l, 2e-4, hex + ' L');
    near(v.c, ch, 2e-4, hex + ' C');
    near(v.h, h, 0.05, hex + ' h');
  }
  // And the other direction.
  assert.deepEqual(C.parseOklch('oklch(62.796% 0.25768 29.234)').color, c(255, 0, 0));
  assert.deepEqual(C.parseOklch('oklch(0.45201 0.31321 264.052)').color, c(0, 0, 255));
  assert.deepEqual(C.parseOklch('100 0 0').color, c(255, 255, 255));
  assert.equal(C.toOklchString(c(119, 119, 119)), 'oklch(56.93% 0 0)');
});

test('oklch round trips through the displayed text', () => {
  for (const x of SAMPLE) {
    const back = C.parseOklch(C.toOklchString(x));
    assert.deepEqual(back.color, x, C.toHex(x) + ' via ' + C.toOklchString(x));
  }
});

test('oklch outside sRGB keeps lightness and hue, lowers chroma', () => {
  const r = C.parseOklch('oklch(70% 0.4 150)');
  assert.equal(r.adjusted, true);
  const v = C.toOklch(r.color);
  near(v.l, 0.7, 0.01, 'L kept');
  near(v.h, 150, 2, 'h kept');
  assert.ok(v.c < 0.4);
  assert.equal(C.parseOklch('oklch(70% 0.05 150)').adjusted, false);
  // An edge color written with rounded numbers is not "out of gamut".
  assert.deepEqual(C.parseOklch('oklch(22.59% 0.1565 264.05)'), { color: c(0, 0, 99), adjusted: false });
  assert.equal(C.parseOklch('oklch(50% 100% 30)').adjusted, true); // 100% chroma = 0.4
  for (const bad of ['oklch(1 2)', 'oklch(-0.1 0.1 10)', 'oklch(0.5 -0.1 10)', 'oklch(150% 0.1 10)', 'oklch(0.5 0.1 10%)', 'lch(50 30 10)']) {
    assert.equal(C.parseOklch(bad), null, bad);
  }
});

test('WCAG contrast ratios', () => {
  const white = c(255, 255, 255), black = c(0, 0, 0);
  near(C.contrast(black, white), 21, 1e-9);
  near(C.contrast(white, black), 21, 1e-9);
  near(C.contrast(white, white), 1, 1e-12);
  assert.equal(C.ratioText(C.contrast(C.parseHex('#777'), white)), '4.48');
  assert.equal(C.ratioText(C.contrast(C.parseHex('#767676'), white)), '4.54'); // the lightest grey that passes AA
  assert.equal(C.ratioText(C.contrast(C.parseHex('#949494'), white)), '3.03');
  assert.equal(C.ratioText(21), '21');
  assert.equal(C.ratioText(4.5), '4.5');
  // Never rounds up into a pass.
  assert.equal(C.ratioText(4.497), '4.49');
  assert.equal(C.ratioText(6.996), '6.99');
  assert.equal(C.ratioText(2.999), '2.99');
  assert.equal(C.ratioText(4.505), '4.5');
  near(C.luminance(white), 1, 1e-12);
  near(C.luminance(C.parseHex('#777')), 0.18447, 1e-5);
});

test('grades', () => {
  assert.deepEqual(C.grades(21), { aaNormal: true, aaLarge: true, aaaNormal: true, aaaLarge: true });
  assert.deepEqual(C.grades(4.48), { aaNormal: false, aaLarge: true, aaaNormal: false, aaaLarge: false });
  assert.deepEqual(C.grades(4.5), { aaNormal: true, aaLarge: true, aaaNormal: false, aaaLarge: true });
  assert.deepEqual(C.grades(7), { aaNormal: true, aaLarge: true, aaaNormal: true, aaaLarge: true });
  assert.deepEqual(C.grades(2.99), { aaNormal: false, aaLarge: false, aaaNormal: false, aaaLarge: false });
});

test('palette: tints to shades, lightest first, the color in the middle', () => {
  const base = c(84, 153, 52);
  const p = C.palette(base);
  assert.equal(p.length, 9);
  assert.deepEqual(p[4].color, base);
  assert.deepEqual(C.mix(base, c(255, 255, 255), 0), base);
  assert.deepEqual(C.mix(base, c(255, 255, 255), 1), c(255, 255, 255));
  assert.deepEqual(p[0].color, c(221, 235, 214));
  assert.deepEqual(p[8].color, c(17, 31, 10));
  for (let i = 1; i < p.length; i++) assert.ok(C.luminance(p[i].color) < C.luminance(p[i - 1].color));
  assert.deepEqual(C.readableOn(c(255, 255, 0)), c(0, 0, 0));
  assert.deepEqual(C.readableOn(c(0, 0, 128)), c(255, 255, 255));
});

test('parseAny: the field\'s own format first, then anything unambiguous', () => {
  assert.deepEqual(C.parseAny('120 100 25', 'hsl'), { color: c(0, 128, 0), adjusted: false });
  assert.deepEqual(C.parseAny('120 100 25', 'rgb'), { color: c(120, 100, 25), adjusted: false });
  assert.deepEqual(C.parseAny('#ff0000', 'rgb'), { color: c(255, 0, 0), adjusted: false });
  assert.deepEqual(C.parseAny('hsl(240, 100%, 50%)', 'hex'), { color: c(0, 0, 255), adjusted: false });
  assert.deepEqual(C.parseAny('rgba(1, 2, 3)', 'oklch'), { color: c(1, 2, 3), adjusted: false });
  assert.deepEqual(C.parseAny('HSLA(0, 0%, 0%)', 'hex'), { color: c(0, 0, 0), adjusted: false });
  assert.equal(C.parseAny('oklch(70% 0.4 150)', 'hex').adjusted, true);
  assert.equal(C.parseAny('10 20 30', 'hex'), null);
  // Bare hex only in the hex field: "255" typed into RGB is the start of
  // "255 0 0", not #225555.
  assert.equal(C.parseAny('255', 'rgb'), null);
  assert.equal(C.parseAny('100', 'hsl'), null);
  assert.equal(C.parseAny('120', 'oklch'), null);
  assert.equal(C.parseAny('abc', 'rgb'), null);
  assert.deepEqual(C.parseAny('#255', 'rgb'), { color: c(34, 85, 85), adjusted: false });
  assert.deepEqual(C.parseAny('abc', 'hex'), { color: c(170, 187, 204), adjusted: false });
  assert.equal(C.parseAny('lab(50 20 30)', 'hex'), null);
  assert.equal(C.parseAny('', 'hex'), null);
});
