// Markdown preview. md.js parses the text into a tree of plain objects; this
// file turns that tree into DOM with createElement and text nodes only, so
// nothing the visitor types is ever parsed as HTML. Links and images are
// checked again here (http(s) only) even though the parser already did.
//
// The preview is redrawn at most once per animation frame. The text is kept
// in localStorage (markdown:text); the first visit gets a sample document.
(function () {
  const MD = window.Markdown;
  const $ = function (id) { return document.getElementById(id); };
  const KEY = 'markdown:text';

  const input = $('md-input');
  const preview = $('md-preview');
  const status = $('md-status');

  const SAMPLE = [
    '# Markdown Preview',
    '',
    'Type on the left and the preview follows. **Bold**, *italic*, ~~struck~~ and `inline code` all work,',
    'and so do [links](https://example.com "An example").',
    '',
    '## Lists',
    '',
    '- Bullet lists',
    '  - nest with two spaces',
    '- Numbered lists too:',
    '  1. First',
    '  2. Second',
    '',
    '> Block quotes, for when someone else said it better.',
    '',
    '```js',
    'function greet(name) {',
    '  return `Hello, ${name}!`;',
    '}',
    '```',
    '',
    '| Feature | Works |',
    '|:--------|:-----:|',
    '| Tables  | yes   |',
    '| Images  | yes   |',
    '',
    '---',
    '',
    'Copy the result as HTML, or download the `.md` file.',
    ''
  ].join('\n');

  function load() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function save() {
    try { localStorage.setItem(KEY, input.value); } catch (e) { /* full or private mode */ }
  }

  // ── Tree → DOM ──────────────────────────────────────────────────────────

  function el(tag, children) {
    const node = document.createElement(tag);
    if (children) children.forEach(function (c) { node.appendChild(c); });
    return node;
  }

  function inlines(nodes) {
    return nodes.map(function (node) {
      switch (node.type) {
        case 'text': return document.createTextNode(node.value);
        case 'code': {
          const code = el('code');
          code.textContent = node.value;
          return code;
        }
        case 'br': return el('br');
        case 'em': case 'strong': case 'del': return el(node.type, inlines(node.children));
        case 'link': {
          if (!MD.isSafeUrl(node.href)) return el('span', inlines(node.children));
          const a = el('a', inlines(node.children));
          a.setAttribute('href', node.href);
          if (node.title) a.setAttribute('title', node.title);
          a.setAttribute('target', '_blank');
          a.setAttribute('rel', 'noopener noreferrer nofollow');
          return a;
        }
        case 'image': {
          if (!MD.isSafeUrl(node.src)) return document.createTextNode(node.alt);
          const img = el('img');
          img.setAttribute('src', node.src);
          img.setAttribute('alt', node.alt);
          if (node.title) img.setAttribute('title', node.title);
          img.setAttribute('loading', 'lazy');
          img.setAttribute('referrerpolicy', 'no-referrer');
          return img;
        }
        default: return document.createTextNode('');
      }
    });
  }

  function block(node, tight) {
    switch (node.type) {
      case 'heading': return el('h' + node.level, inlines(node.children));
      case 'paragraph': {
        if (!tight) return el('p', inlines(node.children));
        const frag = document.createDocumentFragment();
        inlines(node.children).forEach(function (c) { frag.appendChild(c); });
        return frag;
      }
      case 'blockquote': return el('blockquote', blocks(node.children));
      case 'hr': return el('hr');
      case 'code': {
        const code = el('code');
        code.textContent = node.text;
        if (node.lang) code.className = 'language-' + node.lang;
        return el('pre', [code]);
      }
      case 'list': {
        const list = el(node.ordered ? 'ol' : 'ul');
        if (node.ordered && node.start !== 1) list.setAttribute('start', String(node.start));
        node.items.forEach(function (item) {
          list.appendChild(el('li', item.children.map(function (c) { return block(c, node.tight); })));
        });
        return list;
      }
      case 'table': {
        const cell = function (tag, content, k) {
          const td = el(tag, inlines(content));
          if (node.align[k]) td.style.textAlign = node.align[k];
          return td;
        };
        const thead = el('thead', [el('tr', node.head.map(function (c, k) { return cell('th', c, k); }))]);
        const tbody = el('tbody', node.rows.map(function (row) {
          return el('tr', row.map(function (c, k) { return cell('td', c, k); }));
        }));
        const wrap = el('div', [el('table', [thead, tbody])]);
        wrap.className = 'table-wrap';
        return wrap;
      }
      default: return document.createTextNode('');
    }
  }

  function blocks(nodes) {
    return nodes.map(function (n) { return block(n); });
  }

  let tree = null;
  let frame = 0;

  function draw() {
    frame = 0;
    tree = MD.parse(input.value);
    preview.replaceChildren.apply(preview, blocks(tree.children));
    preview.classList.toggle('is-empty', !tree.children.length);
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  let saveTimer = 0;
  input.addEventListener('input', function () {
    schedule();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 300);
  });

  // ── Actions ─────────────────────────────────────────────────────────────

  let statusTimer = 0;
  function say(text) {
    status.textContent = text;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(function () { status.textContent = ''; }, 2500);
  }

  // Replace the text through the editing commands where the browser has
  // them, so Ctrl+Z can undo Sample and Clear.
  function setText(text) {
    input.focus();
    input.select();
    let done = false;
    try { done = document.execCommand('insertText', false, text); } catch (e) { done = false; }
    if (!done || input.value !== text) input.value = text;
    input.setSelectionRange(0, 0);
    input.scrollTop = 0;
    input.dispatchEvent(new Event('input'));
  }

  $('md-sample').addEventListener('click', function () { setText(SAMPLE); });
  $('md-clear').addEventListener('click', function () {
    if (!input.value) return;
    setText('');
    say('Cleared. Ctrl+Z in the editor brings it back.');
  });

  function copyText(text) {
    function fallback() {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.className = 'visually-hidden';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      say(ok ? 'HTML copied.' : 'Couldn’t copy: your browser blocked it.');
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { say('HTML copied.'); }, fallback);
    } else {
      fallback();
    }
  }

  $('md-copy').addEventListener('click', function () {
    if (frame) { cancelAnimationFrame(frame); draw(); }
    copyText(MD.toHtml(tree));
  });

  // The file is named after the first heading, if there is one.
  $('md-download').addEventListener('click', function () {
    if (frame) { cancelAnimationFrame(frame); draw(); }
    const first = tree.children.find(function (b) { return b.type === 'heading'; });
    const name = (first ? MD.plainText(first.children) : '')
      .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'document';
    const url = URL.createObjectURL(new Blob([input.value], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name + '.md';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
  });

  const saved = load();
  input.value = saved === null ? SAMPLE : saved;
  draw();
})();
