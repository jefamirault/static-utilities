// Run with: node --test test/*.test.js
//
// The QR encoder is checked three ways:
//  1. Known values: published tables (format information, version
//     information, byte capacities, block structure) and published
//     Reed–Solomon examples, compared with what the encoder computes.
//  2. A decoder written here, separately from the encoder (its own GF(256)
//     tables, its own function-pattern map and alignment formula, its own
//     copy of the block table, syndromes instead of division), reads every
//     symbol back: format information from both copies, version
//     information, unmasking, the zigzag, de-interleaving, a zero-syndrome
//     check on every block, then the byte-mode stream and its padding.
//  3. Round trips of many random strings across every version 1–10, level
//     and mask.
const test = require('node:test');
const assert = require('node:assert/strict');
const QR = require('../qr-code/qr.js');

// ── Published reference data ─────────────────────────────────────────────

// Format information after masking with 0x5412, by level then mask 0–7.
const FORMAT_TABLE = {
  L: [0x77C4, 0x72F3, 0x7DAA, 0x789D, 0x662F, 0x6318, 0x6C41, 0x6976],
  M: [0x5412, 0x5125, 0x5E7C, 0x5B4B, 0x45F9, 0x40CE, 0x4F97, 0x4AA0],
  Q: [0x355F, 0x3068, 0x3F31, 0x3A06, 0x24B4, 0x2183, 0x2EDA, 0x2BED],
  H: [0x1689, 0x13BE, 0x1CE7, 0x19D0, 0x0762, 0x0255, 0x0D0C, 0x083B]
};

// Version information, versions 7–10.
const VERSION_TABLE = { 7: 0x07C94, 8: 0x085BC, 9: 0x09A99, 10: 0x0A4D3 };

// Byte-mode capacity, versions 1–10, levels L M Q H.
const BYTE_CAPACITY = [
  [17, 14, 11, 7], [32, 26, 20, 14], [53, 42, 32, 24], [78, 62, 46, 34], [106, 84, 60, 44],
  [134, 106, 74, 58], [154, 122, 86, 64], [192, 152, 108, 84], [230, 180, 130, 98], [271, 213, 151, 119]
];

// Error correction blocks, typed in again from the standard's table:
// "EC per block: blocks×data codewords …".
const EC_BLOCKS = `
1  L 7:1x19        M 10:1x16       Q 13:1x13       H 17:1x9
2  L 10:1x34       M 16:1x28       Q 22:1x22       H 28:1x16
3  L 15:1x55       M 26:1x44       Q 18:2x17       H 22:2x13
4  L 20:1x80       M 18:2x32       Q 26:2x24       H 16:4x9
5  L 26:1x108      M 24:2x43       Q 18:2x15,2x16  H 22:2x11,2x12
6  L 18:2x68       M 16:4x27       Q 24:4x19       H 28:4x15
7  L 20:2x78       M 18:4x31       Q 18:2x14,4x15  H 26:4x13,1x14
8  L 24:2x97       M 22:2x38,2x39  Q 22:4x18,2x19  H 26:4x14,2x15
9  L 30:2x116      M 22:3x36,2x37  Q 20:4x16,4x17  H 24:4x12,4x13
10 L 18:2x68,2x69  M 26:4x43,1x44  Q 24:6x19,2x20  H 28:6x15,2x16`;
const TABLE = {};
EC_BLOCKS.trim().split('\n').forEach((line) => {
  const [v, ...rest] = line.trim().split(/\s+/);
  TABLE[v] = {};
  for (let i = 0; i < rest.length; i += 2) {
    const [ec, groups] = rest[i + 1].split(':');
    TABLE[v][rest[i]] = { ec: Number(ec), blocks: groups.split(',').flatMap((g) => { const [n, d] = g.split('x').map(Number); return new Array(n).fill(d); }) };
  }
});

// ── An independent decoder ───────────────────────────────────────────────

// GF(256) by repeated doubling, mod x^8+x^4+x^3+x^2+1.
const POW = [];
for (let i = 0, x = 1; i < 255; i++) { POW.push(x); x = x * 2; if (x > 255) x ^= 285; }
const LOGT = new Array(256);
POW.forEach((v, i) => { LOGT[v] = i; });
const mul = (a, b) => (a === 0 || b === 0 ? 0 : POW[(LOGT[a] + LOGT[b]) % 255]);

// Alignment centres from the standard's spacing rule, not a table.
function alignmentCentres(version) {
  if (version === 1) return [];
  const n = Math.floor(version / 7) + 2;
  const size = 17 + 4 * version;
  const step = Math.ceil((version * 4 + 4) / (n * 2 - 2)) * 2;
  const out = [6];
  for (let k = n - 2; k >= 0; k--) out.push(size - 7 - k * step);
  return out;
}

function functionMap(version) {
  const size = 17 + 4 * version;
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const fill = (r0, c0, h, w) => { for (let r = r0; r < r0 + h; r++) for (let c = c0; c < c0 + w; c++) fn[r][c] = true; };
  fill(0, 0, 9, 9);              // finder, separator, format (top left)
  fill(0, size - 8, 9, 8);       // finder, separator, format (top right)
  fill(size - 8, 0, 8, 9);       // finder, separator, format, dark module
  fill(6, 0, 1, size);           // timing
  fill(0, 6, size, 1);
  const a = alignmentCentres(version);
  for (const r of a) for (const c of a) {
    // Not where it would sit on a finder (top left, top right, bottom left).
    const top = r < 9;
    const left = c < 9;
    if ((top && left) || (top && c >= size - 9) || (r >= size - 9 && left)) continue;
    fill(r - 2, c - 2, 5, 5);
  }
  if (version >= 7) {
    fill(0, size - 11, 6, 3);
    fill(size - 11, 0, 3, 6);
  }
  return fn;
}

// Remainder of a GF(2) polynomial division (bits as an integer).
function gf2mod(value, poly) {
  const deg = Math.floor(Math.log2(poly));
  for (let i = Math.floor(Math.log2(value || 1)); i >= deg; i--) if (value & (1 << i)) value ^= poly << (i - deg);
  return value;
}

const DECODE_MASKS = [
  (i, j) => (i + j) % 2 === 0,
  (i) => i % 2 === 0,
  (i, j) => j % 3 === 0,
  (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
  (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0,
  (i, j) => (((i + j) % 2) + ((i * j) % 3)) % 2 === 0
];

function decode(m) {
  const size = m.length;
  assert.ok(m.every((row) => row.length === size), 'square');
  const version = (size - 17) / 4;
  assert.ok(Number.isInteger(version) && version >= 1 && version <= 10, `size ${size}`);
  const at = (r, c) => (m[r][c] ? 1 : 0);

  // Finder patterns and timing.
  for (const [r0, c0] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
    for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
      const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
      assert.equal(at(r0 + r, c0 + c), ring === 2 ? 0 : 1, 'finder');
    }
  }
  for (let i = 8; i < size - 8; i++) {
    assert.equal(at(6, i), (i + 1) % 2, 'timing row');
    assert.equal(at(i, 6), (i + 1) % 2, 'timing column');
  }
  assert.equal(at(size - 8, 8), 1, 'dark module');

  // Format information, most significant bit first, both copies.
  const readBits = (cells) => cells.reduce((v, [r, c]) => (v << 1) | at(r, c), 0);
  const copy1 = readBits([[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]]);
  const copy2 = readBits([
    ...[1, 2, 3, 4, 5, 6, 7].map((k) => [size - k, 8]),
    ...[8, 7, 6, 5, 4, 3, 2, 1].map((k) => [8, size - k])
  ]);
  assert.equal(copy1, copy2, 'format copies agree');
  const fmt = copy1 ^ 0x5412;
  assert.equal(gf2mod(fmt, 0x537), 0, 'format BCH');
  const level = { 1: 'L', 0: 'M', 3: 'Q', 2: 'H' }[fmt >> 13];
  const mask = (fmt >> 10) & 7;

  // Version information (7+), both blocks, least significant bit first.
  if (version >= 7) {
    let tr = 0;
    let bl = 0;
    for (let i = 17; i >= 0; i--) {
      const row = Math.floor(i / 3);
      const col = size - 11 + (i % 3);
      tr = tr * 2 + at(row, col);
      bl = bl * 2 + at(col, row);
    }
    assert.equal(tr, bl, 'version copies agree');
    assert.equal(tr >> 12, version, 'version number');
    assert.equal(gf2mod(tr, 0x1F25), 0, 'version BCH');
  }

  // Unmask and read the zigzag.
  const fn = functionMap(version);
  const bits = [];
  let up = true;
  for (let x = size - 1; x > 0; x -= 2) {
    if (x === 6) x = 5;
    for (let k = 0; k < size; k++) {
      const r = up ? size - 1 - k : k;
      for (const c of [x, x - 1]) {
        if (fn[r][c]) continue;
        bits.push(at(r, c) ^ (DECODE_MASKS[mask](r, c) ? 1 : 0));
      }
    }
    up = !up;
  }
  const spec = TABLE[version][level];
  const total = spec.blocks.reduce((s, d) => s + d + spec.ec, 0);
  assert.ok(bits.length >= total * 8 && bits.length - total * 8 < 8, `remainder bits: ${bits.length - total * 8}`);
  const codewords = [];
  for (let i = 0; i < total; i++) codewords.push(bits.slice(i * 8, i * 8 + 8).reduce((v, b) => v * 2 + b, 0));
  assert.ok(bits.slice(total * 8).every((b) => b === 0), 'remainder bits are 0');

  // De-interleave into blocks.
  const blocks = spec.blocks.map(() => []);
  let p = 0;
  const longest = Math.max(...spec.blocks);
  for (let i = 0; i < longest; i++) spec.blocks.forEach((len, b) => { if (i < len) blocks[b].push(codewords[p++]); });
  for (let i = 0; i < spec.ec; i++) blocks.forEach((blk) => blk.push(codewords[p++]));
  assert.equal(p, total);

  // Every block is a codeword: its polynomial vanishes at α^0 … α^(ec−1).
  for (const blk of blocks) {
    for (let i = 0; i < spec.ec; i++) {
      let s = 0;
      for (const c of blk) s = mul(s, POW[i]) ^ c; // Horner at α^i
      assert.equal(s, 0, `syndrome ${i}`);
    }
  }

  // The byte-mode stream.
  const data = blocks.flatMap((blk, b) => blk.slice(0, spec.blocks[b]));
  const stream = data.flatMap((byte) => [7, 6, 5, 4, 3, 2, 1, 0].map((k) => (byte >> k) & 1));
  let q = 0;
  const take = (n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 2 + stream[q++]; return v; };
  assert.equal(take(4), 4, 'byte mode');
  const count = take(version < 10 ? 8 : 16);
  const bytes = [];
  for (let i = 0; i < count; i++) bytes.push(take(8));
  const term = Math.min(4, stream.length - q);
  assert.equal(take(term), 0, 'terminator');
  while (q % 8) assert.equal(take(1), 0, 'zero fill');
  for (let pad = 0xEC; q < stream.length; pad ^= 0xEC ^ 0x11) assert.equal(take(8), pad, 'pad bytes');
  return { version, level, mask, text: new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes)) };
}

// ── Known values ─────────────────────────────────────────────────────────

test('format information: BCH matches the published table for all 32', () => {
  for (const level of QR.LEVELS) {
    for (let mask = 0; mask < 8; mask++) assert.equal(QR.formatBits(level, mask), FORMAT_TABLE[level][mask], `${level}${mask}`);
  }
});

test('version information matches the published values', () => {
  for (const [v, bits] of Object.entries(VERSION_TABLE)) assert.equal(QR.versionBits(Number(v)), bits, `v${v}`);
});

test('byte capacity, versions 1–10, matches the published table', () => {
  BYTE_CAPACITY.forEach((row, i) => QR.LEVELS.forEach((level, j) => assert.equal(QR.capacity(i + 1, level), row[j], `${i + 1}${level}`)));
});

test('block table matches the one typed in here, and fills the symbol exactly', () => {
  for (let v = 1; v <= 10; v++) {
    // Codewords available: modules left after the function patterns, ÷ 8.
    const size = 17 + 4 * v;
    const free = functionMap(v).flat().filter((f) => !f).length;
    assert.equal(free, size * size - functionMap(v).flat().filter(Boolean).length);
    for (const level of QR.LEVELS) {
      const info = QR.blockInfo(v, level);
      const spec = TABLE[v][level];
      assert.equal(info.ec, spec.ec, `${v}${level} ec`);
      assert.deepEqual(info.groups.flatMap(([n, d]) => new Array(n).fill(d)), spec.blocks, `${v}${level} blocks`);
      assert.equal(info.totalCodewords, Math.floor(free / 8), `${v}${level} total`);
    }
  }
});

test('alignment table matches the spacing rule', () => {
  for (let v = 1; v <= 10; v++) assert.deepEqual(QR.ALIGNMENT[v], alignmentCentres(v), `v${v}`);
});

test('GF(256) multiply agrees with the shift-and-add definition', () => {
  const slow = (a, b) => { let r = 0; while (b) { if (b & 1) r ^= a; a <<= 1; if (a & 256) a ^= 285; b >>= 1; } return r; };
  for (let a = 0; a < 256; a += 7) for (let b = 0; b < 256; b += 5) assert.equal(QR.gfMul(a, b), slow(a, b));
});

test('generator polynomials match the published ones (as powers of α)', () => {
  const asPowers = (poly) => poly.map((c) => LOGT[c]);
  assert.deepEqual(asPowers(QR.rsGenerator(7)), [87, 229, 146, 149, 238, 102, 21]);
  assert.deepEqual(asPowers(QR.rsGenerator(10)), [251, 67, 46, 61, 118, 70, 64, 94, 32, 45]);
});

test('Reed–Solomon remainders match published examples (1-M)', () => {
  // "HELLO WORLD", alphanumeric, 1-M (the well-known worked example).
  assert.deepEqual(
    QR.rsRemainder([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], 10),
    [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  // "01234567", numeric, 1-M (the example in the standard's annex).
  assert.deepEqual(
    QR.rsRemainder([16, 32, 12, 86, 97, 128, 236, 17, 236, 17, 236, 17, 236, 17, 236, 17], 10),
    [165, 36, 212, 193, 237, 54, 199, 135, 44, 85]);
});

test('data codewords: header, terminator, pad bytes', () => {
  // "Hi" at 1-L: 0100 00000010 01001000 01101001 0000 → 40 24 86 90, then pads.
  const cw = QR.dataCodewords(QR.utf8('Hi'), 1, 'L');
  assert.equal(cw.length, 19);
  assert.deepEqual(cw.slice(0, 4), [0x40, 0x24, 0x86, 0x90]);
  assert.deepEqual(cw.slice(4, 8), [0xEC, 0x11, 0xEC, 0x11]);
  // Full: no room for a terminator or pads.
  const full = QR.dataCodewords(QR.utf8('x'.repeat(17)), 1, 'L');
  assert.equal(full.length, 19);
  // UTF-8, not UTF-16: é is 2 bytes, 😀 is 4.
  assert.deepEqual(QR.utf8('é😀'), [0xC3, 0xA9, 0xF0, 0x9F, 0x98, 0x80]);
});

test('interleaving takes the shorter blocks first, then EC', () => {
  // 5-Q: blocks of 15, 15, 16, 16 data codewords, 18 EC each.
  const data = Array.from({ length: 62 }, (_, i) => i);
  const out = QR.finalCodewords(data, 5, 'Q');
  assert.equal(out.length, 134);
  assert.deepEqual(out.slice(0, 8), [0, 15, 30, 46, 1, 16, 31, 47]);
  // After 15 rounds of four, only the two long blocks are left.
  assert.deepEqual(out.slice(60, 62), [45, 61]);
  // Then EC codeword 0 of each block, codeword 1 of each…
  assert.equal(out[62], QR.rsRemainder(data.slice(0, 15), 18)[0]);
  assert.equal(out[63], QR.rsRemainder(data.slice(15, 30), 18)[0]);
  assert.equal(out[65], QR.rsRemainder(data.slice(46, 62), 18)[0]);
  assert.equal(out[133], QR.rsRemainder(data.slice(46, 62), 18)[17]);
});

// ── Masks and penalties ──────────────────────────────────────────────────

test('penalty rules on hand-checked patterns', () => {
  const n = 21;
  const grid = (f) => Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => f(r, c)));
  // All light: rule 1 = 42 lines × (3 + 16), rule 2 = 20·20·3, rule 4 = 100.
  assert.equal(QR.penalty(grid(() => false)), 42 * 19 + 1200 + 100);
  // Checkerboard: nothing (221 of 441 dark is within 5% of half).
  assert.equal(QR.penalty(grid((r, c) => (r + c) % 2 === 0)), 0);
  // Stripes of 2 columns: rows have no long runs, every column is one run of
  // 21 (19 each), the 2×2 blocks inside each stripe pair (3 each), balance ok.
  const stripes = grid((r, c) => Math.floor(c / 2) % 2 === 0);
  const blocks2 = 20 * 10; // 10 column pairs inside stripes, 20 row pairs
  assert.equal(QR.penalty(stripes), 21 * 19 + blocks2 * 3 + 10 * Math.floor(Math.abs(231 * 20 - 4410) / 441));
});

test('rule 3: the finder-like pattern scores 40, both directions', () => {
  const n = 15;
  // A checkerboard background with one row replaced by 0000 1011101 0000.
  const base = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => (r + c) % 2 === 0));
  const with3 = base.map((row) => row.slice());
  with3[7] = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0].map(Boolean);
  // Two matches (light on the left, light on the right) = 80; that row's
  // runs are all under 5, but it can create runs/blocks in neighbours: count
  // them by comparing against the same row with the pattern broken.
  const broken = base.map((row) => row.slice());
  broken[7] = [0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0].map(Boolean);
  const darkDiff = 1; // with3 has one more dark module than broken
  const d3 = with3.flat().filter(Boolean).length;
  const rule4 = (k) => 10 * Math.floor(Math.abs(k * 20 - n * n * 10) / (n * n));
  assert.equal(QR.penalty(with3) - rule4(d3) - (QR.penalty(broken) - rule4(d3 - darkDiff)), 80);
});

test('the chosen mask has the lowest penalty of the eight', () => {
  for (const [text, level] of [['https://example.com/', 'M'], ['Hello, world! 123', 'Q'], ['x'.repeat(150), 'L']]) {
    const auto = QR.encode(text, { level });
    const scores = [0, 1, 2, 3, 4, 5, 6, 7].map((mask) => QR.encode(text, { level, mask }).penalty);
    assert.equal(auto.penalty, Math.min(...scores));
    assert.equal(auto.mask, scores.indexOf(Math.min(...scores)));
    assert.equal(QR.penalty(auto.modules), auto.penalty);
  }
});

// ── Round trips ──────────────────────────────────────────────────────────

// Deterministic pseudo-random strings (mulberry32) so a failure reproduces.
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ALPHABET = [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 -_.:/?=&%#@!', 'é', 'ü', 'ñ', '€', '中', '文', '😀', '🚀', '\n', '\t'];
function randomText(rand, maxBytes) {
  let s = '';
  for (;;) {
    const ch = ALPHABET[Math.floor(rand() * ALPHABET.length)];
    if (QR.utf8(s + ch).length > maxBytes) return s;
    s += ch;
    if (rand() < 0.02) return s;
  }
}

test('decodes the encoder’s own output: every version, level and mask', () => {
  const rand = rng(12345);
  let checked = 0;
  for (let v = 1; v <= 10; v++) {
    for (const level of QR.LEVELS) {
      for (let mask = 0; mask < 8; mask++) {
        // Lengths that force exactly this version: above the previous
        // version's capacity, up to this one's.
        const lo = v === 1 ? 0 : QR.capacity(v - 1, level) + 1;
        const hi = QR.capacity(v, level);
        const target = lo + Math.floor(rand() * (hi - lo + 1));
        let text = randomText(rand, target);
        while (QR.utf8(text).length < lo) text += 'a';
        const qr = QR.encode(text, { level, mask });
        assert.equal(qr.version, v, `${v}${level}${mask} len ${QR.utf8(text).length}`);
        const out = decode(qr.modules);
        assert.deepEqual([out.version, out.level, out.mask, out.text], [v, level, mask, text]);
        checked++;
      }
    }
  }
  assert.equal(checked, 320);
});

test('decodes 500 random strings with the automatic mask', () => {
  const rand = rng(987);
  for (let k = 0; k < 500; k++) {
    const level = QR.LEVELS[k % 4];
    const text = randomText(rand, QR.capacity(10, level));
    const qr = QR.encode(text, { level });
    const out = decode(qr.modules);
    assert.equal(out.text, text);
    assert.equal(out.level, level);
    // The smallest version that fits.
    assert.ok(qr.version === 1 || QR.capacity(qr.version - 1, level) < QR.utf8(text).length);
  }
});

test('edge cases: empty, exact capacity, one byte over, too long', () => {
  assert.equal(decode(QR.encode('').modules).text, '');
  for (const level of QR.LEVELS) {
    for (let v = 1; v <= 10; v++) {
      const cap = QR.capacity(v, level);
      const full = QR.encode('z'.repeat(cap), { level });
      assert.equal(full.version, v);
      assert.equal(decode(full.modules).text.length, cap);
      if (v < 10) assert.equal(QR.encode('z'.repeat(cap + 1), { level }).version, v + 1);
    }
    const max = QR.capacity(10, level);
    assert.throws(() => QR.encode('z'.repeat(max + 1), { level }), (e) => e instanceof RangeError && e.max === max && e.bytes === max + 1);
  }
  // Multi-byte characters count as their UTF-8 bytes.
  assert.throws(() => QR.encode('😀'.repeat(68), { level: 'L' }), RangeError); // 272 bytes
  assert.equal(decode(QR.encode('😀'.repeat(67), { level: 'L' }).modules).text, '😀'.repeat(67));
  // minVersion and a bad level.
  assert.equal(QR.encode('hi', { minVersion: 7 }).version, 7);
  assert.equal(decode(QR.encode('hi', { minVersion: 7 }).modules).text, 'hi');
  assert.equal(QR.encode('hi', { level: 'X' }).level, 'M');
});

test('SVG draws exactly the dark modules, inside a quiet zone', () => {
  const qr = QR.encode('https://example.com/svg?check=1', { level: 'H' });
  const svg = QR.toSvg(qr);
  const full = qr.size + 8;
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + full + ' ' + full + '"'));
  assert.ok(!/<script|on\w+=/i.test(svg));
  const d = svg.match(/ d="([^"]*)"/)[1];
  const drawn = Array.from({ length: full }, () => new Array(full).fill(false));
  for (const [, x, y, w] of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)) {
    for (let i = 0; i < Number(w); i++) {
      assert.equal(drawn[y][Number(x) + i], false, 'no overlap');
      drawn[y][Number(x) + i] = true;
    }
  }
  assert.equal(d.replace(/M\d+ \d+h(\d+)v1h-\1z/g, ''), '', 'only run commands');
  for (let r = 0; r < full; r++) for (let c = 0; c < full; c++) {
    const inside = r >= 4 && c >= 4 && r < qr.size + 4 && c < qr.size + 4;
    assert.equal(drawn[r][c], inside && qr.modules[r - 4][c - 4], `${r},${c}`);
  }
});

test('the decoder is strict: one wrong module anywhere is caught', () => {
  const qr = QR.encode('strict decoder check', { level: 'Q' });
  const flip = (r, c) => qr.modules.map((row, i) => row.map((v, j) => (i === r && j === c ? !v : v)));
  const fn = functionMap(qr.version);
  let tried = 0;
  for (let r = 0; r < qr.size; r++) for (let c = 0; c < qr.size; c++) {
    if (fn[r][c] && !(r === 8 || c === 8)) continue; // finders/timing/alignment aren't read back except format cells
    assert.throws(() => decode(flip(r, c)), undefined, `${r},${c}`);
    tried++;
  }
  assert.ok(tried > 300, String(tried));
});
