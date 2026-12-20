// A QR code encoder (ISO/IEC 18004), written for this app, with no DOM so
// test/ can require() it. In the browser it's window.QR.
//
// Scope: byte mode (the text as UTF-8), versions 1–10 (21×21 to 57×57
// modules, up to 271 bytes at level L), all four error-correction levels.
// The smallest version that fits is chosen.
//
// The steps, in order:
//  1. Data bits: mode 0100, the byte count (8 bits, 16 from version 10), the
//     bytes, then up to four 0 bits, 0s to a whole byte, and the pad bytes
//     0xEC 0x11 alternating to fill the version's data capacity.
//  2. Split the data codewords into the blocks the version and level call for
//     (BLOCKS), and give each block its Reed–Solomon error-correction
//     codewords: the remainder of data(x)·x^n divided by the generator
//     (x − α^0)(x − α^1)…(x − α^(n−1)) over GF(256), whose field polynomial is
//     x^8 + x^4 + x^3 + x^2 + 1 (0x11D) with α = 2.
//  3. Interleave: the first data codeword of every block, then the second…
//     (the shorter blocks run out first), then the EC codewords the same way.
//  4. Draw the function patterns (finders, separators, timing, alignment,
//     the dark module, and room for format and version information), then
//     lay the codewords in two-module-wide columns, zigzagging up and down
//     from the bottom-right corner and skipping the vertical timing column.
//  5. Try all 8 masks. Each XORs the data area (never the function patterns)
//     with a fixed pattern; the format information (level + mask, BCH(15,5)
//     coded with 0x537, XOR 0x5412) is drawn for it, and the result is scored
//     with the four standard penalty rules. The lowest score wins (ties: the
//     lower mask number).
//  6. Versions 7+ also carry version information: BCH(18,6) with 0x1F25.
(function (root) {
  const LEVELS = ['L', 'M', 'Q', 'H'];
  // The level's two bits in the format information. Not in L-M-Q-H order.
  const LEVEL_BITS = { L: 1, M: 0, Q: 3, H: 2 };

  // Per version, per level (L, M, Q, H): [EC codewords per block,
  // blocks in group 1, data codewords each, blocks in group 2, data each].
  // From the standard's table 9.
  const BLOCKS = {
    1: [[7, 1, 19], [10, 1, 16], [13, 1, 13], [17, 1, 9]],
    2: [[10, 1, 34], [16, 1, 28], [22, 1, 22], [28, 1, 16]],
    3: [[15, 1, 55], [26, 1, 44], [18, 2, 17], [22, 2, 13]],
    4: [[20, 1, 80], [18, 2, 32], [26, 2, 24], [16, 4, 9]],
    5: [[26, 1, 108], [24, 2, 43], [18, 2, 15, 2, 16], [22, 2, 11, 2, 12]],
    6: [[18, 2, 68], [16, 4, 27], [24, 4, 19], [28, 4, 15]],
    7: [[20, 2, 78], [18, 4, 31], [18, 2, 14, 4, 15], [26, 4, 13, 1, 14]],
    8: [[24, 2, 97], [22, 2, 38, 2, 39], [22, 4, 18, 2, 19], [26, 4, 14, 2, 15]],
    9: [[30, 2, 116], [22, 3, 36, 2, 37], [20, 4, 16, 4, 17], [24, 4, 12, 4, 13]],
    10: [[18, 2, 68, 2, 69], [26, 4, 43, 1, 44], [24, 6, 19, 2, 20], [28, 6, 15, 2, 16]]
  };
  const MAX_VERSION = 10;

  // Alignment pattern centres (rows and columns), from the standard's annex E.
  const ALIGNMENT = {
    1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
    7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50]
  };

  // ── GF(256) and Reed–Solomon ────────────────────────────────────────────
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function () {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11D;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gfMul(a, b) {
    return a && b ? EXP[LOG[a] + LOG[b]] : 0;
  }

  // Generator polynomial of the given degree, coefficients from the highest
  // power down, the leading 1 left out.
  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      // Multiply by (x + α^i): subtraction is XOR in GF(2^8).
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], EXP[i]);
      }
      poly = next;
    }
    return poly.slice(1);
  }

  // The EC codewords for one block: data·x^degree mod generator.
  function rsRemainder(data, degree) {
    const gen = rsGenerator(degree);
    const rem = new Array(degree).fill(0);
    data.forEach(function (byte) {
      const factor = byte ^ rem.shift();
      rem.push(0);
      for (let i = 0; i < degree; i++) rem[i] ^= gfMul(gen[i], factor);
    });
    return rem;
  }

  // ── Capacity ────────────────────────────────────────────────────────────
  function blockInfo(version, level) {
    const b = BLOCKS[version][LEVELS.indexOf(level)];
    const groups = [[b[1], b[2]]];
    if (b[3]) groups.push([b[3], b[4]]);
    const data = groups.reduce(function (s, g) { return s + g[0] * g[1]; }, 0);
    const blocks = groups.reduce(function (s, g) { return s + g[0]; }, 0);
    return { ec: b[0], groups: groups, dataCodewords: data, totalCodewords: data + blocks * b[0] };
  }

  function countBits(version) {
    return version < 10 ? 8 : 16;
  }

  // The most bytes a version and level can hold in byte mode.
  function capacity(version, level) {
    return Math.floor((blockInfo(version, level).dataCodewords * 8 - 4 - countBits(version)) / 8);
  }

  function utf8(text) {
    return Array.from(new TextEncoder().encode(String(text)));
  }

  // ── Format and version information ──────────────────────────────────────
  function formatBits(level, mask) {
    const data = (LEVEL_BITS[level] << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    return ((data << 10) | rem) ^ 0x5412;
  }

  function versionBits(version) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
    return (version << 12) | rem;
  }

  // ── Codewords ───────────────────────────────────────────────────────────
  function dataCodewords(bytes, version, level) {
    const info = blockInfo(version, level);
    const bits = [];
    const put = function (value, length) {
      for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
    };
    put(4, 4);
    put(bytes.length, countBits(version));
    bytes.forEach(function (b) { put(b, 8); });
    const room = info.dataCodewords * 8;
    put(0, Math.min(4, room - bits.length));
    put(0, (8 - bits.length % 8) % 8);
    const out = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      out.push(byte);
    }
    for (let pad = 0xEC; out.length < info.dataCodewords; pad ^= 0xEC ^ 0x11) out.push(pad);
    return out;
  }

  // Data codewords → blocks → EC → interleaved final sequence.
  function finalCodewords(data, version, level) {
    const info = blockInfo(version, level);
    const blocks = [];
    let at = 0;
    info.groups.forEach(function (g) {
      for (let i = 0; i < g[0]; i++) {
        const d = data.slice(at, at + g[1]);
        at += g[1];
        blocks.push({ data: d, ec: rsRemainder(d, info.ec) });
      }
    });
    const out = [];
    const longest = Math.max.apply(null, blocks.map(function (b) { return b.data.length; }));
    for (let i = 0; i < longest; i++) blocks.forEach(function (b) { if (i < b.data.length) out.push(b.data[i]); });
    for (let i = 0; i < info.ec; i++) blocks.forEach(function (b) { out.push(b.ec[i]); });
    return out;
  }

  // ── The matrix ──────────────────────────────────────────────────────────
  const MASKS = [
    function (r, c) { return (r + c) % 2 === 0; },
    function (r) { return r % 2 === 0; },
    function (r, c) { return c % 3 === 0; },
    function (r, c) { return (r + c) % 3 === 0; },
    function (r, c) { return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0; },
    function (r, c) { return (r * c) % 2 + (r * c) % 3 === 0; },
    function (r, c) { return ((r * c) % 2 + (r * c) % 3) % 2 === 0; },
    function (r, c) { return ((r + c) % 2 + (r * c) % 3) % 2 === 0; }
  ];

  function Grid(size) {
    this.size = size;
    this.dark = [];
    this.fn = [];
    for (let r = 0; r < size; r++) {
      this.dark.push(new Array(size).fill(false));
      this.fn.push(new Array(size).fill(false));
    }
  }
  Grid.prototype.setFn = function (r, c, dark) {
    this.dark[r][c] = !!dark;
    this.fn[r][c] = true;
  };

  function drawFinder(g, top, left) {
    // 7×7 rings plus the 1-module light separator around them.
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || c < 0 || r >= g.size || c >= g.size) continue;
        const ring = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        g.setFn(r, c, ring !== 2 && ring !== 4);
      }
    }
  }

  function drawFunctionPatterns(g, version) {
    const size = g.size;
    drawFinder(g, 0, 0);
    drawFinder(g, 0, size - 7);
    drawFinder(g, size - 7, 0);
    for (let i = 8; i < size - 8; i++) {
      g.setFn(6, i, i % 2 === 0);
      g.setFn(i, 6, i % 2 === 0);
    }
    const centres = ALIGNMENT[version];
    const last = centres.length - 1;
    centres.forEach(function (r, i) {
      centres.forEach(function (c, j) {
        // Not on top of a finder.
        if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) g.setFn(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
        }
      });
    });
    drawFormat(g, 0); // reserve the area; redrawn for each mask
    if (version >= 7) {
      const bits = versionBits(version);
      for (let i = 0; i < 18; i++) {
        const bit = (bits >>> i) & 1;
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        g.setFn(b, a, bit); // top right: 6 rows × 3 columns
        g.setFn(a, b, bit); // bottom left: 3 rows × 6 columns
      }
    }
  }

  // Format information: bit 0 is the least significant of the 15.
  function drawFormat(g, bits) {
    const size = g.size;
    const bit = function (i) { return (bits >>> i) & 1; };
    // Around the top-left finder: down column 8, then left along row 8.
    for (let i = 0; i <= 5; i++) g.setFn(i, 8, bit(i));
    g.setFn(7, 8, bit(6));
    g.setFn(8, 8, bit(7));
    g.setFn(8, 7, bit(8));
    for (let i = 9; i < 15; i++) g.setFn(8, 14 - i, bit(i));
    // The copy: along row 8 under the top-right finder, and up column 8
    // beside the bottom-left one.
    for (let i = 0; i < 8; i++) g.setFn(8, size - 1 - i, bit(i));
    for (let i = 8; i < 15; i++) g.setFn(size - 15 + i, 8, bit(i));
    g.setFn(size - 8, 8, true); // the dark module, always dark
  }

  function placeData(g, codewords) {
    const size = g.size;
    let i = 0;
    const total = codewords.length * 8;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5; // the vertical timing pattern
      const upward = ((right + 1) & 2) === 0;
      for (let v = 0; v < size; v++) {
        const r = upward ? size - 1 - v : v;
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          if (g.fn[r][c]) continue;
          // Leftover "remainder bits" stay 0 (light) before masking.
          if (i < total) g.dark[r][c] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
    }
  }

  function applyMask(g, mask) {
    const f = MASKS[mask];
    for (let r = 0; r < g.size; r++) {
      for (let c = 0; c < g.size; c++) if (!g.fn[r][c] && f(r, c)) g.dark[r][c] = !g.dark[r][c];
    }
  }

  // ── Penalty score (lower is better) ─────────────────────────────────────
  const FINDER_LIKE = [
    [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0],
    [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1]
  ];

  function lineScore(line) {
    let score = 0;
    // Rule 1: 5+ in a row of one color: 3, plus 1 for each beyond 5.
    let run = 1;
    for (let i = 1; i <= line.length; i++) {
      if (i < line.length && line[i] === line[i - 1]) {
        run++;
      } else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    // Rule 3: dark-light-dark×3-light-dark with four light on one side: 40.
    for (let i = 0; i + 11 <= line.length; i++) {
      FINDER_LIKE.forEach(function (p) {
        for (let k = 0; k < 11; k++) if (line[i + k] !== p[k]) return;
        score += 40;
      });
    }
    return score;
  }

  // modules: rows of booleans (true = dark).
  function penalty(modules) {
    const size = modules.length;
    const rows = modules.map(function (row) { return row.map(Number); });
    let score = 0;
    for (let r = 0; r < size; r++) score += lineScore(rows[r]);
    for (let c = 0; c < size; c++) score += lineScore(rows.map(function (row) { return row[c]; }));
    // Rule 2: every 2×2 block of one color: 3.
    for (let r = 0; r + 1 < size; r++) {
      for (let c = 0; c + 1 < size; c++) {
        const v = rows[r][c];
        if (rows[r][c + 1] === v && rows[r + 1][c] === v && rows[r + 1][c + 1] === v) score += 3;
      }
    }
    // Rule 4: 10 for every full 5% the dark share is away from 50%.
    let dark = 0;
    rows.forEach(function (row) { row.forEach(function (v) { dark += v; }); });
    const total = size * size;
    score += 10 * Math.floor(Math.abs(dark * 20 - total * 10) / total);
    return score;
  }

  // ── Encode ──────────────────────────────────────────────────────────────
  // Returns { version, level, mask, size, modules, bytes }, modules being rows
  // of booleans (true = dark), no quiet zone. Options: level ('L', 'M', 'Q',
  // 'H'; default M), mask (0–7 to force one; default: the best),
  // minVersion (default 1). Throws a RangeError (with .bytes and .max) if the
  // text doesn't fit in version 10.
  function encode(text, options) {
    const o = options || {};
    const level = LEVELS.indexOf(o.level) >= 0 ? o.level : 'M';
    const bytes = utf8(text);
    const minVersion = Math.min(MAX_VERSION, Math.max(1, Math.floor(o.minVersion) || 1));
    let version = minVersion;
    while (version <= MAX_VERSION && capacity(version, level) < bytes.length) version++;
    if (version > MAX_VERSION) {
      const err = new RangeError('Too long: ' + bytes.length + ' bytes, at most ' + capacity(MAX_VERSION, level) + ' at level ' + level + '.');
      err.bytes = bytes.length;
      err.max = capacity(MAX_VERSION, level);
      throw err;
    }

    const codewords = finalCodewords(dataCodewords(bytes, version, level), version, level);
    const size = 17 + 4 * version;
    const base = new Grid(size);
    drawFunctionPatterns(base, version);
    placeData(base, codewords);

    const forced = Number.isInteger(o.mask) && o.mask >= 0 && o.mask < 8 ? o.mask : -1;
    let best = null;
    for (let mask = 0; mask < 8; mask++) {
      if (forced >= 0 && mask !== forced) continue;
      const g = new Grid(size);
      g.dark = base.dark.map(function (row) { return row.slice(); });
      g.fn = base.fn;
      applyMask(g, mask);
      drawFormat(g, formatBits(level, mask));
      const score = penalty(g.dark);
      if (!best || score < best.score) best = { mask: mask, score: score, modules: g.dark };
    }
    return { version: version, level: level, mask: best.mask, penalty: best.score, size: size, modules: best.modules, bytes: bytes.length };
  }

  // An SVG document for the code, dark runs merged into one path, with a
  // quiet zone of `border` modules (default 4, the standard's minimum).
  function toSvg(qr, border) {
    const b = border === undefined ? 4 : border;
    const full = qr.size + 2 * b;
    let d = '';
    qr.modules.forEach(function (row, r) {
      for (let c = 0; c < qr.size; c++) {
        if (!row[c]) continue;
        let run = 1;
        while (c + run < qr.size && row[c + run]) run++;
        d += 'M' + (c + b) + ' ' + (r + b) + 'h' + run + 'v1h-' + run + 'z';
        c += run - 1;
      }
    });
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + full + ' ' + full + '" width="' + full * 10 + '" height="' + full * 10 + '" shape-rendering="crispEdges">' +
      '<rect width="100%" height="100%" fill="#fff"/><path fill="#000" d="' + d + '"/></svg>\n';
  }

  const api = {
    LEVELS: LEVELS,
    MAX_VERSION: MAX_VERSION,
    BLOCKS: BLOCKS,
    ALIGNMENT: ALIGNMENT,
    gfMul: gfMul,
    rsGenerator: rsGenerator,
    rsRemainder: rsRemainder,
    blockInfo: blockInfo,
    capacity: capacity,
    utf8: utf8,
    formatBits: formatBits,
    versionBits: versionBits,
    dataCodewords: dataCodewords,
    finalCodewords: finalCodewords,
    penalty: penalty,
    encode: encode,
    toSvg: toSvg
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QR = api;
})(this);
