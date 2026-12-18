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

  const FENCE = /^( {0,3})(`{3,}|~{3,})[ \t]*(.*?)[ \t]*$/;
  const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
  const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
  const BQ = /^ {0,3}> ?/;
  const LIST = /^( {0,3})([-*+]|(\d{1,9})([.)]))([ \t]+.*)?$/;
  const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
  const TABLE_DELIM = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

  // Quotes and lists nest at most this deep; past it their markers are
  // plain text. Keeps "> > > > …" thousands deep from overflowing the stack.
  const MAX_NESTING = 50;

  function isBlank(line) { return !/\S/.test(line); }
  function indentOf(line) { return line.match(/^ */)[0].length; }

  // A fence opener: backtick fences can't have a backtick in the info string.
  function fenceOf(line) {
    const m = FENCE.exec(line);
    if (!m || (m[2][0] === '`' && m[3].indexOf('`') !== -1)) return null;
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
      out.push({ type: 'paragraph', children: parseInline(para.join('\n').replace(/\s+$/, '')) });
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
        out.push({ type: 'heading', level: m[1].length, children: parseInline((m[2] || '').trim()) });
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
          TABLE_DELIM.test(lines[i + 1])) {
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

  // inLink: inside a link's text, where another link can't start.
  function parseInline(text, inLink) {
    const nodes = [];
    const delims = [];
    let buf = '';
    let i = 0;
    const n = text.length;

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

      if ((c === '!' && text[i + 1] === '[') || (c === '[' && !inLink)) {
        const isImage = c === '!';
        const link = scanLink(text, isImage ? i + 1 : i);
        if (link) {
          const raw = text.slice(i, link.end);
          if (!isSafeUrl(link.dest)) {
            buf += raw;
          } else if (isImage) {
            flush();
            nodes.push({ type: 'image', src: link.dest, title: link.title, alt: plainText(parseInline(link.label, true)) });
          } else {
            flush();
            nodes.push({ type: 'link', href: link.dest, title: link.title, children: parseInline(link.label, true) });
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
        if (m) {
          flush();
          nodes.push({ type: 'link', href: m[1], title: '', children: [{ type: 'text', value: m[1] }] });
          i += m[0].length;
          continue;
        }
      }

      if ((c === 'h' || c === 'H') && !inLink && (i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1]))) {
        BARE_URL.lastIndex = i;
        const m = BARE_URL.exec(text);
        if (m) {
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
        if (/ {2,}$/.test(buf)) {
          buf = buf.replace(/ +$/, '');
          flush();
          nodes.push({ type: 'br' });
        } else {
          buf = buf.replace(/ +$/, '') + '\n';
        }
        i++;
        while (text[i] === ' ' || text[i] === '\t') i++;
        continue;
      }

      buf += c;
      i++;
    }
    flush();
    processEmphasis(nodes, delims);
    return mergeText(nodes);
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

  // [label](dest "title") starting at the '[' at i: the label (brackets may
  // nest), the destination (<...> or up to whitespace, parentheses
  // balanced) and an optional title. null if it isn't one.
  function scanLink(text, i) {
    let depth = 0;
    let j = i;
    let close = -1;
    for (; j < text.length; j++) {
      const c = text[j];
      if (c === '\\') { j++; continue; }
      if (c === '`') {
        const len = runLength(text, j, '`');
        const end = findBacktickRun(text, j + len, len);
        j = end === -1 ? j + len - 1 : end + len - 1;
        continue;
      }
      if (c === '[') depth++;
      else if (c === ']' && --depth === 0) { close = j; break; }
    }
    if (close === -1 || text[close + 1] !== '(') return null;
    j = close + 2;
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
  // delimiters as literal text.
  function processEmphasis(nodes, delims) {
    let ci = 0;
    while (ci < delims.length) {
      const closer = delims[ci];
      if (!closer.canClose) { ci++; continue; }
      let oi = ci - 1;
      for (; oi >= 0; oi--) {
        const o = delims[oi];
        if (o.char !== closer.char || !o.canOpen) continue;
        // The "rule of 3": a delimiter that can both open and close can't
        // pair with one whose total length makes a multiple of 3.
        if ((o.canClose || closer.canOpen) && (o.orig + closer.orig) % 3 === 0 && !(o.orig % 3 === 0 && closer.orig % 3 === 0)) continue;
        break;
      }
      if (oi < 0) {
        if (!closer.canOpen) delims.splice(ci, 1);
        else ci++;
        continue;
      }
      const opener = delims[oi];
      const use = closer.char === '~' ? 2 : (opener.count >= 2 && closer.count >= 2 ? 2 : 1);
      const type = closer.char === '~' ? 'del' : use === 2 ? 'strong' : 'em';
      const oIdx = nodes.indexOf(opener.node);
      const cIdx = nodes.indexOf(closer.node);
      const inner = nodes.splice(oIdx + 1, cIdx - oIdx - 1);
      nodes.splice(oIdx + 1, 0, { type: type, children: mergeText(inner) });
      delims.splice(oi + 1, ci - oi - 1);
      ci = oi + 1;
      opener.count -= use;
      closer.count -= use;
      opener.node.value = opener.node.value.slice(use);
      closer.node.value = closer.node.value.slice(use);
      if (!opener.count) {
        nodes.splice(nodes.indexOf(opener.node), 1);
        delims.splice(oi, 1);
        ci--;
      }
      if (!closer.count) {
        nodes.splice(nodes.indexOf(closer.node), 1);
        delims.splice(ci, 1);
      }
    }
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
