// Color conversions, parsing and WCAG contrast: no DOM, so the tests in
// test/ can load it with require(). In the browser it's window.ColorMath.
//
// A color is { r, g, b } with integer channels 0–255 (8-bit sRGB, what
// <input type="color"> and hex can hold). HSL and OKLCH are views of it:
// parsing either one rounds back to 8-bit sRGB.
//
// OKLCH is OKLab (Björn Ottosson, 2020) in polar form, with the matrices
// from CSS Color 4. A typed OKLCH color outside sRGB is brought in by
// lowering its chroma (same lightness and hue) until it fits, the way
// browsers map gamut, and the result says it was adjusted.
//
// Contrast is WCAG 2.x: relative luminance from linearized sRGB, ratio
// (L1 + 0.05) / (L2 + 0.05). The linearization threshold is 0.04045 (the
// sRGB standard; WCAG 2.0's 0.03928 differs only for values no 8-bit
// channel can take).
(function (root) {
  function clamp(x, lo, hi) { return Math.min(hi, Math.max(lo, x)); }

  function rgb(r, g, b) {
    return { r: Math.round(clamp(r, 0, 255)), g: Math.round(clamp(g, 0, 255)), b: Math.round(clamp(b, 0, 255)) };
  }

  // Trim a fixed-decimals number: 46.70 → "46.7", 0.0 → "0".
  function num(x, decimals) {
    const s = x.toFixed(decimals);
    const t = s.indexOf('.') < 0 ? s : s.replace(/0+$/, '').replace(/\.$/, '');
    return t === '-0' ? '0' : t;
  }

  // ── Hex ─────────────────────────────────────────────────────────────────
  function toHex(c) {
    return '#' + [c.r, c.g, c.b].map(function (v) { return v.toString(16).padStart(2, '0'); }).join('');
  }

  // "#abc", "abc", "#aabbcc", "AABBCC", " #aabbcc ". Alpha forms are refused:
  // nothing here can show transparency.
  function parseHex(text) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(text || '').trim());
    if (!m) return null;
    let h = m[1];
    if (h.length === 3) h = h.replace(/./g, '$&$&');
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }

  // The numbers inside "name( a, b, c )", "a b c", "a, b, c" or
  // "a / b / c"-free variants: returns ['a', 'b', 'c'] (with any %/deg kept)
  // or null. `names` are the function names accepted ("rgb", "rgba").
  function args(text, names) {
    let s = String(text || '').trim().toLowerCase();
    const fn = /^([a-z]+)\((.*)\)$/.exec(s);
    if (fn) {
      if (names.indexOf(fn[1]) < 0) return null;
      s = fn[2];
    }
    if (s.indexOf('/') >= 0) return null; // alpha
    const parts = s.split(/[\s,]+/).filter(Boolean);
    if (parts.length !== 3) return null;
    if (!parts.every(function (p) { return /^[+-]?(\d+\.?\d*|\.\d+)(%|deg)?$/.test(p); })) return null;
    return parts;
  }

  function value(part) { return parseFloat(part); }
  function isPct(part) { return /%$/.test(part); }

  // ── RGB ─────────────────────────────────────────────────────────────────
  function toRgbString(c) {
    return 'rgb(' + c.r + ', ' + c.g + ', ' + c.b + ')';
  }

  // "rgb(255, 0, 0)", "rgb(255 0 0)", "255,0,0", "rgb(100% 0% 0%)".
  // Each channel 0–255 (or 0–100%); anything outside is refused.
  function parseRgb(text) {
    const p = args(text, ['rgb', 'rgba']);
    if (!p || p.some(function (x) { return /deg$/.test(x); })) return null;
    const v = p.map(function (x) { return isPct(x) ? value(x) * 255 / 100 : value(x); });
    if (v.some(function (x) { return x < 0 || x > 255.0001; })) return null;
    return rgb(v[0], v[1], v[2]);
  }

  // ── HSL ─────────────────────────────────────────────────────────────────
  function toHsl(c) {
    const r = c.r / 255, g = c.g / 255, b = c.b / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;
    let h = 0, s = 0;
    if (d > 0) {
      s = d / (1 - Math.abs(2 * l - 1));
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    return { h: h, s: s * 100, l: l * 100 };
  }

  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360;
    s = clamp(s, 0, 100) / 100;
    l = clamp(l, 0, 100) / 100;
    function f(n) {
      const k = (n + h / 30) % 12;
      const a = s * Math.min(l, 1 - l);
      return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    }
    return rgb(f(0) * 255, f(8) * 255, f(4) * 255);
  }

  function toHslString(c) {
    const v = toHsl(c);
    return 'hsl(' + num(v.h, 1) + ', ' + num(v.s, 1) + '%, ' + num(v.l, 1) + '%)';
  }

  // "hsl(120, 100%, 25%)", "hsl(120deg 100% 25%)", "120 100 25". The hue
  // wraps; saturation and lightness must be 0–100.
  function parseHsl(text) {
    const p = args(text, ['hsl', 'hsla']);
    if (!p || isPct(p[0]) || /deg$/.test(p[1]) || /deg$/.test(p[2])) return null;
    const s = value(p[1]), l = value(p[2]);
    if (s < 0 || s > 100 || l < 0 || l > 100) return null;
    return hslToRgb(value(p[0]), s, l);
  }

  // ── OKLab / OKLCH ───────────────────────────────────────────────────────
  function toLinear(v) {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }

  function fromLinear(x) {
    const v = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
    return v * 255;
  }

  function toOklab(c) {
    const r = toLinear(c.r), g = toLinear(c.g), b = toLinear(c.b);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return {
      L: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
      a: 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
      b: 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
    };
  }

  // OKLab → linear sRGB, unclamped (may leave 0–1: out of gamut).
  function oklabToLinear(L, a, b) {
    const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
    const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
    const s = Math.pow(L - 0.0894841775 * a - 1.2914855480 * b, 3);
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    ];
  }

  function toOklch(c) {
    const lab = toOklab(c);
    const C = Math.sqrt(lab.a * lab.a + lab.b * lab.b);
    let h = Math.atan2(lab.b, lab.a) * 180 / Math.PI;
    if (h < 0) h += 360;
    // Greys have no hue; report 0 rather than rounding noise.
    if (C < 2e-4) return { l: lab.L, c: 0, h: 0 };
    return { l: lab.L, c: C, h: h };
  }

  function lchLinear(l, c, h) {
    const rad = h * Math.PI / 180;
    return oklabToLinear(l, c * Math.cos(rad), c * Math.sin(rad));
  }

  // In gamut if every channel rounds to 0–255. The half-step of slack
  // matters: an sRGB color on the gamut's edge, written with a rounded hue,
  // lands a hair outside, and lowering chroma along a hue line (which curves
  // through RGB) can take a long way to come back in: #000063 would turn
  // into #000c58 instead of round-tripping.
  function inGamut(lin) {
    return lin.every(function (x) {
      const v = fromLinear(x);
      return v >= -0.5 && v < 255.5;
    });
  }

  // OKLCH → { color, adjusted }. Out of sRGB: bisect the chroma down until
  // it fits. Lightness outside 0–1 is clamped first (black / white).
  function oklchToRgb(l, c, h) {
    l = clamp(l, 0, 1);
    c = Math.max(0, c);
    let lin = lchLinear(l, c, h);
    let adjusted = false;
    if (!inGamut(lin)) {
      adjusted = true;
      let lo = 0, hi = c;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (inGamut(lchLinear(l, mid, h))) lo = mid; else hi = mid;
      }
      lin = lchLinear(l, lo, h);
    }
    const color = rgb(fromLinear(clamp(lin[0], 0, 1)), fromLinear(clamp(lin[1], 0, 1)), fromLinear(clamp(lin[2], 0, 1)));
    return { color: color, adjusted: adjusted };
  }

  function toOklchString(c) {
    const v = toOklch(c);
    return 'oklch(' + num(v.l * 100, 2) + '% ' + num(v.c, 4) + ' ' + num(v.h, 2) + ')';
  }

  // "oklch(62.8% 0.2577 29.23)", "oklch(0.628 0.2577 29.23)",
  // "62.8 0.2577 29.23deg". Lightness as a fraction 0–1 or a percentage
  // (a bare number above 1 is read as a percentage); chroma as a number or
  // a percentage of 0.4 (CSS's reference range). Returns
  // { color, adjusted } or null.
  function parseOklch(text) {
    const p = args(text, ['oklch']);
    if (!p || /deg$/.test(p[0]) || /deg$/.test(p[1]) || isPct(p[2])) return null;
    let l = value(p[0]);
    l = isPct(p[0]) || l > 1 ? l / 100 : l;
    const c = isPct(p[1]) ? value(p[1]) / 100 * 0.4 : value(p[1]);
    if (l < 0 || l > 1 || c < 0) return null;
    return oklchToRgb(l, c, value(p[2]));
  }

  // ── Contrast (WCAG 2.x) ─────────────────────────────────────────────────
  function luminance(c) {
    return 0.2126 * toLinear(c.r) + 0.7152 * toLinear(c.g) + 0.0722 * toLinear(c.b);
  }

  function contrast(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  const THRESHOLDS = [3, 4.5, 7];

  // "4.48": two decimals, except a ratio just under a threshold never shows
  // as reaching it (4.497 reads "4.49", not "4.50", because it fails AA).
  function ratioText(ratio) {
    let s = ratio.toFixed(2);
    THRESHOLDS.forEach(function (t) {
      if (ratio < t && Number(s) >= t) s = (Math.floor(ratio * 100) / 100).toFixed(2);
    });
    return s.replace(/\.?0+$/, '') || '0';
  }

  // Pass/fail for each WCAG 2.x text level. "Large" is 18pt (24px) or 14pt
  // (about 18.66px) bold.
  function grades(ratio) {
    return {
      aaNormal: ratio >= 4.5,
      aaLarge: ratio >= 3,
      aaaNormal: ratio >= 7,
      aaaLarge: ratio >= 4.5
    };
  }

  // ── Palette ─────────────────────────────────────────────────────────────
  // sRGB mix: t = 0 → a, t = 1 → b. The classic tint (toward white) and
  // shade (toward black).
  function mix(a, b, t) {
    return rgb(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t);
  }

  const WHITE = { r: 255, g: 255, b: 255 };
  const BLACK = { r: 0, g: 0, b: 0 };

  // Nine swatches, lightest first: four tints (80, 60, 40, 20% white), the
  // color itself, four shades (20, 40, 60, 80% black).
  function palette(c) {
    const out = [];
    [0.8, 0.6, 0.4, 0.2].forEach(function (t) { out.push({ color: mix(c, WHITE, t), kind: 'tint', amount: t }); });
    out.push({ color: rgb(c.r, c.g, c.b), kind: 'base', amount: 0 });
    [0.2, 0.4, 0.6, 0.8].forEach(function (t) { out.push({ color: mix(c, BLACK, t), kind: 'shade', amount: t }); });
    return out;
  }

  // Black or white, whichever reads better on c (for labels on swatches).
  function readableOn(c) {
    return contrast(c, BLACK) >= contrast(c, WHITE) ? BLACK : WHITE;
  }

  // Any notation in any field: the field's own format first (so "10 20 30"
  // in the HSL field is HSL), then anything unambiguous: "#hex", or a
  // function form like "rgb(…)", "hsl(…)", "oklch(…)". Returns
  // { color, adjusted } or null.
  function parseAny(text, prefer) {
    const parsers = { hex: parseHex, rgb: parseRgb, hsl: parseHsl, oklch: parseOklch };
    function wrap(fmt, t) {
      const r = parsers[fmt](t);
      if (!r) return null;
      return fmt === 'oklch' ? r : { color: r, adjusted: false };
    }
    const own = prefer && parsers[prefer] ? wrap(prefer, text) : null;
    if (own) return own;
    // Bare hex only counts in a hex field: "255" typed into RGB is the start
    // of "255 0 0", not #225555. Elsewhere hex needs its "#".
    const hex = /^\s*#/.test(String(text || '')) ? parseHex(text) : null;
    if (hex) return { color: hex, adjusted: false };
    const fn = /^\s*([a-z]+)a?\(/i.exec(String(text || ''));
    const name = fn && fn[1].toLowerCase().replace(/a$/, '');
    return name && parsers[name] ? wrap(name, text) : null;
  }

  function same(a, b) { return !!a && !!b && a.r === b.r && a.g === b.g && a.b === b.b; }

  const api = {
    toHex: toHex, parseHex: parseHex,
    toRgbString: toRgbString, parseRgb: parseRgb,
    toHsl: toHsl, hslToRgb: hslToRgb, toHslString: toHslString, parseHsl: parseHsl,
    toOklab: toOklab, toOklch: toOklch, oklchToRgb: oklchToRgb, toOklchString: toOklchString, parseOklch: parseOklch,
    luminance: luminance, contrast: contrast, ratioText: ratioText, grades: grades,
    mix: mix, palette: palette, readableOn: readableOn, same: same, parseAny: parseAny
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ColorMath = api;
})(this);
