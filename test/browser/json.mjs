// Click-through for json/. Run: node dev/browser-test.mjs json
const $ = (id) => `document.getElementById('${id}')`;
const txt = (id) => `${$(id)}.textContent`;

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

  t.check('empty state', await t.ev(`${txt('js-status')} === 'Paste or type some JSON.' && ${$('js-copy')}.disabled`));

  await t.click('#js-input');
  await t.send('Input.insertText', { text: '{"b": 1, "a": [true, null], "n": 12345678901234567890}' });
  await t.sleep(200);
  t.check('valid JSON formatted with 2 spaces', await t.ev(txt('js-output')) === '{\n  "b": 1,\n  "a": [\n    true,\n    null\n  ],\n  "n": 12345678901234567890\n}',
    await t.ev(txt('js-output')));
  t.check('valid status', (await t.ev(txt('js-status'))).startsWith('Valid JSON · 3 keys'), await t.ev(txt('js-status')));

  await t.ev(`document.querySelector('[data-indent="min"]').click()`);
  t.check('Minify', await t.ev(txt('js-output')) === '{"b":1,"a":[true,null],"n":12345678901234567890}');
  // Keyboard: Tab to the sort checkbox is fiddly to count; focus it and press Space.
  await t.ev(`${$('js-sort')}.focus()`);
  await t.key(' ');
  t.check('Sort keys', await t.ev(txt('js-output')) === '{"a":[true,null],"b":1,"n":12345678901234567890}');
  await t.ev(`document.querySelector('[data-indent="tab"]').click()`);
  t.check('Tab indent', (await t.ev(txt('js-output'))).includes('\n\t"a": [\n\t\t'));

  // Copy (clipboard permission granted for the test) and Download (anchor click intercepted).
  await t.send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'], origin: new URL(t.url()).origin }).catch(() => {});
  await t.ev(`${$('js-copy')}.click()`);
  await t.sleep(200);
  t.check('Copy says copied', await t.ev(txt('js-status')) === 'Copied.', await t.ev(txt('js-status')));
  // Review #5: a second Copy just before the first flash ends restarts it,
  // and the status still goes back to the real one afterwards.
  await t.sleep(900); // ~1.1 s after the first click
  await t.ev(`${$('js-copy')}.click()`);
  await t.sleep(500); // past the first flash's 1.5 s
  t.check('second Copy keeps "Copied." for its own 1.5 s', await t.ev(txt('js-status')) === 'Copied.', await t.ev(txt('js-status')));
  await t.sleep(1300);
  t.check('then back to the valid-JSON status', (await t.ev(txt('js-status'))).startsWith('Valid JSON'), await t.ev(txt('js-status')));
  const dl = await t.ev(`new Promise((resolve) => {
    const orig = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      HTMLAnchorElement.prototype.click = orig;
      fetch(this.href).then((r) => r.text()).then((body) => resolve(this.download + '|' + body));
    };
    ${$('js-download')}.click();
  })`);
  t.check('Download gives the formatted file', dl.startsWith('data.json|{\n\t"a"') && dl.endsWith('}\n'), dl.slice(0, 30));

  // Persistence across a reload.
  await t.sleep(600);
  await t.go(t.url());
  t.check('text and settings survive a reload', await t.ev(`${$('js-input')}.value.startsWith('{"b": 1') && ${$('js-sort')}.checked && document.querySelector('[data-indent="tab"]').getAttribute('aria-pressed') === 'true'`));

  // An error: line/column, Go to error selects the spot.
  await t.ev(`(() => { const i = ${$('js-input')}; i.value = '{\\n  "a": 1,\\n  "b": [1, 2,],\\n}'; i.dispatchEvent(new Event('input')); })()`);
  await t.sleep(200);
  t.check('error with line and column', await t.ev(txt('js-status')) === "Line 3, column 13: Trailing comma before ']'", await t.ev(txt('js-status')));
  t.check('no output, Copy disabled on error', await t.ev(`${txt('js-output')} === '' && ${$('js-copy')}.disabled && !${$('js-goto')}.hidden`));
  await t.ev(`${$('js-goto')}.click()`);
  t.check('Go to error selects the comma', await t.ev(`(() => { const i = ${$('js-input')}; return document.activeElement === i && i.value.slice(i.selectionStart, i.selectionEnd); })()`) === ',');

  // Sample button, then Ctrl+Enter replaces the text with the formatted JSON.
  await t.ev(`${$('js-sample')}.click()`);
  await t.ev(`document.querySelector('[data-indent="2"]').click()`);
  await t.ev(`${$('js-input')}.focus()`);
  await t.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 2 });
  await t.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 2 });
  await t.sleep(200);
  t.check('Ctrl+Enter formats the input in place', await t.ev(`${$('js-input')}.value.startsWith('{\\n  "born": 1815,')`), await t.ev(`${$('js-input')}.value.slice(0, 30)`));

  // A ~1 MB document: formats without a long freeze, output display capped.
  const ms = await t.ev(`(() => {
    const big = JSON.stringify(Array.from({ length: 12000 }, (_, i) => ({ id: i, name: 'item ' + i, tags: ['a', 'b'], v: i * 1.5 })));
    const i = ${$('js-input')};
    i.value = big;
    i.dispatchEvent(new Event('input'));
    // The longest gap between frames while it parses, formats and draws.
    return new Promise((r) => {
      let last = performance.now();
      let worst = 0;
      const end = last + 1500;
      (function tick(now) {
        worst = Math.max(worst, now - last);
        last = now;
        if (now < end) requestAnimationFrame(tick); else r(Math.round(worst));
      })(last);
    });
  })()`);
  t.check('1 MB: big output is capped in the box', await t.ev(`!${$('js-truncated')}.hidden && ${txt('js-output')}.length === 200000`));
  t.check('1 MB: no frame gap over 400 ms', ms < 400, 'longest gap ' + ms + ' ms');

  t.check('home link set from site.js', await t.ev(`document.querySelector('a[data-home]').getAttribute('href')`) !== '/');
  await t.ev(`(() => { const i = ${$('js-input')}; i.value = '{"a":[1,2,3],"long":"${'x'.repeat(200)}"}'; i.dispatchEvent(new Event('input')); })()`);
  await t.sleep(600);
  for (const w of [320, 390]) {
    await t.viewport(w, 800, { mobile: true });
    await t.go(t.url());
    t.check(`fits ${w}px`, await t.fitsWidth());
  }
  await fits320(t, 'long keys, strings and numbers', "(() => { const setVal = (el, v) => { el.value = v; el.dispatchEvent(new Event('input')); }; setVal(document.getElementById('js-input'), JSON.stringify({ ['k'.repeat(200)]: 'v'.repeat(500), n: 1e300, nested: { list: Array.from({ length: 50 }, (_, i) => i) } })); })()");
  await fits320(t, 'a long error message', '(() => { const setVal = (el, v) => { el.value = v; el.dispatchEvent(new Event(\'input\')); }; setVal(document.getElementById(\'js-input\'), \'{"\' + \'x\'.repeat(300) + \'": tru\' + \'e\'.repeat(300) + \'}\'); })()');
}
