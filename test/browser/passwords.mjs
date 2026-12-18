// Click-through for passwords/. Run: node dev/browser-test.mjs passwords
const $ = (id) => `document.getElementById('${id}')`;
const results = `[...document.querySelectorAll('#results code')].map((c) => c.textContent)`;

// dev/cdp.mjs's fitsWidth() compares with window.innerWidth, which mobile
// emulation widens to fit overflowing content; compare with the width asked
// for instead.
const fits = async (t, w) => (await t.ev('document.documentElement.scrollWidth')) <= w;

export default async function (t) {
  await t.go(t.url());
  await t.ev('localStorage.clear()');
  await t.go(t.url());

  // ── Passwords on load
  let list = await t.ev(results);
  t.check('three passwords on load', list.length === 3, list.length);
  t.check('20 characters by default', list.every((p) => p.length === 20), list.join(' '));
  t.check('every class present', list.every((p) => /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p) && /[^a-zA-Z0-9]/.test(p)));
  t.check('all different', new Set(list).size === 3);
  t.check('entropy shown', /≈ 129\.\d bits/.test(await t.ev(`${$('entropy')}.textContent`)), await t.ev(`${$('entropy')}.textContent`));

  // Options regenerate at once.
  await t.ev(`(() => { const r = ${$('pw-length')}; r.value = 12; r.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  list = await t.ev(results);
  t.check('length slider regenerates', list.every((p) => p.length === 12) && await t.ev(`${$('pw-length-out')}.textContent`) === '12');
  await t.click('#pw-symbols');
  await t.click('#pw-upper');
  list = await t.ev(results);
  t.check('unticked classes are left out', list.every((p) => /^[a-z0-9]{12}$/.test(p)), list.join(' '));
  await t.click('#pw-similar');
  list = await t.ev(results);
  t.check('look-alikes avoided', list.every((p) => !/[Il1|O0]/.test(p)), list.join(' '));
  await t.click('#pw-lower');
  t.check('only 0–9 left', await t.ev(`!${$('pw-lower')}.checked && ${$('pw-digits')}.checked`));
  await t.click('#pw-digits');
  t.check('unticking the last class keeps that box ticked', await t.ev(`${$('pw-digits')}.checked && !${$('pw-lower')}.checked`));
  t.check('…and the passwords stay digits only', (await t.ev(results)).every((p) => /^[2-9]{12}$/.test(p)), (await t.ev(results)).join(' '));
  await t.ev(`${$('pw-lower')}.checked = true; ${$('pw-digits')}.checked = true; ${$('pw-lower')}.dispatchEvent(new Event('input', { bubbles: true }))`);

  // Keyboard: G regenerates, P switches.
  await t.ev('document.activeElement.blur()');
  const before = await t.ev(results);
  await t.key('g');
  t.check('G generates new ones', (await t.ev(results)).join() !== before.join());
  await t.key('p');
  t.check('P switches to passphrases', await t.ev(`${$('mode-passphrase')}.getAttribute('aria-pressed') === 'true' && !${$('opts-passphrase')}.hidden && ${$('opts-password')}.hidden`));
  list = await t.ev(results);
  t.check('five words with hyphens', list.every((p) => p.split('-').length >= 5 && /^[a-z-]+$/.test(p)), list.join(' '));
  t.check('passphrase entropy 51.7 bits', (await t.ev(`${$('entropy')}.textContent`)).includes('51.7 bits'));

  await t.click('#pp-cap');
  await t.click('#pp-num');
  await t.ev(`(() => { const s = ${$('pp-sep')}; s.value = ' '; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  list = await t.ev(results);
  t.check('capitalized, spaced, one digit', list.every((p) => p.split(' ').length === 5 && p.split(' ').every((w) => /^[A-Z]/.test(w)) && p.replace(/\D/g, '').length === 1), list.join(' | '));
  await t.ev(`(() => { const s = ${$('count')}; s.value = '10'; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  t.check('ten at once', (await t.ev(results)).length === 10);
  await t.click('#generate');
  t.check('Generate button works', (await t.ev(results)).length === 10);

  // ── Copy: the clipboard, and the fallback when it's refused.
  await t.ev(`navigator.clipboard.writeText = (s) => { window.__copied = s; return Promise.resolve(); }`);
  await t.ev('document.activeElement.blur()');
  await t.key('c');
  await t.sleep(100);
  t.check('C copies the first', await t.ev(`window.__copied === document.querySelector('#results code').textContent && document.querySelector('.copy').textContent === 'Copied'`));
  await t.ev(`navigator.clipboard.writeText = () => Promise.reject(new Error('denied'))`);
  await t.click('#results li:nth-child(2) .copy');
  await t.sleep(100);
  t.check('refused clipboard: selected + told to press Ctrl+C', await t.ev(`getSelection().toString() === document.querySelectorAll('#results code')[1].textContent && ${$('status')}.textContent.includes('Ctrl+C')`));

  // ── Settings survive a reload, the passwords don't.
  const last = await t.ev(results);
  await t.go(t.url());
  t.check('settings remembered', await t.ev(`${$('mode-passphrase')}.getAttribute('aria-pressed') === 'true' && ${$('pp-cap')}.checked && ${$('pp-num')}.checked && ${$('pp-sep')}.value === ' ' && ${$('count')}.value === '10'`));
  t.check('password settings remembered', await t.ev(`${$('pw-length')}.value === '12' && !${$('pw-upper')}.checked && ${$('pw-similar')}.checked`));
  t.check('fresh ones after a reload', (await t.ev(results)).every((p) => !last.includes(p)));
  t.check('nothing generated is stored', await t.ev(`!JSON.stringify(localStorage).includes(document.querySelector('#results code').textContent)`));

  // ── Shared pieces and narrow screens
  t.check('home link set from site.js', await t.ev(`document.querySelector('a[data-home]').getAttribute('href')`) !== '/');
  t.check('EFF credited', await t.ev(`document.querySelector('.credit').textContent.includes('CC BY 3.0')`));
  await t.ev('localStorage.clear()');
  for (const w of [320, 390]) {
    await t.viewport(w, 800, { mobile: true });
    await t.go(t.url());
    await t.ev(`(() => { const r = ${$('pw-length')}; r.value = 128; r.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    t.check(`fits ${w}px (128 characters)`, await fits(t, w));
    await t.ev(`${$('mode-passphrase')}.click(); (() => { const r = ${$('pp-words')}; r.value = 12; r.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    t.check(`fits ${w}px (12 words)`, await fits(t, w));
  }
}
