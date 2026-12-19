// A small, safe Markdown parser: no DOM, so the tests in test/ can load it
// with require(). In the browser it's window.Markdown.
//
//   parse(src)   → a tree of plain objects (below)
//   toHtml(tree) → an HTML string with every piece of text escaped
//
// The page builds DOM from the tree itself (markdown.js), never from HTML.
// Raw HTML in the source is shown as text, and links and images are only made
// from http(s) URLs: any other link (javascript:, data:, relative) stays as
// the literal text the visitor typed.
//
// Supported, close to CommonMark/GFM: ATX and setext headings, paragraphs,
// hard breaks (two trailing spaces or a backslash), emphasis and strong
// (* and _, with CommonMark's delimiter rules), ~~strikethrough~~, `code`,
// fenced and indented code blocks, block quotes, ordered and unordered lists
// with nesting (tight and loose), links [text](url "title"), <autolinks>,
// bare http(s) URLs, images ![alt](url), horizontal rules and GFM tables
// with alignment. Not supported: reference-style links, footnotes, HTML,
// entities (&amp; stays as typed), task lists.
//
// Tree:
//   blocks:  { type: 'document' | 'blockquote', children: [blocks] }
//            { type: 'heading', level: 1-6, children: [inlines] }
//            { type: 'paragraph', children: [inlines] }
//            { type: 'list', ordered, start, tight, items: [{ children: [blocks] }] }
//            { type: 'code', lang, text }   { type: 'hr' }
//            { type: 'table', align: [null|'left'|'center'|'right'], head: [[inlines]], rows: [[[inlines]]] }
//   inlines: { type: 'text', value }  { type: 'code', value }  { type: 'br' }
//            { type: 'em' | 'strong' | 'del', children: [inlines] }
//            { type: 'link', href, title, children: [inlines] }
//            { type: 'image', src, title, alt }
(function (root) {
  // ── Block structure ────────────────────────────────────────────────────

  // No lazy (.*?) before a trailing [ \t]*$ in these: on a line with
  // thousands of spaces that backtracks quadratically. Trimming and closing
  // hashes are handled in code (atxText) instead.
  const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/;
  const ATX = /^ {0,3}(#{1,6})(?:[ \t](.*))?$/;
  const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
  const BQ = /^ {0,3}> ?/;
  const LIST = /^( {0,3})([-*+]|(\d{1,9})([.)]))([ \t]+.*)?$/;
  const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
  const TABLE_CELL = /^:?-+:?$/;

  // Quotes and lists nest at most this deep; past it their markers are
  // plain text. Keeps "> > > > …" thousands deep from overflowing the stack.
  const MAX_NESTING = 50;

  // A table's delimiter row: pipes, and cells like ---, :--, --: or :-:.
  function isDelimRow(line) {
    return line.indexOf('|') !== -1 && indentOf(line) < 4 &&
      splitRow(line).every(function (c) { return TABLE_CELL.test(c); });
  }

  // A heading's text without the optional closing run of #s ("# Title ##").
  function atxText(s) {
    s = (s || '').trim();
    let k = s.length;
    while (k > 0 && s[k - 1] === '#') k--;
    if (k === s.length) return s;
    if (k === 0) return '';
    return s[k - 1] === ' ' || s[k - 1] === '\t' ? s.slice(0, k).trim() : s;
  }

  // Strip trailing spaces with a loop: / +$/ is quadratic on long space runs.
  function trailingSpaces(s) {
    let k = s.length;
    while (k > 0 && s[k - 1] === ' ') k--;
    return s.length - k;
  }

  function isBlank(line) { return !/\S/.test(line); }
  function indentOf(line) { return line.match(/^ */)[0].length; }

  // A fence opener: backtick fences can't have a backtick in the info string.
  function fenceOf(line) {
    const m = FENCE.exec(line);
    if (!m) return null;
    m[3] = m[3].trim();
    if (m[2][0] === '`' && m[3].indexOf('`') !== -1) return null;
    return m;
  }

  // Lines that end a paragraph (or a list item's lazy continuation).
  function startsBlock(line) {
    return !!fenceOf(line) || ATX.test(line) || HR.test(line) || BQ.test(line);
  }

  function parse(src) {
    const lines = String(src == null ? '' : src)
      .replace(/\r\n?/g, '\n')
      .replace(/\u0000/g, '\ufffd')
      .split('\n')
      .map(function (l) { return l.replace(/^[ \t]+/, function (ws) { return ws.replace(/\t/g, '    '); }); });
    return { type: 'document', children: parseBlocks(lines) };
  }

  function parseBlocks(lines, depth) {
    depth = depth || 0;
    const nest = depth < MAX_NESTING;
    const out = [];
    let para = null;
    let i = 0;

    function flushPara() {
      if (!para) return;
      out.push({ type: 'paragraph', children: parseInline(para.join('\n').trimEnd()) });
      para = null;
    }

    while (i < lines.length) {
      const line = lines[i];
      let m;

      if (isBlank(line)) { flushPara(); i++; continue; }

      // "Title\n=====" or "Title\n-----" turns the paragraph into a heading.
      if (para && (m = SETEXT.exec(line))) {
        out.push({ type: 'heading', level: m[1][0] === '=' ? 1 : 2, children: parseInline(para.join('\n').trim()) });
        para = null;
        i++;
        continue;
      }

      if ((m = fenceOf(line))) {
        flushPara();
        const indent = m[1].length;
        const fence = m[2];
        const close = new RegExp('^ {0,3}' + (fence[0] === '`' ? '`' : '~') + '{' + fence.length + ',}[ \\t]*$');
        const body = [];
        i++;
        while (i < lines.length && !close.test(lines[i])) {
          body.push(lines[i].slice(Math.min(indent, indentOf(lines[i]))));
          i++;
        }
        i++; // the closing fence (or past the end: an unclosed fence runs to the end)
        const lang = (m[3].split(/\s+/)[0] || '').replace(/[^\w+#.-]/g, '');
        out.push({ type: 'code', lang: lang, text: body.join('\n') });
        continue;
      }

      if ((m = ATX.exec(line))) {
        flushPara();
        out.push({ type: 'heading', level: m[1].length, children: parseInline(atxText(m[2])) });
        i++;
        continue;
      }

      if (HR.test(line)) {
        flushPara();
        out.push({ type: 'hr' });
        i++;
        continue;
      }

      if (nest && BQ.test(line)) {
        flushPara();
        const inner = [];
        let lastText = false;
        while (i < lines.length) {
          const l = lines[i];
          if (BQ.test(l)) {
            const rest = l.replace(BQ, '');
            inner.push(rest);
            lastText = !isBlank(rest) && !startsBlock(rest);
          } else if (lastText && !isBlank(l) && !startsBlock(l) && !LIST.test(l)) {
            inner.push(l); // lazy continuation of a quoted paragraph
          } else {
            break;
          }
          i++;
        }
        out.push({ type: 'blockquote', children: parseBlocks(inner, depth + 1) });
        continue;
      }

      if (nest && (m = LIST.exec(line)) && (!para || canInterrupt(m))) {
        flushPara();
        const r = parseList(lines, i, depth);
        out.push(r.list);
        i = r.next;
        continue;
      }

      // Indented code (4 spaces), never in the middle of a paragraph.
      if (!para && indentOf(line) >= 4) {
        const body = [];
        while (i < lines.length && (isBlank(lines[i]) || indentOf(lines[i]) >= 4)) {
          body.push(lines[i].slice(4));
          i++;
        }
        while (body.length && isBlank(body[body.length - 1])) body.pop();
        out.push({ type: 'code', lang: '', text: body.join('\n') });
        continue;
      }

      // A table: a row with pipes, then a delimiter row with as many cells.
      if (line.indexOf('|') !== -1 && i + 1 < lines.length && lines[i + 1].indexOf('|') !== -1 &&
          isDelimRow(lines[i + 1])) {
        const head = splitRow(line);
        const delims = splitRow(lines[i + 1]);
        if (head.length === delims.length) {
          flushPara();
          const align = delims.map(function (d) {
            const l = d[0] === ':';
            const r = d[d.length - 1] === ':';
            return l && r ? 'center' : r ? 'right' : l ? 'left' : null;
          });
          const rows = [];
          i += 2;
          while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines[i])) {
            const cells = splitRow(lines[i]).slice(0, head.length);
            while (cells.length < head.length) cells.push('');
            rows.push(cells.map(parseInline));
            i++;
          }
          out.push({ type: 'table', align: align, head: head.map(parseInline), rows: rows });
          continue;
        }
      }

      if (!para) para = [];
      para.push(line.replace(/^[ \t]+/, ''));
      i++;
    }
    flushPara();
    return out;
  }

  // In a paragraph, only a bullet or a list starting at 1, with text after
  // the marker, starts a list ("2024. was a good year" stays a paragraph).
  function canInterrupt(m) {
    if (!m[5] || isBlank(m[5])) return false;
    return !m[3] || m[3] === '1';
  }

  function splitRow(line) {
    let s = line.trim();
    if (s[0] === '|') s = s.slice(1);
    if (s[s.length - 1] === '|' && s[s.length - 2] !== '\\') s = s.slice(0, -1);
    const cells = [];
    let cur = '';
    for (let k = 0; k < s.length; k++) {
      const c = s[k];
      if (c === '\\' && s[k + 1] === '|') { cur += '|'; k++; continue; }
      if (c === '|') { cells.push(cur.trim()); cur = ''; continue; }
      cur += c;
    }
    cells.push(cur.trim());
    return cells;
  }

  // Items continue while lines are indented under the item's text. A little
  // more forgiving than CommonMark: two spaces always nest, even under
  // "10. ", because that's how most people write nested lists.
  function parseList(lines, i, depth) {
    const first = LIST.exec(lines[i]);
    const ordered = !!first[3];
    const marker = ordered ? first[4] : first[2];
    const list = { type: 'list', ordered: ordered, start: ordered ? parseInt(first[3], 10) : 1, tight: true, items: [] };

    while (i < lines.length) {
      const m = LIST.exec(lines[i]);
      if (!m || HR.test(lines[i]) || !!m[3] !== ordered || (ordered ? m[4] : m[2]) !== marker) break;
      const markerIndent = m[1].length;
      const rest = m[5] || '';
      let spaces = rest.match(/^[ \t]*/)[0].length;
      if (!rest.trim() || spaces > 4) spaces = 1; // empty item, or indented code right after the marker
      const contentIndent = markerIndent + m[2].length + spaces;
      const need = Math.min(contentIndent, markerIndent + 2);
      const itemLines = [rest.slice(Math.min(spaces, rest.length))];
      let sawBlank = false;
      i++;
      while (i < lines.length) {
        const l = lines[i];
        if (isBlank(l)) { itemLines.push(''); sawBlank = true; i++; continue; }
        const ind = indentOf(l);
        if (ind >= need) { itemLines.push(l.slice(Math.min(ind, contentIndent))); sawBlank = false; i++; continue; }
        if (sawBlank || LIST.test(l) || startsBlock(l)) break;
        itemLines.push(l); // lazy continuation
        i++;
      }
      let trailingBlank = false;
      while (itemLines.length && isBlank(itemLines[itemLines.length - 1])) { itemLines.pop(); trailingBlank = true; }
      const children = parseBlocks(itemLines, depth + 1);
      if (children.length > 1 && itemLines.some(isBlank)) list.tight = false;
      list.items.push({ children: children });
      if (trailingBlank && i < lines.length) {
        const next = LIST.exec(lines[i]);
        if (next && !HR.test(lines[i]) && !!next[3] === ordered && (ordered ? next[4] : next[2]) === marker) list.tight = false;
      }
    }
    return { list: list, next: i };
  }

  // ── Inline content ─────────────────────────────────────────────────────

  const ESCAPABLE = /[!-/:-@[-`{-~]/;
  const WHITESPACE = /\s/;
  const PUNCT = /[\p{P}\p{S}]/u;
  const BARE_URL = /https?:\/\/[^\s<>]*[^\s<>?!.,:;*_~'")\]]/iy;

  function isSafeUrl(url) {
    return typeof url === 'string' && /^https?:\/\/[^\s]/i.test(url) && !/[\u0000-\u001f\u007f]/.test(url);
  }

  // Inline nesting (emphasis inside emphasis, an image inside a link's
  // text) also stops at MAX_NESTING levels, counted across both, so the tree
  // stays shallow enough to render without overflowing the stack.
  const depths = new WeakMap();
  function depthOf(node) { return depths.get(node) || 0; }
  function maxDepth(nodes) {
    let d = 0;
    for (const node of nodes) d = Math.max(d, depthOf(node));
    return d;
  }
  function nest(node, children) {
    depths.set(node, 1 + maxDepth(children));
    return node;
  }

  // inLink: inside a link's text, where another link can't start.
  // depth: how deeply this text is nested inside links/images already.
  function parseInline(text, inLink, depth) {
    depth = depth || 0;
    const nodes = [];
    const delims = [];
    let buf = '';
    let i = 0;
    const n = text.length;
    const canNest = depth < MAX_NESTING;
    let brackets = null; // where each '[' closes, worked out on first use

    function flush() {
      if (buf) { nodes.push({ type: 'text', value: buf }); buf = ''; }
    }

    while (i < n) {
      const c = text[i];

      if (c === '\\') {
        const d = text[i + 1];
        if (d === '\n') { flush(); nodes.push({ type: 'br' }); i += 2; continue; }
        if (d !== undefined && ESCAPABLE.test(d)) { buf += d; i += 2; continue; }
        buf += c;
        i++;
        continue;
      }

      if (c === '`') {
        const len = runLength(text, i, '`');
        const close = findBacktickRun(text, i + len, len);
        if (close === -1) { buf += text.slice(i, i + len); i += len; continue; }
        let code = text.slice(i + len, close).replace(/\n/g, ' ');
        if (code.length > 2 && code[0] === ' ' && code[code.length - 1] === ' ' && /\S/.test(code)) code = code.slice(1, -1);
        flush();
        nodes.push({ type: 'code', value: code });
        i = close + len;
        continue;
      }

      if (canNest && ((c === '!' && text[i + 1] === '[') || (c === '[' && !inLink))) {
        const isImage = c === '!';
        if (!brackets) brackets = matchBrackets(text);
        const link = scanLink(text, isImage ? i + 1 : i, brackets);
        if (link) {
          const raw = text.slice(i, link.end);
          if (!isSafeUrl(link.dest)) {
            buf += raw;
          } else if (isImage) {
            flush();
            nodes.push({ type: 'image', src: link.dest, title: link.title, alt: plainText(parseInline(link.label, true, depth + 1)) });
          } else {
            flush();
            const children = parseInline(link.label, true, depth + 1);
            nodes.push(nest({ type: 'link', href: link.dest, title: link.title, children: children }, children));
          }
          i = link.end;
          continue;
        }
        buf += c;
        i++;
        continue;
      }

      if (c === '<' && !inLink) {
        const m = /^<(https?:\/\/[^\s<>]*)>/i.exec(text.slice(i, i + 2048));
        if (m && isSafeUrl(m[1])) {
          flush();
          nodes.push({ type: 'link', href: m[1], title: '', children: [{ type: 'text', value: m[1] }] });
          i += m[0].length;
          continue;
        }
      }

      if ((c === 'h' || c === 'H') && !inLink && (i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1]))) {
        BARE_URL.lastIndex = i;
        const m = BARE_URL.exec(text);
        if (m && isSafeUrl(m[0])) {
          flush();
          nodes.push({ type: 'link', href: m[0], title: '', children: [{ type: 'text', value: m[0] }] });
          i += m[0].length;
          continue;
        }
      }

      if (c === '*' || c === '_' || c === '~') {
        const len = runLength(text, i, c);
        const before = i > 0 ? text[i - 1] : '\n';
        const after = i + len < n ? text[i + len] : '\n';
        const left = !WHITESPACE.test(after) && (!PUNCT.test(after) || WHITESPACE.test(before) || PUNCT.test(before));
        const right = !WHITESPACE.test(before) && (!PUNCT.test(before) || WHITESPACE.test(after) || PUNCT.test(after));
        flush();
        const node = { type: 'text', value: text.slice(i, i + len) };
        nodes.push(node);
        if (c !== '~' || len === 2) {
          let canOpen = left;
          let canClose = right;
          if (c === '_') {
            canOpen = left && (!right || PUNCT.test(before));
            canClose = right && (!left || PUNCT.test(after));
          }
          if (canOpen || canClose) delims.push({ node: node, char: c, count: len, orig: len, canOpen: canOpen, canClose: canClose });
        }
        i += len;
        continue;
      }

      if (c === '\n') {
        const sp = trailingSpaces(buf);
        buf = buf.slice(0, buf.length - sp);
        if (sp >= 2) {
          flush();
          nodes.push({ type: 'br' });
        } else {
          buf += '\n';
        }
        i++;
        while (text[i] === ' ' || text[i] === '\t') i++;
        continue;
      }

      buf += c;
      i++;
    }
    flush();
    return mergeText(processEmphasis(nodes, delims, MAX_NESTING - depth));
  }

  function runLength(text, i, ch) {
    let j = i;
    while (text[j] === ch) j++;
    return j - i;
  }

  // The start of the next run of exactly len backticks at or after from.
  function findBacktickRun(text, from, len) {
    let j = from;
    while (j < text.length) {
      const k = text.indexOf('`', j);
      if (k === -1) return -1;
      const r = runLength(text, k, '`');
      if (r === len) return k;
      j = k + r;
    }
    return -1;
  }

  // Where each '[' closes (nesting counted, escapes and code spans skipped),
  // in one pass with a stack: scanning ahead from every '[' would be
  // quadratic on "[[[[…".
  function matchBrackets(text) {
    const close = new Map();
    const stack = [];
    for (let j = 0; j < text.length; j++) {
      const c = text[j];
      if (c === '\\') { j++; continue; }
      if (c === '`') {
        const len = runLength(text, j, '`');
        const end = findBacktickRun(text, j + len, len);
        j = end === -1 ? j + len - 1 : end + len - 1;
        continue;
      }
      if (c === '[') stack.push(j);
      else if (c === ']' && stack.length) close.set(stack.pop(), j);
    }
    return close;
  }

  // [label](dest "title") starting at the '[' at i: the label (brackets may
  // nest), the destination (<...> or up to whitespace, parentheses
  // balanced) and an optional title. null if it isn't one.
  function scanLink(text, i, brackets) {
    const close = brackets.has(i) ? brackets.get(i) : -1;
    if (close === -1 || text[close + 1] !== '(') return null;
    let j = close + 2;
    const skip = function () { while (j < text.length && /[ \t\n]/.test(text[j])) j++; };
    skip();
    let dest = '';
    if (text[j] === '<') {
      j++;
      while (j < text.length && text[j] !== '>' && text[j] !== '\n' && text[j] !== '<') {
        if (text[j] === '\\' && ESCAPABLE.test(text[j + 1] || '')) j++;
        dest += text[j++];
      }
      if (text[j] !== '>') return null;
      j++;
    } else {
      let parens = 0;
      while (j < text.length && !/[\s]/.test(text[j])) {
        const c = text[j];
        if (c === '\\' && ESCAPABLE.test(text[j + 1] || '')) { dest += text[j + 1]; j += 2; continue; }
        if (c === '(') parens++;
        else if (c === ')') { if (parens === 0) break; parens--; }
        dest += c;
        j++;
      }
    }
    const beforeTitle = j;
    skip();
    let title = '';
    const q = text[j];
    if ((q === '"' || q === '\'' || q === '(') && j > beforeTitle) {
      const end = q === '(' ? ')' : q;
      j++;
      while (j < text.length && text[j] !== end) {
        if (text[j] === '\\' && ESCAPABLE.test(text[j + 1] || '')) j++;
        title += text[j++];
      }
      if (text[j] !== end) return null;
      j++;
      skip();
    }
    if (text[j] !== ')') return null;
    return { label: text.slice(i + 1, close), dest: dest, title: title, end: j + 1 };
  }

  // CommonMark's "process emphasis": match each closer with the nearest
  // opener of the same character, wrap what's between, and leave unmatched
  // delimiters as literal text. Nodes and delimiters are linked lists, and
  // "openers bottom" remembers where a failed search for each kind of
  // closer stopped, so "*_*_*_…" stays linear. A wrap that would nest
  // deeper than maxNest levels is skipped (its delimiters stay text).
  function processEmphasis(nodes, delims, maxNest) {
    if (!delims.length) return nodes;
    const head = { next: null };
    let tail = head;
    const itemOf = new Map();
    for (const node of nodes) {
      const item = { n: node, prev: tail, next: null };
      tail.next = item;
      tail = item;
      itemOf.set(node, item);
    }
    for (let k = 0; k < delims.length; k++) {
      delims[k].item = itemOf.get(delims[k].node);
      delims[k].prev = delims[k - 1] || null;
      delims[k].next = delims[k + 1] || null;
    }
    function unlinkItem(item) {
      item.prev.next = item.next;
      if (item.next) item.next.prev = item.prev;
    }
    function unlinkDelim(d) {
      if (d.prev) d.prev.next = d.next;
      if (d.next) d.next.prev = d.prev;
      d.gone = true;
    }

    const bottom = {};
    // Once a wrap would be too deep, every delimiter up to that opener sits
    // left of the too-deep node, so any later pair using one would wrap it
    // too: searches stop at this floor from then on.
    let floor = null;
    let closer = delims[0];
    while (closer) {
      if (!closer.canClose) { closer = closer.next; continue; }
      const key = closer.char + (closer.canOpen ? 1 : 0) + (closer.orig % 3);
      const stop = bottom[key] && !bottom[key].gone ? bottom[key] : null;
      let opener = null;
      for (let o = closer.prev; o && o !== stop && o !== floor; o = o.prev) {
        if (o.char !== closer.char || !o.canOpen) continue;
        // The "rule of 3": a delimiter that can both open and close can't
        // pair with one whose total length makes a multiple of 3.
        if ((o.canClose || closer.canOpen) && (o.orig + closer.orig) % 3 === 0 &&
            !(o.orig % 3 === 0 && closer.orig % 3 === 0)) continue;
        opener = o;
        break;
      }
      if (opener) {
        // Too deep? Walk forward from the opener to the first node already
        // at the limit (right after the opener in "*a *a … a* a*").
        for (let it = opener.item.next; it !== closer.item; it = it.next) {
          if (depthOf(it.n) >= maxNest) {
            floor = opener;
            opener = null;
            break;
          }
        }
        if (!opener) {
          const next = closer.next;
          if (!closer.canOpen) unlinkDelim(closer);
          closer = next;
          continue;
        }
      } else {
        bottom[key] = closer.prev;
      }
      if (!opener) {
        const next = closer.next;
        if (!closer.canOpen) unlinkDelim(closer);
        closer = next;
        continue;
      }
      const children = [];
      for (let it = opener.item.next; it !== closer.item; it = it.next) children.push(it.n);
      const use = closer.char === '~' ? 2 : (opener.count >= 2 && closer.count >= 2 ? 2 : 1);
      const type = closer.char === '~' ? 'del' : use === 2 ? 'strong' : 'em';
      const merged = mergeText(children);
      const wrapper = { n: nest({ type: type, children: merged }, merged), prev: opener.item, next: closer.item };
      opener.item.next = wrapper;
      closer.item.prev = wrapper;
      for (let d = opener.next; d !== closer; d = d.next) d.gone = true;
      opener.next = closer;
      closer.prev = opener;
      opener.count -= use;
      closer.count -= use;
      opener.node.value = opener.node.value.slice(use);
      closer.node.value = closer.node.value.slice(use);
      if (!opener.count) { unlinkItem(opener.item); unlinkDelim(opener); }
      if (!closer.count) {
        const next = closer.next;
        unlinkItem(closer.item);
        unlinkDelim(closer);
        closer = next;
      }
    }
    const out = [];
    for (let it = head.next; it; it = it.next) out.push(it.n);
    return out;
  }

  function mergeText(nodes) {
    const out = [];
    for (const node of nodes) {
      if (node.type === 'text') {
        if (!node.value) continue;
        const prev = out[out.length - 1];
        if (prev && prev.type === 'text') { out[out.length - 1] = { type: 'text', value: prev.value + node.value }; continue; }
        out.push({ type: 'text', value: node.value });
      } else {
        out.push(node);
      }
    }
    return out;
  }

  function plainText(nodes) {
    return nodes.map(function (node) {
      if (node.type === 'text' || node.type === 'code') return node.value;
      if (node.type === 'image') return node.alt;
      if (node.type === 'br') return '\n';
      return node.children ? plainText(node.children) : '';
    }).join('');
  }

  // ── HTML out ───────────────────────────────────────────────────────────

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function inlineHtml(nodes) {
    return nodes.map(function (node) {
      switch (node.type) {
        case 'text': return escapeHtml(node.value);
        case 'code': return '<code>' + escapeHtml(node.value) + '</code>';
        case 'br': return '<br>\n';
        case 'em': case 'strong': case 'del':
          return '<' + node.type + '>' + inlineHtml(node.children) + '</' + node.type + '>';
        case 'link':
          if (!isSafeUrl(node.href)) return inlineHtml(node.children);
          return '<a href="' + escapeHtml(node.href) + '"' + (node.title ? ' title="' + escapeHtml(node.title) + '"' : '') + '>' +
            inlineHtml(node.children) + '</a>';
        case 'image':
          if (!isSafeUrl(node.src)) return escapeHtml(node.alt);
          return '<img src="' + escapeHtml(node.src) + '" alt="' + escapeHtml(node.alt) + '"' +
            (node.title ? ' title="' + escapeHtml(node.title) + '"' : '') + '>';
        default: return '';
      }
    }).join('');
  }

  function alignAttr(a) {
    return a ? ' style="text-align: ' + a + '"' : '';
  }

  function blockHtml(node, tight) {
    switch (node.type) {
      case 'document': return node.children.map(function (c) { return blockHtml(c); }).join('');
      case 'heading': return '<h' + node.level + '>' + inlineHtml(node.children) + '</h' + node.level + '>\n';
      case 'paragraph': return tight ? inlineHtml(node.children) : '<p>' + inlineHtml(node.children) + '</p>\n';
      case 'blockquote': return '<blockquote>\n' + node.children.map(function (c) { return blockHtml(c); }).join('') + '</blockquote>\n';
      case 'hr': return '<hr>\n';
      case 'code':
        return '<pre><code' + (node.lang ? ' class="language-' + escapeHtml(node.lang) + '"' : '') + '>' +
          escapeHtml(node.text) + (node.text ? '\n' : '') + '</code></pre>\n';
      case 'list': {
        const tag = node.ordered ? 'ol' : 'ul';
        const start = node.ordered && node.start !== 1 ? ' start="' + node.start + '"' : '';
        return '<' + tag + start + '>\n' + node.items.map(function (item) {
          const parts = item.children.map(function (c, k) {
            const html = blockHtml(c, node.tight);
            // In a tight item, text runs straight into a nested block.
            return node.tight && c.type === 'paragraph' && k < item.children.length - 1 ? html + '\n' : html;
          });
          return '<li>' + parts.join('') + '</li>\n';
        }).join('') + '</' + tag + '>\n';
      }
      case 'table': {
        const head = '<thead>\n<tr>\n' + node.head.map(function (cell, k) {
          return '<th' + alignAttr(node.align[k]) + '>' + inlineHtml(cell) + '</th>\n';
        }).join('') + '</tr>\n</thead>\n';
        const body = node.rows.length ? '<tbody>\n' + node.rows.map(function (row) {
          return '<tr>\n' + row.map(function (cell, k) {
            return '<td' + alignAttr(node.align[k]) + '>' + inlineHtml(cell) + '</td>\n';
          }).join('') + '</tr>\n';
        }).join('') + '</tbody>\n' : '';
        return '<table>\n' + head + body + '</table>\n';
      }
      default: return '';
    }
  }

  function toHtml(tree) {
    return blockHtml(tree);
  }

  const api = { parse: parse, parseInline: parseInline, toHtml: toHtml, escapeHtml: escapeHtml,
                isSafeUrl: isSafeUrl, plainText: plainText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Markdown = api;
})(this);
