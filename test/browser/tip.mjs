// Click-through for tip/. Run: node dev/browser-test.mjs tip
const $ = (id) => `document.getElementById('${id}')`;
const text = (id) => `${$(id)}.textContent`;
const type = (id, v) => `(() => { const el = ${$(id)}; el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`;
const results = `[${text('r-tip')}, ${text('r-total')}, ${text('r-each')}].join(' ')`;

export default async function (t) {
  await t.go(t.url());
  await t.ev('localStorage.clear()');
  await t.go(t.url());
  const lang = await t.ev('navigator.language');
  t.check('headless runs in en-US (the expected strings assume it)', lang === 'en-US', lang);

  t.check('18% chosen by default', await t.ev(`document.querySelector('#presets [aria-pressed="true"]').dataset.pct`) === '18');
  t.check('$ symbol from Intl in the fields', await t.ev(`document.querySelector('.cur').textContent`) === '$');
  t.check('empty bill shows $0.00', await t.ev(results) === '$0.00 $0.00 $0.00', await t.ev(results));

  // Typing the bill with real keys.
  await t.ev(`${$('bill')}.focus()`);
  for (const k of '50') await t.key(k);
  t.check('18% of $50', await t.ev(results) === '$9.00 $59.00 $59.00', await t.ev(results));
  await t.key('2');
  t.check('number keys type in the field, not pick a preset', await t.ev(`${$('bill')}.value + '|' + document.querySelector('#presets [aria-pressed="true"]').dataset.pct`) === '502|18');
  await t.ev(type('bill', '84.37'));

  // Presets by click and key, split three ways with leftover cents.
  await t.click('#presets [data-pct="20"]');
  await t.ev(`document.activeElement.blur(); ${type('people', '3')}`);
  t.check('20% split three ways', await t.ev(results) === '$16.87 $101.24 $33.75', await t.ev(results));
  t.check('who pays the extra cent', await t.ev(`[...document.querySelectorAll('#shares li')].map((li) => li.textContent).join(' / ')`) === 'People 1\u20132$33.75 / Person 3$33.74 / People 1\u20132 pay $0.01 more each so the shares add up to the total.');
  await t.ev('document.activeElement.blur()');
  await t.key('1');
  t.check('1 picks 15%', await t.ev(text('r-tip')) === '$12.66');
  await t.key('+');
  t.check('+ adds a person', await t.ev(`${$('people')}.value`) === '4');
  await t.key('-'); await t.key('-');
  t.check('- removes people', await t.ev(`${$('people')}.value`) === '2');
  await t.ev(`${$('fewer')}.click(); ${$('fewer')}.click()`);
  t.check('never fewer than 1', await t.ev(`${$('people')}.value + '|' + ${text('r-each-note')}`) === '1|just you');
  await t.ev(`${$('more')}.click(); ${$('more')}.click()`);

  // Custom percentage.
  await t.ev(type('custom', '17.5'));
  t.check('custom 17.5% unpresses the presets', await t.ev(`!document.querySelector('#presets [aria-pressed="true"]') && ${text('r-tip')}`) === '$14.76');
  await t.ev(type('custom', 'abc'));
  t.check('bad custom % is flagged and ignored', await t.ev(`${$('custom')}.getAttribute('aria-invalid') + '|' + ${text('r-tip')}`) === 'true|$14.76');
  await t.click('#presets [data-pct="25"]');
  t.check('a preset clears the error mark on Custom', await t.ev(`${$('custom')}.hasAttribute('aria-invalid') + '|' + ${$('custom')}.value`) === 'false|');
  await t.ev(`${$('custom')}.focus(); ${type('custom', 'abc')}; ${$('custom')}.blur()`);
  t.check('leaving Custom clears its error mark too', await t.ev(`${$('custom')}.hasAttribute('aria-invalid')`) === false);
  await t.ev(type('custom', '20'));

  // Tax and before/after.
  await t.ev(type('tax', '6.12'));
  await t.click('#base [data-base="pre"]');
  t.check('tip before tax', await t.ev(`${text('r-tip')} + '|' + ${text('r-tip-note')}`) === '$15.65|20% of $78.25', await t.ev(text('r-tip-note')));
  await t.ev(type('tax', '90'));
  t.check('tax above the bill is an error', await t.ev(`${text('status')} !== '' && ${text('r-total')} === '\u2013'`));
  await t.ev(type('tax', '6.12'));
  t.check('error clears', await t.ev(text('status')) === '');

  // Rounding: by click, then R cycles.
  await t.click('#round [data-round="total"]');
  t.check('round the total up', await t.ev(`${text('r-total')} + '|' + ${text('r-total-note')}`) === '$101.00|rounded up by $0.98', await t.ev(`${text('r-total')} + '|' + ${text('r-total-note')}`));
  // $101.00 doesn't split three ways evenly: the cents are spread as usual.
  t.check('rounded total, split to the cent', await t.ev(`${text('r-each')} + '|' + ${text('r-each-note')}`) === '$33.67|2 \u00d7 $33.67, 1 \u00d7 $33.66');
  await t.ev('document.activeElement.blur()');
  await t.key('r');
  t.check('R: round each up', await t.ev(`${text('r-each')} + '|' + ${text('r-total')} + '|' + document.querySelectorAll('#shares li').length`) === '$34.00|$102.00|0');
  await t.key('r');
  t.check('R: back to no rounding', await t.ev(`document.querySelector('#round [aria-pressed="true"]').dataset.round`) === 'none');
  await t.key('r');

  // Currency picker: euros, then yen (no minor unit).
  await t.ev(`(() => { const s = ${$('currency')}; s.value = 'JPY'; s.dispatchEvent(new Event('change')); })()`);
  await t.ev(type('bill', '8437'));
  await t.ev(type('tax', ''));
  t.check('yen: whole units', await t.ev(`document.querySelector('.cur').textContent + '|' + ${text('r-total')}`) === '\u00a5|\u00a510,124', await t.ev(text('r-total')));

  // Persistence: tip %, before tax, rounding, currency. Not the bill.
  await t.ev(type('custom', '22.5'));
  await t.go(t.url());
  const kept = await t.ev(`[${$('custom')}.value, document.querySelector('#base [aria-pressed="true"]').dataset.base, document.querySelector('#round [aria-pressed="true"]').dataset.round, ${$('currency')}.value, ${$('bill')}.value].join('|')`);
  t.check('reload keeps the settings', kept === '22.5|pre|total|JPY|', kept);
  await t.ev(`(() => { const s = ${$('currency')}; s.value = 'USD'; s.dispatchEvent(new Event('change')); })()`);
  await t.click('#presets [data-pct="25"]');
  await t.go(t.url());
  t.check('a preset is kept too; picking the locale currency follows the locale again', await t.ev(`document.querySelector('#presets [aria-pressed="true"]').dataset.pct + '|' + JSON.parse(localStorage.getItem('tip:settings')).currency`) === '25|null');
  await t.key('/');
  t.check('/ focuses the bill', await t.ev('document.activeElement.id') === 'bill');

  // Shared pieces and narrow screens
  t.check('home link set from site.js', await t.ev(`document.querySelector('a[data-home]').getAttribute('href')`) !== '/');
  for (const w of [320, 390]) {
    await t.viewport(w, 800, { mobile: true });
    await t.go(t.url());
    await t.ev('localStorage.clear()');
    await t.go(t.url());
    await t.ev(`${type('bill', '12345678.90')}; ${type('tax', '1000')}; ${type('people', '7')}`);
    t.check(`fits ${w}px`, await t.fitsWidth());
    // Mobile emulation can widen innerWidth to the content, so fitsWidth()
    // alone misses overflow: compare with the real width. The largest bill,
    // 99 people, an uneven split and a custom tip.
    await t.ev(`${type('bill', '99,999,999.99')}; ${type('tax', '9,999,999.99')}; ${type('people', '99')}; ${type('custom', '17.25')}`);
    const sw = await t.ev(`document.documentElement.scrollWidth`);
    t.check(`no overflow at ${w}px with a huge bill (scrollWidth ${sw})`, sw <= w);
    const total = await t.ev(`document.getElementById('r-total').textContent`);
    t.check(`huge bill computed at ${w}px`, total === '$117,249,999.99', total);
  }
}
