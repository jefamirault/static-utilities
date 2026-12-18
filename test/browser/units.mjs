// Click-through for units/. Run: node dev/browser-test.mjs units
const $ = (id) => `document.getElementById('${id}')`;
const val = (id) => `${$(id)}.value`;
// Set a field as if typed: value + an input event.
const type = (id, text) => `(() => { const el = ${$(id)}; el.value = ${JSON.stringify(text)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`;
const pickUnit = (id, unit) => `(() => { const el = ${$(id)}; el.value = ${JSON.stringify(unit)}; el.dispatchEvent(new Event('change', { bubbles: true })); })()`;

export default async function (t) {
  await t.go(t.url());
  await t.ev('localStorage.clear()');
  await t.go(t.url());

  t.check('starts at 1 inch = 2.54 cm', await t.ev(`${val('val-a')} + '|' + ${val('val-b')}`) === '1|2.54');
  t.check('sentence', await t.ev(`${$('status')}.textContent`) === '1 inch = 2.54 centimeters');
  t.check('table lists every length unit', await t.ev(`document.querySelectorAll('#all tr').length`) === 11);
  t.check('table: target row marked', await t.ev(`document.querySelector('#all .is-target .pick').textContent`) === 'centimeter');

  // Typing with real keys in the left box.
  await t.ev(`${$('val-a')}.focus(); ${$('val-a')}.select()`);
  for (const k of '12') await t.key(k);
  t.check('typing on the left converts', await t.ev(val('val-b')) === '30.48', await t.ev(val('val-b')));
  await t.key('s');
  t.check('shortcuts are off while typing', await t.ev(`${val('unit-a')} + '|' + ${val('val-a')}`) === 'in|12s');
  await t.key('Backspace');

  // Typing on the right converts back.
  await t.ev(type('val-b', '100'));
  t.check('typing on the right converts back', await t.ev(val('val-a')) === '39.37007874', await t.ev(val('val-a')));
  t.check('right side is now the source in the sentence', await t.ev(`${$('status')}.textContent`) === '100 centimeters = 39.37007874 inches');

  // A float-epsilon result that displays as 1 reads as singular.
  await t.ev(type('val-b', '2.54'));
  t.check('2.54 cm = 1 inch (singular)', await t.ev(`${$('status')}.textContent`) === '2.54 centimeters = 1 inch', await t.ev(`${$('status')}.textContent`));
  await t.ev(type('val-b', '100'));

  // Changing a unit keeps the number typed and recomputes the other side.
  await t.ev(pickUnit('unit-a', 'ft'));
  t.check('unit change keeps the typed side', await t.ev(`${val('val-b')} + '|' + ${val('val-a')}`) === '100|3.280839895');

  // Junk input is flagged and clears the other side.
  await t.ev(type('val-b', '12abc'));
  t.check('junk is flagged', await t.ev(`${$('val-b')}.getAttribute('aria-invalid') === 'true' && ${val('val-a')} === '' && ${$('status')}.classList.contains('is-error')`));
  await t.ev(type('val-b', '1,5'));
  t.check('decimal comma accepted', await t.ev(val('val-a')) === '0.04921259843', await t.ev(val('val-a')));
  await t.ev(type('val-b', '0,125'));
  t.check('0,125 is a decimal comma, not 125', await t.ev(`${$('status')}.textContent`).then((x) => x.startsWith('0.125 centimeters =')));

  // Clicking a table row makes that unit the target.
  await t.ev(type('val-a', '1'));
  await t.click('#all tr:nth-child(10) .pick'); // mile
  t.check('table row click sets the target unit', await t.ev(`${val('unit-b')} + '|' + ${val('val-b')}`) === 'mi|0.0001893939394', await t.ev(`${val('unit-b')} + '|' + ${val('val-b')}`));

  // Enter on a row's button keeps keyboard focus on that row.
  await t.ev(`document.querySelector('#all tr:nth-child(9) .pick').focus()`);
  await t.key('Enter');
  t.check('Enter on a row sets it and keeps focus there', await t.ev(`${val('unit-b')} + '|' + (document.activeElement.dataset.unit || document.activeElement.tagName)`) === 'yd|yd', await t.ev(`${val('unit-b')} + '|' + (document.activeElement.dataset.unit || document.activeElement.tagName)`));
  await t.click('#all tr:nth-child(10) .pick'); // back to mile

  // Swap button, then S key.
  await t.ev(`${$('swap')}.click()`);
  t.check('swap swaps units and values', await t.ev(`[${val('unit-a')}, ${val('val-a')}, ${val('unit-b')}, ${val('val-b')}].join('|')`) === 'mi|0.0001893939394|ft|1');
  await t.ev('document.activeElement.blur()');
  await t.key('s');
  t.check('S swaps back', await t.ev(`[${val('unit-a')}, ${val('val-a')}, ${val('unit-b')}, ${val('val-b')}].join('|')`) === 'ft|1|mi|0.0001893939394');

  // Categories by click and by key.
  await t.click('#cats [data-cat="temperature"]');
  t.check('temperature: 1 °F → °C', await t.ev(`${val('unit-a')} + '|' + ${val('val-b')}`) === 'f|-17.22222222', await t.ev(val('val-b')));
  await t.ev(type('val-a', '-40'));
  t.check('-40 °F = -40 °C', await t.ev(val('val-b')) === '-40');
  await t.ev(type('val-a', '98.6'));
  t.check('98.6 °F = 37 °C (no float noise)', await t.ev(val('val-b')) === '37');
  await t.ev('document.activeElement.blur()');
  await t.key(']');
  t.check('] goes to the next category', await t.ev(`document.querySelector('#cats [aria-pressed="true"]').dataset.cat`) === 'volume');
  await t.key('['); await t.key('[');
  t.check('[ goes back', await t.ev(`document.querySelector('#cats [aria-pressed="true"]').dataset.cat`) === 'mass');
  await t.click('#cats [data-cat="data"]');
  await t.ev(type('val-a', '1'));
  t.check('1 GB = 0.9313225746 GiB', await t.ev(val('val-b')) === '0.9313225746');
  await t.ev(pickUnit('unit-a', 'PB'));
  await t.ev(type('val-a', '1000'));
  await t.ev(pickUnit('unit-b', 'bit'));
  t.check('huge values in e-notation', await t.ev(val('val-b')) === '8e18');
  t.check('table shows × 10 with a superscript', await t.ev(`[...document.querySelectorAll('#all tr')].find((r) => r.querySelector('.pick').textContent === 'bit').querySelector('.num').textContent`) === '8 \u00d7 1018');
  await t.key('/');
  t.check('/ focuses the source box', await t.ev(`document.activeElement.id`) === 'val-a');

  // Persistence: the category, the units per category and the value.
  await t.go(t.url());
  t.check('reload keeps category, units and value', await t.ev(`[document.querySelector('#cats [aria-pressed="true"]').dataset.cat, ${val('unit-a')}, ${val('unit-b')}, ${val('val-a')}].join('|')`) === 'data|PB|bit|1000');
  await t.click('#cats [data-cat="length"]');
  t.check('each category remembers its own pair', await t.ev(`${val('unit-a')} + '|' + ${val('unit-b')}`) === 'ft|mi');

  // Shared pieces and narrow screens
  t.check('home link set from site.js', await t.ev(`document.querySelector('a[data-home]').getAttribute('href')`) !== '/');
  for (const w of [320, 390]) {
    await t.viewport(w, 800, { mobile: true });
    await t.go(t.url());
    await t.click('#cats [data-cat="energy"]');
    await t.ev(type('val-a', '123456789'));
    t.check(`fits ${w}px`, await t.fitsWidth());
    // Mobile emulation can widen innerWidth to the content, so fitsWidth()
    // alone misses overflow: compare with the real width. Long content:
    // the longest unit names and big negative numbers in every row.
    await t.ev(`(() => { const a = ${$('unit-a')}; a.value = 'kcal'; a.dispatchEvent(new Event('change')); const b = ${$('unit-b')}; b.value = 'eV'; b.dispatchEvent(new Event('change')); })()`);
    await t.ev(type('val-a', '-987654321.123456'));
    const sw = await t.ev(`document.documentElement.scrollWidth`);
    t.check(`no overflow at ${w}px with long numbers (scrollWidth ${sw})`, sw <= w);
  }
}
