// JSON parsing and formatting for the JSON tool: no DOM, so the tests in
// test/ can load it with require(). In the browser it's window.JsonTool.
//
// Why not JSON.parse + JSON.stringify:
// - Error positions. Chrome, Firefox, Safari and node word their errors
//   differently, and not all of them give a position. This parser knows
//   exactly where it stopped, so line and column are computed here, the
//   same in every browser.
// - Fidelity. JSON.parse turns 12345678901234567890 into 12345678901234567000
//   and 1.0 into 1, and keeps only the last of two equal keys. Here numbers
//   and strings stay exactly as written (formatting only changes whitespace),
//   and duplicate keys are kept.
//
// The tree is small plain objects: { t: 'o', k: [raw keys], v: [values] },
// { t: 'a', v: [values] }, and scalars are their raw source text (a string
// like '"a\\u00e9"', '1e3', 'true').
(function (root) {
  const MAX_DEPTH = 2000;

  function ParseError(message, offset) {
    this.message = message;
    this.offset = offset;
  }

  const NUMBER = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
  const WORD = /[A-Za-z_$][A-Za-z0-9_$]*/y;

  function describe(ch) {
    if (ch === undefined) return 'end of input';
    if (ch === '\n' || ch === '\r') return 'a line break';
    if (ch === '\t') return 'a tab';
    const cp = ch.codePointAt(0);
    if (cp < 0x20) return 'control character U+' + cp.toString(16).toUpperCase().padStart(4, '0');
    return '\'' + ch + '\'';
  }

  function parse(text) {
    text = String(text);
    let i = 0;
    const n = text.length;
    if (text.charCodeAt(0) === 0xfeff) i = 1; // a byte-order mark is harmless here

    function ws() {
      for (;;) {
        const c = text.charCodeAt(i);
        if (c === 32 || c === 10 || c === 13 || c === 9) i++;
        else return;
      }
    }

    function fail(message, at) {
      throw new ParseError(message, at === undefined ? i : at);
    }

    // What's wrong with the character at i, when a value was expected there.
    function badValue() {
      const ch = text[i];
      if (ch === undefined) fail('Unexpected end of input: expected a value');
      if (ch === '\'') fail('Strings must use double quotes, not single quotes');
      if (ch === '/') fail('Comments are not allowed in JSON');
      if (ch === '}' || ch === ']') fail('Unexpected ' + describe(ch) + ': expected a value');
      WORD.lastIndex = i;
      const m = WORD.exec(text);
      if (m) {
        const w = m[0];
        if (w === 'NaN' || w === 'Infinity' || w === 'undefined') fail(w + ' is not valid JSON: use null or a number');
        if (w === 'True' || w === 'False' || w === 'None' || w === 'Null' || w === 'TRUE' || w === 'FALSE' || w === 'NULL') {
          fail('Unexpected \'' + w + '\': JSON literals are lowercase (true, false, null)');
        }
        fail('Unexpected \'' + w + '\': text must be in double quotes');
      }
      if (ch === '+' || ch === '.' || ch === '-' || (ch >= '0' && ch <= '9')) fail('Invalid number');
      fail('Unexpected ' + describe(ch) + ': expected a value');
    }

    function string() {
      const start = i;
      i++; // opening quote
      for (;;) {
        const c = text.charCodeAt(i);
        if (c === 34) { i++; return text.slice(start, i); }
        if (c === 92) {
          const e = text[i + 1];
          if (e === 'u') {
            if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) fail('Invalid \\u escape: expected four hex digits');
            i += 6;
          } else if (e !== undefined && '"\\/bfnrt'.indexOf(e) !== -1) {
            i += 2;
          } else if (e === undefined) {
            fail('Unterminated string', start);
          } else {
            fail('Invalid escape \\' + e + ' in a string', i);
          }
          continue;
        }
        if (i >= n) fail('Unterminated string: no closing quote', start);
        if (c < 0x20) {
          if (c === 10 || c === 13) fail('Unterminated string: line break before the closing quote (use \\n inside a string)');
          fail('Unescaped ' + describe(text[i]) + ' in a string');
        }
        i++;
      }
    }

    function value(depth) {
      if (depth > MAX_DEPTH) fail('Nested deeper than ' + MAX_DEPTH + ' levels');
      const c = text[i];
      if (c === '{') return object(depth);
      if (c === '[') return array(depth);
      if (c === '"') return string();
      if (c === '-' || (c >= '0' && c <= '9')) {
        NUMBER.lastIndex = i;
        const m = NUMBER.exec(text);
        if (!m) fail('Invalid number');
        const end = i + m[0].length;
        const next = text[end];
        if (next !== undefined && /[0-9.eE+\-xXa-zA-Z]/.test(next)) fail('Invalid number', i);
        i = end;
        return m[0];
      }
      if (text.startsWith('true', i) && !/[A-Za-z0-9_$]/.test(text[i + 4] || '')) { i += 4; return 'true'; }
      if (text.startsWith('false', i) && !/[A-Za-z0-9_$]/.test(text[i + 5] || '')) { i += 5; return 'false'; }
      if (text.startsWith('null', i) && !/[A-Za-z0-9_$]/.test(text[i + 4] || '')) { i += 4; return 'null'; }
      return badValue();
    }

    function object(depth) {
      const node = { t: 'o', k: [], v: [] };
      let lastComma = -1;
      i++;
      ws();
      if (text[i] === '}') { i++; return node; }
      for (;;) {
        const c = text[i];
        if (c !== '"') {
          if (c === undefined) fail('Unexpected end of input: the object is not closed');
          if (c === '\'') fail('Keys must use double quotes, not single quotes');
          if (c === '}' && node.k.length) fail('Trailing comma before \'}\'', lastComma);
          if (c === '/') fail('Comments are not allowed in JSON');
          fail('Expected a key in double quotes, found ' + describe(c));
        }
        node.k.push(string());
        ws();
        if (text[i] !== ':') fail('Expected \':\' after the key, found ' + describe(text[i]));
        i++;
        ws();
        node.v.push(value(depth + 1));
        ws();
        const d = text[i];
        if (d === '}') { i++; return node; }
        if (d !== ',') {
          if (d === undefined) fail('Unexpected end of input: the object is not closed');
          if (d === '"') fail('Expected \',\' between members, found a string (missing comma?)');
          fail('Expected \',\' or \'}\' after a value, found ' + describe(d));
        }
        lastComma = i;
        i++;
        ws();
      }
    }

    function array(depth) {
      const node = { t: 'a', v: [] };
      let lastComma = -1;
      i++;
      ws();
      if (text[i] === ']') { i++; return node; }
      for (;;) {
        if (text[i] === ']' && node.v.length) fail('Trailing comma before \']\'', lastComma);
        if (text[i] === ',') fail('Unexpected \',\': expected a value');
        node.v.push(value(depth + 1));
        ws();
        const d = text[i];
        if (d === ']') { i++; return node; }
        if (d !== ',') {
          if (d === undefined) fail('Unexpected end of input: the array is not closed');
          fail('Expected \',\' or \']\' after a value, found ' + describe(d));
        }
        lastComma = i;
        i++;
        ws();
      }
    }

    try {
      ws();
      if (i >= n) return { ok: false, empty: true };
      const tree = value(0);
      ws();
      if (i < n) fail('Unexpected ' + describe(text[i]) + ' after the end of the JSON value');
      return { ok: true, tree: tree };
    } catch (e) {
      if (!(e instanceof ParseError)) {
        // A stack overflow on absurd nesting, or anything unforeseen: report
        // it at the place the parser had reached rather than crash.
        e = new ParseError(e instanceof RangeError ? 'Nested too deeply' : String(e.message || e), i);
      }
      const pos = lineCol(text, Math.min(e.offset, n));
      return { ok: false, error: { message: e.message, offset: Math.min(e.offset, n), line: pos.line, column: pos.column } };
    }
  }

  // 1-based line and column of a UTF-16 offset. \n, \r\n and a lone \r
  // each end a line; columns count code points, so an emoji is one column.
  function lineCol(text, offset) {
    let line = 1;
    let lineStart = 0;
    for (let j = 0; j < offset; j++) {
      const c = text.charCodeAt(j);
      if (c === 10 || (c === 13 && text.charCodeAt(j + 1) !== 10)) {
        line++;
        lineStart = j + 1;
      }
    }
    let column = 1;
    for (let j = lineStart; j < offset; j++) {
      const c = text.charCodeAt(j);
      if (c === 13) continue; // the \r of a \r\n just before the offset
      if (c >= 0xd800 && c <= 0xdbff && j + 1 < offset) j++;
      column++;
    }
    return { line: line, column: column };
  }

  // Keys compare by their decoded value ("\u0061" sorts as "a"), then by
  // code unit, like Array.prototype.sort on plain strings. Sorting is stable,
  // so duplicate keys keep their order.
  function sortTree(node) {
    if (typeof node === 'string') return node;
    if (node.t === 'a') return { t: 'a', v: node.v.map(sortTree) };
    const order = node.k.map(function (k, j) { return { key: JSON.parse(k), j: j }; });
    order.sort(function (a, b) { return a.key < b.key ? -1 : a.key > b.key ? 1 : 0; });
    return {
      t: 'o',
      k: order.map(function (o) { return node.k[o.j]; }),
      v: order.map(function (o) { return sortTree(node.v[o.j]); })
    };
  }

  // indent: a number of spaces, '\t', or 0 / '' to minify.
  function format(tree, indent, opts) {
    if (opts && opts.sortKeys) tree = sortTree(tree);
    const unit = typeof indent === 'number' ? ' '.repeat(indent) : (indent || '');
    const parts = [];
    const pretty = unit !== '';

    function emit(node, pad) {
      if (typeof node === 'string') { parts.push(node); return; }
      const isObj = node.t === 'o';
      const items = node.v;
      if (!items.length) { parts.push(isObj ? '{}' : '[]'); return; }
      const inner = pad + unit;
      parts.push(isObj ? '{' : '[');
      for (let j = 0; j < items.length; j++) {
        if (j) parts.push(',');
        if (pretty) parts.push('\n', inner);
        if (isObj) parts.push(node.k[j], pretty ? ': ' : ':');
        emit(items[j], inner);
      }
      if (pretty) parts.push('\n', pad);
      parts.push(isObj ? '}' : ']');
    }

    emit(tree, '');
    return parts.join('');
  }

  // Counts for the status line.
  function summarize(tree) {
    let keys = 0;
    let values = 0;
    let depth = 0;
    const stack = [[tree, 1]];
    while (stack.length) {
      const top = stack.pop();
      const node = top[0];
      values++;
      if (top[1] > depth) depth = top[1];
      if (typeof node === 'string') continue;
      if (node.t === 'o') keys += node.k.length;
      for (const child of node.v) stack.push([child, top[1] + 1]);
    }
    return { keys: keys, values: values, depth: depth };
  }

  // "512 B", "12.3 KB", "1.04 MB" (UTF-8 bytes). A lone surrogate counts as
  // the 3 bytes of the U+FFFD it becomes when encoded, as TextEncoder does.
  function byteSize(text) {
    let bytes = 0;
    for (let j = 0; j < text.length; j++) {
      const c = text.charCodeAt(j);
      if (c < 0x80) bytes += 1;
      else if (c < 0x800) bytes += 2;
      else if (c >= 0xd800 && c <= 0xdbff && (text.charCodeAt(j + 1) & 0xfc00) === 0xdc00) { bytes += 4; j++; }
      else bytes += 3;
    }
    return bytes;
  }

  function formatBytes(bytes) {
    if (bytes < 1000) return bytes + ' B';
    if (bytes < 1e6) return (bytes / 1e3).toFixed(bytes < 1e4 ? 2 : 1) + ' KB';
    return (bytes / 1e6).toFixed(2) + ' MB';
  }

  const api = { parse: parse, format: format, lineCol: lineCol, summarize: summarize,
                byteSize: byteSize, formatBytes: formatBytes, MAX_DEPTH: MAX_DEPTH };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.JsonTool = api;
})(this);
