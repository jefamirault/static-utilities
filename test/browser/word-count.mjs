// Click-through for word-count/. Run: node dev/browser-test.mjs word-count
const $ = (id) => `document.getElementById('${id}')`;
const val = (id) => `${$(id)}.textContent`;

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

  t.check('starts empty at zero', await t.ev(`${$('wc-text')}.value === '' && ${val('st-words')} === '0' && !${$('wc-top-empty')}.hidden`));

  // Typing goes through the real input path (Input.insertText fires input).
  await t.click('#wc-text');
  await t.send('Input.insertText', { text: 'The cat sat. The dog ran! 👍🏽' });
  await t.key('Enter');
  await t.key('Enter');
  await t.send('Input.insertText', { text: 'A new paragraph about the cat.' });
  await t.sleep(150);
  t.check('words counted live', await t.ev(val('st-words')) === '12', await t.ev(val('st-words')));
  t.check('emoji with skin tone is one character', await t.ev(val('st-chars')) === '59', await t.ev(val('st-chars')));
  t.check('sentences, paragraphs, lines', await t.ev(`[${val('st-sentences')}, ${val('st-paragraphs')}, ${val('st-lines')}].join()`) === '3,2,3',
    await t.ev(`[${val('st-sentences')}, ${val('st-paragraphs')}, ${val('st-lines')}].join()`));
  t.check('reading time shown', /sec$/.test(await t.ev(val('st-read'))));
  t.check('top word is "the"', await t.ev(`document.querySelector('#wc-top .top-word').textContent`) === 'the');

  // Stop-word toggle by keyboard: focus the checkbox and press Space.
  await t.ev(`${$('wc-stop')}.focus()`);
  await t.key(' ');
  await t.sleep(50);
  t.check('ignoring common words puts "cat" first', await t.ev(`${$('wc-stop')}.checked && document.querySelector('#wc-top .top-word').textContent`) === 'cat');

  // Character limit: a preset chip, then a custom value that's exceeded.
  await t.ev(`document.querySelector('.chip[data-limit="160"]').click()`);
  t.check('160 preset shows the bar and what is left', await t.ev(`!${$('wc-limit-bar')}.hidden && ${val('wc-limit-text')}`) === '101 of 160 left',
    await t.ev(val('wc-limit-text')));
  await t.click('#wc-limit');
  await t.send('Input.insertText', { text: '50' });
  await t.sleep(50);
  t.check('custom limit: over by 9, red, preset unpressed', await t.ev(`${val('wc-limit-text')} === '9 over the limit of 50' && ${$('wc-limit-text')}.classList.contains('is-over') && document.querySelector('.chip[data-limit="160"]').getAttribute('aria-pressed') === 'false'`),
    await t.ev(val('wc-limit-text')));

  await t.sleep(1400);
  t.check('screen-reader status after a pause', await t.ev(val('wc-status')) === '12 words, 59 characters.', await t.ev(val('wc-status')));

  // Persistence across a reload.
  await t.go(t.url());
  t.check('text, limit and toggle survive a reload', await t.ev(`${$('wc-text')}.value.startsWith('The cat sat.') && ${$('wc-limit')}.value === '50' && ${$('wc-stop')}.checked && ${val('st-words')} === '12'`));

  // Clear, then undo the clear.
  await t.ev(`${$('wc-clear')}.click()`);
  t.check('Clear empties and offers undo', await t.ev(`${$('wc-text')}.value === '' && ${val('st-words')} === '0' && ${val('wc-clear')} === 'Undo clear'`));
  await t.ev(`${$('wc-clear')}.click()`);
  t.check('Undo clear brings the text back', await t.ev(`${val('st-words')} === '12' && ${val('wc-clear')} === 'Clear'`));
  await t.ev(`document.querySelector('.chip[data-limit="0"]').click()`);
  // Review #8: numbers only, with the filter on, is "No words yet".
  await t.ev(`(() => { const el = ${$('wc-text')}; el.value = '123 456'; el.dispatchEvent(new Event('input')); })()`);
  await t.sleep(100);
  t.check('numbers only: "No words yet." even with the filter on', await t.ev(`${$('wc-stop')}.checked && ${val('wc-top-empty')}`) === 'No words yet.', await t.ev(val('wc-top-empty')));
  await t.ev(`(() => { const el = ${$('wc-text')}; el.value = 'the and of'; el.dispatchEvent(new Event('input')); })()`);
  await t.sleep(100);
  t.check('stop words only: "Only common words so far."', await t.ev(val('wc-top-empty')) === 'Only common words so far.');
  await t.ev(`${$('wc-clear')}.click(); ${$('wc-clear')}.click()`);
  t.check('Off hides the limit', await t.ev(`${$('wc-limit-bar')}.hidden && ${$('wc-limit')}.value === ''`));

  t.check('home link set from site.js', await t.ev(`document.querySelector('a[data-home]').getAttribute('href')`) !== '/');
  for (const w of [320, 390]) {
    await t.viewport(w, 800, { mobile: true });
    await t.go(t.url());
    await t.ev(`document.querySelector('.chip[data-limit="280"]').click()`);
    t.check(`fits ${w}px`, await t.fitsWidth());
  }
  await fits320(t, 'long words and a URL, custom limit', "(() => { const setVal = (el, v) => { el.value = v; el.dispatchEvent(new Event('input')); }; setVal(document.getElementById('wc-text'), 'Pneumonoultramicroscopicsilicovolcanoconiosis'.repeat(4) + ' ' + 'https://example.com/' + 'a-very-long-path-segment/'.repeat(8) + ' ' + 'Pneumonoultramicroscopicsilicovolcanoconiosis'.repeat(4)); const l = document.getElementById('wc-limit'); l.value = '1000000'; l.dispatchEvent(new Event('input')); })()");
  await fits320(t, 'a 7-digit count over the limit', '(() => { const setVal = (el, v) => { el.value = v; el.dispatchEvent(new Event(\'input\')); }; setVal(document.getElementById(\'wc-text\'), \'word \'.repeat(250000)); document.querySelector(\'.chip[data-limit="160"]\').click(); })()');
}
