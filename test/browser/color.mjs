// Click-through for color/. Run: node dev/browser-test.mjs color
const $ = (id) => `document.getElementById('${id}')`;
const val = (id) => `${$(id)}.value`;
const type = (id, v) => `(() => { const el = ${$(id)}; el.focus(); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`;
const fields = `['f-hex', 'f-rgb', 'f-hsl', 'f-oklch'].map((id) => document.getElementById(id).value).join(' | ')`;
const badges = `[...document.querySelectorAll('#badges li')].map((li) => li.dataset.grade + ':' + (li.classList.contains('is-pass') ? 'pass' : 'fail')).join(' ')`;

export default async function (t) {
  await t.go(t.url());
  await t.ev('localStorage.clear()');
  await t.go(t.url());

  t.check('starts in sync', await t.ev(fields) === '#549934 | rgb(84, 153, 52) | hsl(101, 49.3%, 40.2%) | oklch(61.56% 0.1523 137.27)', await t.ev(fields));
  t.check('native picker matches', await t.ev(val('pick')) === '#549934');
  t.check('#777 on white = 4.48:1', await t.ev(`${$('ratio')}.textContent`) === '4.48');
  t.check('4.48 fails AA normal, passes AA large', await t.ev(badges) === 'aaNormal:fail aaLarge:pass aaaNormal:fail aaaLarge:fail', await t.ev(badges));
  t.check('badges say Pass / Fail in words', await t.ev(`document.querySelector('#badges .verdict-word').textContent`) === '\u2717 Fail');
  t.check('nine swatches, the color in the middle', await t.ev(`document.querySelectorAll('#palette .swatch').length + '|' + document.querySelector('#palette .is-base').textContent`) === '9|#549934');

  // Typing HSL with real keys: other fields follow, the typed one is left alone.
  await t.ev(`${$('f-hsl')}.focus(); ${$('f-hsl')}.select()`);
  for (const k of '0 100 50') await t.key(k);
  t.check('typing HSL updates the rest', await t.ev(`${val('f-hex')} + ' | ' + ${val('f-hsl')}`) === '#ff0000 | 0 100 50');
  await t.key('Enter');
  t.check('Enter tidies the field', await t.ev(val('f-hsl')) === 'hsl(0, 100%, 50%)');
  await t.ev(`${$('fg-hex')}.focus(); ${$('fg-hex')}.setSelectionRange(7, 7)`);
  await t.key('s');
  t.check('shortcuts off while typing (S typed, not swapped)', await t.ev(`${val('fg-hex')} + ' ' + ${val('bg-hex')}`) === '#777777s #ffffff');
  await t.key('Escape');
  t.check('Escape in a contrast field', await t.ev(val('fg-hex')) === '#777777');

  // Pasting another notation into a field.
  await t.ev(type('f-rgb', '#00f'));
  t.check('hex pasted into RGB', await t.ev(`${val('f-hex')} + ' | ' + ${val('f-oklch')}`) === '#0000ff | oklch(45.2% 0.3132 264.05)', await t.ev(val('f-oklch')));

  // Invalid input: flagged, the color stays, Escape restores.
  await t.ev(type('f-hex', '#12'));
  t.check('bad hex flagged, color kept', await t.ev(`${$('f-hex')}.getAttribute('aria-invalid') + ' | ' + ${val('pick')}`) === 'true | #0000ff');
  await t.key('Escape');
  t.check('Escape restores the field', await t.ev(`${val('f-hex')} + ' | ' + ${$('f-hex')}.hasAttribute('aria-invalid')`) === '#0000ff | false');
  await t.ev(type('f-hex', '#abcdef'));
  await t.key('Escape');
  t.check('Escape undoes a valid edit too', await t.ev(`${val('f-hex')} + ' | ' + ${val('pick')}`) === '#0000ff | #0000ff');
  // Enter commits: a later Escape goes back to the committed color.
  await t.ev(type('f-hex', '#ff0000'));
  await t.key('Enter');
  await t.ev(`(() => { const el = ${$('f-hex')}; el.value = '#12'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await t.key('Escape');
  t.check('Escape after Enter returns to the committed color', await t.ev(`${val('f-hex')} + ' | ' + ${val('pick')}`) === '#ff0000 | #ff0000');
  // Bare digits in RGB are not hex.
  await t.ev(type('f-rgb', '255'));
  t.check('"255" in RGB is incomplete, not #225555', await t.ev(`${$('f-rgb')}.getAttribute('aria-invalid') + ' | ' + ${val('pick')}`) === 'true | #ff0000');
  // Clearing the field clears the error message.
  await t.ev(type('f-rgb', ''));
  t.check('clearing a field clears the error', await t.ev(`${$('status')}.textContent`) === '');
  await t.ev(type('f-rgb', '25'));
  await t.ev(`(() => { const el = ${$('pick')}; el.value = '#0000ff'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  t.check('the native picker clears the error', await t.ev(`${$('status')}.textContent + '|' + ${val('f-rgb')}`) === '|rgb(0, 0, 255)');
  t.check('format labels are real <label for>', await t.ev(`['hex', 'rgb', 'hsl', 'oklch'].every((f) => document.querySelector('label[for="f-' + f + '"]') && !document.querySelector('label button'))`));

  // Out-of-gamut OKLCH is mapped and said so.
  await t.ev(type('f-oklch', 'oklch(70% 0.4 150)'));
  t.check('out-of-gamut OKLCH is brought in, and the status says so', await t.ev(`${$('status')}.textContent.startsWith('Outside the sRGB range')`));
  await t.ev(`${$('f-oklch')}.blur()`);

  // The native picker drives everything.
  await t.ev(`(() => { const el = ${$('pick')}; el.value = '#336699'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  t.check('native picker updates the fields', await t.ev(`${val('f-rgb')} + ' | ' + ${val('f-hsl')}`) === 'rgb(51, 102, 153) | hsl(210, 50%, 40%)');

  // Palette and Use as… buttons, by click.
  await t.click('#palette .swatch:nth-child(9)');
  t.check('swatch click picks the shade', await t.ev(val('f-hex')) === '#0a141f', await t.ev(val('f-hex')));
  await t.ev(`document.querySelector('#palette .swatch:nth-child(5)').focus()`);
  await t.key('Enter');
  t.check('Enter on a swatch keeps focus in the palette', await t.ev(`document.activeElement === document.querySelector('#palette .swatch:nth-child(5)')`));
  await t.click('#use-fg');
  await t.click('#palette .swatch:nth-child(1)');
  await t.click('#use-bg');
  t.check('use as text / background', await t.ev(`${val('fg-hex')} + ' on ' + ${val('bg-hex')}`) === '#0a141f on #ced0d2', await t.ev(`${val('fg-hex')} + ' on ' + ${val('bg-hex')}`));
  t.check('sample uses the pair', await t.ev(`getComputedStyle(${$('sample')}).color + ' / ' + getComputedStyle(${$('sample')}).backgroundColor`) === 'rgb(10, 20, 31) / rgb(206, 208, 210)');
  t.check('high contrast passes everything', await t.ev(badges) === 'aaNormal:pass aaLarge:pass aaaNormal:pass aaaLarge:pass');

  // Contrast fields: type, swap by button and by S.
  await t.ev(type('fg-hex', 'rgb(0, 0, 0)'));
  await t.ev(type('bg-hex', 'fff'));
  await t.ev(`${$('bg-hex')}.blur()`);
  t.check('black on white = 21:1, fields tidied', await t.ev(`${$('ratio')}.textContent + ' ' + ${val('fg-hex')} + ' ' + ${val('bg-hex')}`) === '21 #000000 #ffffff');
  await t.click('#swap');
  t.check('swap button', await t.ev(`${val('fg-hex')} + ' ' + ${val('bg-pick')}`) === '#ffffff #000000');
  await t.ev('document.activeElement.blur()');
  await t.key('s');
  t.check('S swaps back', await t.ev(`${val('fg-hex')} + ' ' + ${val('bg-hex')}`) === '#000000 #ffffff');

  // Copy: the clipboard if allowed, else the text is selected for Ctrl+C.
  await t.click('[data-copy="f-rgb"]');
  await t.sleep(200);
  const copied = await t.ev(`${$('status')}.textContent`);
  t.check('copy reports what it copied', copied === 'Copied rgb(206, 208, 210)' || copied.startsWith('Selected rgb(206, 208, 210)'), copied);

  // Persistence.
  await t.go(t.url());
  t.check('reload keeps all three colors', await t.ev(`${val('f-hex')} + ' ' + ${val('fg-hex')} + ' ' + ${val('bg-hex')}`) === '#ced0d2 #000000 #ffffff');

  // Shared pieces and narrow screens
  t.check('home link set from site.js', await t.ev(`document.querySelector('a[data-home]').getAttribute('href')`) !== '/');
  for (const w of [320, 390]) {
    await t.viewport(w, 800, { mobile: true });
    await t.go(t.url());
    t.check(`fits ${w}px`, await t.fitsWidth());
    // Long OKLCH (three full numbers), and the long out-of-gamut status.
    await t.ev(`(() => { const el = ${$('pick')}; el.value = '#1a7f3c'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    t.check(`OKLCH text not clipped at ${w}px`, await t.ev(`${$('f-oklch')}.scrollWidth <= ${$('f-oklch')}.clientWidth`), await t.ev(val('f-oklch')));
    await t.ev(type('f-oklch', 'oklch(70.123% 0.3999 359.99)'));
    // Mobile emulation can widen innerWidth to the content, so fitsWidth()
    // alone misses overflow: compare with the real width.
    const sw = await t.ev(`document.documentElement.scrollWidth`);
    t.check(`no overflow at ${w}px with long OKLCH and status (scrollWidth ${sw})`, sw <= w);
    await t.ev(`${$('f-oklch')}.blur()`);
  }
}
