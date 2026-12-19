// Run with: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../markdown/md.js');

const html = (src) => M.toHtml(M.parse(src));
const text = (value) => ({ type: 'text', value });

test('empty input is an empty document', () => {
  assert.deepEqual(M.parse(''), { type: 'document', children: [] });
  assert.deepEqual(M.parse('  \n\n \t'), { type: 'document', children: [] });
  assert.deepEqual(M.parse(null), { type: 'document', children: [] });
  assert.equal(html(''), '');
});

test('headings: ATX with closing hashes, setext, and "#tag" is not a heading', () => {
  assert.deepEqual(M.parse('## Hello *you* ##').children, [
    { type: 'heading', level: 2, children: [text('Hello '), { type: 'em', children: [text('you')] }] }
  ]);
  assert.deepEqual(M.parse('Big\n===\nSmall\n---').children.map((b) => [b.type, b.level]), [['heading', 1], ['heading', 2]]);
  assert.equal(M.parse('#tag').children[0].type, 'paragraph');
  assert.equal(M.parse('####### seven').children[0].type, 'paragraph');
});

test('paragraphs, soft and hard line breaks', () => {
  assert.deepEqual(M.parse('one\ntwo\n\nthree').children, [
    { type: 'paragraph', children: [text('one\ntwo')] },
    { type: 'paragraph', children: [text('three')] }
  ]);
  assert.deepEqual(M.parse('a  \nb\\\nc').children[0].children, [text('a'), { type: 'br' }, text('b'), { type: 'br' }, text('c')]);
});

test('emphasis follows CommonMark delimiter rules', () => {
  assert.equal(html('*a* **b** ***c*** _d_ __e__'), '<p><em>a</em> <strong>b</strong> <em><strong>c</strong></em> <em>d</em> <strong>e</strong></p>\n');
  assert.equal(html('*a **b** c*'), '<p><em>a <strong>b</strong> c</em></p>\n');
  assert.equal(html('snake_case_name and 2*3*4'), '<p>snake_case_name and 2<em>3</em>4</p>\n');
  assert.equal(html('a * b * c'), '<p>a * b * c</p>\n');
  assert.equal(html('**unclosed'), '<p>**unclosed</p>\n');
  assert.equal(html('~~del~~ ~single~'), '<p><del>del</del> ~single~</p>\n');
  assert.equal(html('\\*not em\\*'), '<p>*not em*</p>\n');
});

test('inline code: backtick runs, no markup inside, one space trimmed', () => {
  assert.deepEqual(M.parseInline('`a *b*` and `` x ` y ``'), [
    { type: 'code', value: 'a *b*' }, text(' and '), { type: 'code', value: 'x ` y' }
  ]);
  assert.deepEqual(M.parseInline('`unclosed'), [text('`unclosed')]);
});

test('links and images: http(s) only, anything else stays literal text', () => {
  assert.deepEqual(M.parseInline('[x](https://a.com/p_(1) "T")'), [
    { type: 'link', href: 'https://a.com/p_(1)', title: 'T', children: [text('x')] }
  ]);
  assert.deepEqual(M.parseInline('![a *cat*](http://i.com/c.png)'), [
    { type: 'image', src: 'http://i.com/c.png', title: '', alt: 'a cat' }
  ]);
  for (const bad of ['[x](javascript:alert(1))', '[x](JAVASCRIPT:alert(1))', '[x](data:text/html,hi)', '[x](/relative)',
    '[x](#top)', '![x](javascript:alert(1))', '[x]( vbscript:msgbox )', '<javascript:alert(1)>', '[x](https:)']) {
    const nodes = M.parseInline(bad);
    assert.ok(nodes.every((n) => n.type === 'text'), bad + ' → ' + JSON.stringify(nodes));
    assert.equal(M.plainText(nodes), bad);
  }
  assert.deepEqual(M.parseInline('<https://q.com/a>'), [{ type: 'link', href: 'https://q.com/a', title: '', children: [text('https://q.com/a')] }]);
  assert.deepEqual(M.parseInline('see https://ex.com/a.b).'), [
    text('see '), { type: 'link', href: 'https://ex.com/a.b', title: '', children: [text('https://ex.com/a.b')] }, text(').')
  ]);
  // A badge: an image inside a link; links never nest.
  assert.equal(html('[![b](https://i/x.png)](https://l.com)'), '<p><a href="https://l.com"><img src="https://i/x.png" alt="b"></a></p>\n');
  assert.equal(html('[a [b](https://x.com) c](https://y.com)'), '<p><a href="https://y.com">a [b](https://x.com) c</a></p>\n');
  assert.equal(M.isSafeUrl('https://a\u0000b'), false);
});

test('fenced and indented code blocks keep their text exactly', () => {
  assert.deepEqual(M.parse('```js extra\n<b> & *x*\n\n  indented\n```').children, [
    { type: 'code', lang: 'js', text: '<b> & *x*\n\n  indented' }
  ]);
  assert.deepEqual(M.parse('~~~~\nno close').children, [{ type: 'code', lang: '', text: 'no close' }]);
  assert.deepEqual(M.parse('    a\n\n    b\n\nafter').children, [
    { type: 'code', lang: '', text: 'a\n\nb' }, { type: 'paragraph', children: [text('after')] }
  ]);
  assert.equal(M.parse('```"><script>\nx\n```').children[0].lang, 'script');
});

test('block quotes nest and take lazy continuation lines', () => {
  assert.deepEqual(M.parse('> a\nlazy\n> > b').children, [{
    type: 'blockquote',
    children: [
      { type: 'paragraph', children: [text('a\nlazy')] },
      { type: 'blockquote', children: [{ type: 'paragraph', children: [text('b')] }] }
    ]
  }]);
});

test('lists: bullets, numbers with start, nesting, tight and loose', () => {
  const tree = M.parse('- a\n- b\n  1. c\n  2. d\n     - e\n- f');
  const list = tree.children[0];
  assert.equal(list.type, 'list');
  assert.equal(list.tight, true);
  assert.equal(list.items.length, 3);
  const inner = list.items[1].children[1];
  assert.deepEqual([inner.ordered, inner.start, inner.items.length], [true, 1, 2]);
  assert.equal(inner.items[1].children[1].type, 'list');
  assert.equal(html('3. x\n4. y'), '<ol start="3">\n<li>x</li>\n<li>y</li>\n</ol>\n');
  assert.equal(M.parse('- a\n\n- b').children[0].tight, false);
  assert.equal(html('- a\n\n- b'), '<ul>\n<li><p>a</p>\n</li>\n<li><p>b</p>\n</li>\n</ul>\n');
  // A different bullet starts a new list; a paragraph ends one.
  assert.equal(M.parse('- a\n+ b').children.length, 2);
  assert.deepEqual(M.parse('- a\n\npara').children.map((b) => b.type), ['list', 'paragraph']);
  // Only "1." can interrupt a paragraph.
  assert.deepEqual(M.parse('In 2024. we\n1. one').children.map((b) => b.type), ['paragraph', 'list']);
  assert.deepEqual(M.parse('text\n2. two').children.map((b) => b.type), ['paragraph']);
  // Lazy continuation and "* * *" as a rule, not a list.
  assert.deepEqual(M.parse('- a\nb').children[0].items[0].children, [{ type: 'paragraph', children: [text('a\nb')] }]);
  assert.deepEqual(M.parse('* * *').children, [{ type: 'hr' }]);
});

test('tables: alignment, escaped pipes, short and long rows', () => {
  const t = M.parse('| a | b | c |\n|:--|:-:|--:|\n| 1 | x \\| y |\n| 2 | 3 | 4 | 5 |').children[0];
  assert.equal(t.type, 'table');
  assert.deepEqual(t.align, ['left', 'center', 'right']);
  assert.deepEqual(t.head, [[text('a')], [text('b')], [text('c')]]);
  assert.deepEqual(t.rows[0], [[text('1')], [text('x | y')], []]);
  assert.equal(t.rows[1].length, 3);
  // A mismatched delimiter row isn't a table.
  assert.equal(M.parse('| a | b |\n|---|').children[0].type, 'paragraph');
});

test('toHtml escapes every piece of text and attribute', () => {
  assert.equal(html('<script>alert("x")</script> & \'q\''),
    '<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;q&#39;</p>\n');
  assert.equal(html('[x](https://a.com/?q="><img>&b=1 "t\\"<")'),
    '<p><a href="https://a.com/?q=&quot;&gt;&lt;img&gt;&amp;b=1" title="t&quot;&lt;">x</a></p>\n');
  assert.equal(html('![a"<b](https://i.com/x.png)'), '<p><img src="https://i.com/x.png" alt="a&quot;&lt;b"></p>\n');
  assert.equal(html('`<i>`'), '<p><code>&lt;i&gt;</code></p>\n');
  assert.equal(html('```\n</code></pre><script>\n```'), '<pre><code>&lt;/code&gt;&lt;/pre&gt;&lt;script&gt;\n</code></pre>\n');
  assert.equal(html('| <b> |\n|---|\n| & |'), '<table>\n<thead>\n<tr>\n<th>&lt;b&gt;</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>&amp;</td>\n</tr>\n</tbody>\n</table>\n');
  // A hand-built tree with an unsafe URL never becomes a link.
  assert.equal(M.toHtml({ type: 'document', children: [{ type: 'paragraph', children: [
    { type: 'link', href: 'javascript:alert(1)', title: '', children: [text('x')] },
    { type: 'image', src: 'data:image/png;base64,AA', title: '', alt: 'y' }
  ] }] }), '<p>xy</p>\n');
});

test('a full document renders to the expected HTML', () => {
  const src = '# Title\n\nSome *text* with `code`.\n\n> quote\n\n- one\n- two\n\n---\n\n```sh\nls\n```\n';
  assert.equal(html(src),
    '<h1>Title</h1>\n<p>Some <em>text</em> with <code>code</code>.</p>\n<blockquote>\n<p>quote</p>\n</blockquote>\n' +
    '<ul>\n<li>one</li>\n<li>two</li>\n</ul>\n<hr>\n<pre><code class="language-sh">ls\n</code></pre>\n');
});

test('pathological input stays fast', () => {
  const t0 = Date.now();
  M.parse('['.repeat(3000) + 'x' + ']'.repeat(10));
  M.parse('*a '.repeat(5000));
  M.parse('> '.repeat(500) + 'deep');
  M.parse(('- item\n  '.repeat(200)));
  // Thousands of nested quotes or lists: capped, not a stack overflow.
  const quotes = M.parse('> '.repeat(20000) + 'x');
  assert.match(M.toHtml(quotes), /&gt; &gt; x<\/p>/);
  M.toHtml(M.parse('- '.repeat(20000) + 'x'));
  M.toHtml(M.parse(Array.from({ length: 3000 }, (_, k) => '  '.repeat(k) + '- x').join('\n')));
  M.parse('# heading\n\nSome **text** and [a link](https://x.com).\n\n'.repeat(3000));
  assert.ok(Date.now() - t0 < 3000, 'took ' + (Date.now() - t0) + ' ms');
});

test('review #1: deep inline nesting is capped, not a stack overflow', () => {
  const imgs = M.parse('!['.repeat(3000) + 'x' + '](https://a.com)'.repeat(3000));
  assert.ok(M.toHtml(imgs).includes('<img'));
  const ems = M.toHtml(M.parse('*a '.repeat(5000) + 'x' + ' a*'.repeat(5000)));
  assert.equal((ems.match(/<em>/g) || []).length, 50);
  // Links inside emphasis inside links share the same budget.
  const depth = (nodes) => Math.max(0, ...nodes.map((n) => 1 + depth(n.children || [])));
  const mixed = M.parse(('*[' + '_a ').repeat(400) + 'x' + (' a_' + '](https://l.com)*').repeat(400)).children[0].children;
  assert.ok(depth(mixed) <= 51, 'depth ' + depth(mixed));
  // Ordinary nesting is untouched.
  assert.equal(M.toHtml(M.parse('*a **b _c_ d** e*')), '<p><em>a <strong>b <em>c</em> d</strong> e</em></p>\n');
});

test('review #2: long runs of spaces parse in linear time (no regex backtracking)', () => {
  const sp = ' '.repeat(100000);
  const inputs = ['# a' + sp + 'b', '```a' + sp + 'b', '| a |\n|-' + sp + 'x', 'a' + sp + 'b\nc', 'a' + sp + '\n' + sp + 'b',
    'a\n=' + sp + 'x', '['.repeat(100000), '!['.repeat(50000), '*_'.repeat(50000)];
  for (const s of inputs) {
    const t0 = Date.now();
    M.toHtml(M.parse(s));
    assert.ok(Date.now() - t0 < 500, JSON.stringify(s.slice(0, 12)) + ' took ' + (Date.now() - t0) + ' ms');
  }
  // Heading and fence text are still trimmed, closing #s still dropped.
  assert.equal(html('#   Title   ##   '), '<h1>Title</h1>\n');
  assert.equal(html('# foo#'), '<h1>foo#</h1>\n');
  assert.equal(html('### ###'), '<h3></h3>\n'); // CommonMark: the closing run can be everything
  assert.equal(html('```   js   \nx\n```'), '<pre><code class="language-js">x\n</code></pre>\n');
});

test('review #3: autolinks and bare URLs go through isSafeUrl too', () => {
  for (const s of ['<https://>', '<https://a\u0001b>', 'https://a\u0001b']) {
    const nodes = M.parseInline(s);
    assert.ok(nodes.every((n) => n.type === 'text'), JSON.stringify(s) + ' → ' + JSON.stringify(nodes));
    assert.equal(M.plainText(nodes), s);
  }
  assert.equal(html('<https://>'), '<p>&lt;https://&gt;</p>\n');
  assert.equal(M.parseInline('<https://ok.com>')[0].type, 'link');
});
