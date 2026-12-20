// Click-through for markdown/. Run: node dev/browser-test.mjs markdown
const $ = (id) => `document.getElementById('${id}')`;
const q = (sel) => `document.querySelector('#md-preview ${sel}')`;

// dev/cdp.mjs fitsWidth() can't see overflow under mobile emulation (Chrome
// widens innerWidth to fit the page), so measure against 320 directly.
async function fits320(t, name, fill) {
  await t.viewport(320, 800, { mobile: true });
  await t.go(t.url());
  await t.ev(fill);
  await t.sleep(400);
  const w = await t.ev('document.documentElement.scrollWidth');
  t.check(`320px with long content: ${name}`, w <= 320, 'scrollWidth ' + w);
}

export default async function (t) {
  await t.go(t.url());
  await t.ev('localStorage.clear()');
  await t.go(t.url());

  t.check('first visit shows the sample', await t.ev(`${q('h1')}.textContent === 'Markdown Preview' && !!${q('table')} && !!${q('pre code.language-js')}`));
  t.check('side by side on a wide screen', await t.ev(`(() => { const [a, b] = document.querySelectorAll('.md-pane'); return a.getBoundingClientRect().top === b.getBoundingClientRect().top && a.getBoundingClientRect().right < b.getBoundingClientRect().left; })()`));

  // Clear, then type: the preview follows.
  await t.ev(`${$('md-clear')}.click()`);
  t.check('Clear empties the editor and the preview', await t.ev(`${$('md-input')}.value === '' && ${$('md-preview')}.childNodes.length === 0`));
  await t.click('#md-input');
  await t.send('Input.insertText', { text: '# Hi *there*\n\n- [ok](https://example.com)\n- [bad](javascript:alert(1))\n\n<img src=x onerror="window.pwned=1">' });
  await t.sleep(150);
  t.check('heading with emphasis', await t.ev(`${q('h1')}.innerHTML`) === 'Hi <em>there</em>');
  t.check('http link is a link, opens in a new tab safely', await t.ev(`(() => { const a = ${q('a')}; return a.getAttribute('href') === 'https://example.com' && a.target === '_blank' && a.rel.includes('noopener'); })()`));
  t.check('javascript: link stays text', await t.ev(`document.querySelectorAll('#md-preview a').length === 1 && ${$('md-preview')}.textContent.includes('[bad](javascript:alert(1))')`));
  t.check('raw HTML shows as text, never runs', await t.ev(`!${q('img')} && !window.pwned && ${$('md-preview')}.textContent.includes('<img src=x')`));

  // Keyboard: Enter and typing in the editor.
  await t.key('Enter');
  await t.key('Enter');
  await t.send('Input.insertText', { text: '| a | b |\n|---|--:|\n| 1 | 2 |' });
  await t.sleep(150);
  t.check('table with alignment', await t.ev(`${q('td:last-child')}.style.textAlign`) === 'right');

  // Copy HTML (clipboard permission granted for the test) and read it back.
  await t.send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'], origin: new URL(t.url()).origin }).catch(() => {});
  await t.ev(`${$('md-copy')}.click()`);
  await t.sleep(200);
  t.check('Copy HTML says so', await t.ev(`${$('md-status')}.textContent`) === 'HTML copied.', await t.ev(`${$('md-status')}.textContent`));
  const clip = await t.ev('navigator.clipboard.readText().catch((e) => "ERR " + e.message)');
  t.check('copied HTML is escaped', clip.startsWith('<h1>Hi <em>there</em></h1>') && clip.includes('&lt;img src=x onerror=&quot;window.pwned=1&quot;&gt;'), clip.slice(0, 60));

  // Download .md is named after the first heading and holds the source.
  const dl = await t.ev(`new Promise((resolve) => {
    const orig = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      HTMLAnchorElement.prototype.click = orig;
      fetch(this.href).then((r) => r.text()).then((body) => resolve(this.download + '|' + body));
    };
    ${$('md-download')}.click();
  })`);
  t.check('Download .md', dl.startsWith('hi-there.md|# Hi *there*'), dl.slice(0, 30));

  // Persistence across a reload.
  await t.sleep(400);
  await t.go(t.url());
  t.check('text survives a reload', await t.ev(`${$('md-input')}.value.startsWith('# Hi *there*') && ${q('h1')}.textContent === 'Hi there'`));
  await t.ev(`${$('md-sample')}.click()`);
  t.check('Sample button restores the sample', await t.ev(`${q('h1')}.textContent`) === 'Markdown Preview');

  t.check('home link set from site.js', await t.ev(`document.querySelector('a[data-home]').getAttribute('href')`) !== '/');
  for (const w of [320, 390]) {
    await t.viewport(w, 800, { mobile: true });
    await t.go(t.url());
    t.check(`fits ${w}px`, await t.fitsWidth());
    t.check(`stacked at ${w}px`, await t.ev(`(() => { const [a, b] = document.querySelectorAll('.md-pane'); return b.getBoundingClientRect().top >= a.getBoundingClientRect().bottom; })()`));
  }
  await fits320(t, 'long words, URLs, code, a wide table, an image', "(() => { const setVal = (el, v) => { el.value = v; el.dispatchEvent(new Event('input')); }; setVal(document.getElementById('md-input'), '# ' + 'Pneumonoultramicroscopicsilicovolcanoconiosis'.repeat(4) + '\\n\\n' + 'https://example.com/' + 'a-very-long-path-segment/'.repeat(8) + ' [link](' + 'https://example.com/' + 'a-very-long-path-segment/'.repeat(8) + ')\\n\\n```\\n' + 'x'.repeat(400) + '\\n```\\n\\n' + '| ' + Array.from({ length: 12 }, (_, i) => 'column' + i).join(' | ') + ' |\\n|' + '---|'.repeat(12) + '\\n| ' + Array.from({ length: 12 }, () => 'cellvalue').join(' | ') + ' |\\n\\n> ' + 'Pneumonoultramicroscopicsilicovolcanoconiosis'.repeat(4) + '\\n\\n- `' + 'y'.repeat(200) + '`\\n\\n![a](https://example.com/x.png)'); })()");
}
