// Click-through for regex/. Run: node dev/browser-test.mjs regex
const $ = (id) => `document.getElementById('${id}')`;
const txt = (id) => `${$(id)}.textContent`;

async function setField(t, id, value) {
  await t.ev(`(() => { const el = ${$(id)}; el.focus(); el.select(); })()`);
  await t.send('Input.insertText', { text: value });
  await t.sleep(250);
}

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

  t.check('the example matches three dates', await t.ev(txt('rx-status')) === '3 matches', await t.ev(txt('rx-status')));
  t.check('highlights are <mark> elements', await t.ev(`[...document.querySelectorAll('#rx-highlight mark')].map((m) => m.textContent).join()`) === '2025-03-14,2025-04-01,2026-12-31');
  t.check('named groups in the table', await t.ev(`document.querySelector('#rx-rows tr').textContent.includes('1 year: 2025')`));
  t.check('replace preview with $<name> and $3', (await t.ev(txt('rx-replaced'))).startsWith('Launch on 03/14/2025'), await t.ev(txt('rx-replaced')));

  // Flags by keyboard: focus the m chip and press Space, then Enter on g.
  await t.ev(`document.querySelector('[data-flag="m"]').focus()`);
  await t.key(' ');
  await t.sleep(250);
  t.check('m flag toggled', await t.ev(`document.querySelector('[data-flag="m"]').getAttribute('aria-pressed') === 'true' && ${txt('rx-flags-text')} === 'gm'`));
  await setField(t, 'rx-pattern', '^\\w+');
  t.check('m: ^ at every line', await t.ev(txt('rx-status')) === '3 matches', await t.ev(txt('rx-status')));
  await t.ev(`document.querySelector('[data-flag="g"]').focus()`);
  await t.key('Enter');
  await t.sleep(250);
  t.check('without g: first match only', await t.ev(txt('rx-status')) === '1 match', await t.ev(txt('rx-status')));
  await t.ev(`document.querySelector('[data-flag="g"]').click()`);

  // Typed text is never parsed as HTML.
  await setField(t, 'rx-text', '<img src=x onerror="window.pwned=1"> <b>bold</b>');
  await setField(t, 'rx-pattern', '<(\\w+)');
  t.check('markup in the text stays text', await t.ev(`!document.querySelector('#rx-highlight img, #rx-highlight b') && !window.pwned && document.querySelectorAll('#rx-highlight mark').length === 2`));

  // Invalid pattern.
  await setField(t, 'rx-pattern', 'a(b');
  t.check('invalid pattern shows the error', await t.ev(`${txt('rx-status')} === 'Unterminated group' && ${$('rx-status')}.classList.contains('is-error') && ${$('rx-table-wrap')}.hidden`));

  // Catastrophic backtracking: stopped after the timeout, page stays responsive.
  await setField(t, 'rx-text', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaa!');
  await t.ev(`(() => { const el = ${$('rx-pattern')}; el.value = '(a+)+$'; el.dispatchEvent(new Event('input')); })()`);
  await t.sleep(200); // the worker is now backtracking
  const t0 = Date.now();
  const responsive = await t.ev(`${$('rx-text')}.value.length`);
  const took = Date.now() - t0;
  t.check('page stays responsive while the worker runs', responsive === 30 && took < 100, took + ' ms');
  await t.sleep(700);
  t.check('took too long, worker stopped', (await t.ev(txt('rx-status'))).startsWith('Took too long'), await t.ev(txt('rx-status')));
  await setField(t, 'rx-pattern', 'a+!');
  t.check('a fresh worker takes the next pattern', await t.ev(txt('rx-status')) === '1 match', await t.ev(txt('rx-status')));

  // Review #4: clearing the pattern while a slow job runs sends nothing
  // empty to the worker; the page just asks for a pattern.
  await t.ev(`(() => {
    window.posted = [];
    const orig = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (job) { window.posted.push(job.pattern); return orig.call(this, job); };
    const p = ${$('rx-pattern')};
    p.value = '(a+)+$'; p.dispatchEvent(new Event('input'));
  })()`);
  await t.sleep(200);
  await t.ev(`(() => { const p = ${$('rx-pattern')}; p.value = ''; p.dispatchEvent(new Event('input')); })()`);
  await t.sleep(900);
  t.check('cleared during a slow job: no empty job posted', await t.ev(`JSON.stringify(window.posted)`) === '["(a+)+$"]', await t.ev(`JSON.stringify(window.posted)`));
  t.check('cleared during a slow job: asks for a pattern', await t.ev(txt('rx-status')) === 'Type a pattern to see its matches.', await t.ev(txt('rx-status')));
  await setField(t, 'rx-pattern', 'a+!');

  // Persistence across a reload.
  await setField(t, 'rx-replace', '[$&]');
  await t.go(t.url());
  t.check('pattern, flags, text and replacement survive a reload',
    await t.ev(`${$('rx-pattern')}.value === 'a+!' && ${txt('rx-flags-text')} === 'gm' && ${$('rx-text')}.value.startsWith('aaaa') && ${txt('rx-replaced')} === '[aaaaaaaaaaaaaaaaaaaaaaaaaaaaa!]'`),
    await t.ev(txt('rx-replaced')));

  // Empty pattern: nothing to run.
  await setField(t, 'rx-pattern', '');
  await t.ev(`(() => { const el = ${$('rx-pattern')}; el.value = ''; el.dispatchEvent(new Event('input')); })()`);
  await t.sleep(250);
  t.check('empty pattern asks for one', await t.ev(txt('rx-status')) === 'Type a pattern to see its matches.');

  t.check('home link set from site.js', await t.ev(`document.querySelector('a[data-home]').getAttribute('href')`) !== '/');
  await t.ev('localStorage.clear()');
  for (const w of [320, 390]) {
    await t.viewport(w, 800, { mobile: true });
    await t.go(t.url());
    t.check(`fits ${w}px`, await t.fitsWidth());
    // Review #6: flag names are clipped, not removed, on narrow screens.
    t.check(`${w}px: flag names stay in the accessibility tree`, await t.ev(`(() => {
      const span = document.querySelector('[data-flag="i"] span');
      return getComputedStyle(span).display !== 'none' && span.getBoundingClientRect().width <= 1;
    })()`));
  }
  await fits320(t, 'long pattern, text, matches and groups', '(() => { const setVal = (el, v) => { el.value = v; el.dispatchEvent(new Event(\'input\')); }; setVal(document.getElementById(\'rx-pattern\'), \'(?<aVeryLongGroupNameIndeed>\' + \'x\'.repeat(150) + \')(y*)\'); setVal(document.getElementById(\'rx-text\'), \'x\'.repeat(150) + \'y\'.repeat(300) + \' \' + \'Pneumonoultramicroscopicsilicovolcanoconiosis\'.repeat(4)); setVal(document.getElementById(\'rx-replace\'), \'$<aVeryLongGroupNameIndeed>\'.repeat(10)); document.querySelector(\'[data-flag="d"]\').click(); })()');
  await fits320(t, 'a long error', "(() => { const setVal = (el, v) => { el.value = v; el.dispatchEvent(new Event('input')); }; setVal(document.getElementById('rx-pattern'), '(' + 'x'.repeat(300)); })()");
}
