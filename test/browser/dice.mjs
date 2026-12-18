// Click-through for dice/. Run: node dev/browser-test.mjs dice
const $ = (id) => `document.getElementById('${id}')`;
const val = (id) => `${$(id)}.value`;
const text = (id) => `${$(id)}.textContent`;

// dev/cdp.mjs's fitsWidth() compares with window.innerWidth, which mobile
// emulation widens to fit overflowing content; compare with the width asked
// for instead.
const fits = async (t, w) => (await t.ev('document.documentElement.scrollWidth')) <= w;

export default async function (t) {
  await t.go(t.url());
  await t.ev('localStorage.clear()');
  await t.go(t.url());

  t.check('1d20 ready the first time', await t.ev(val('notation')) === '1d20');

  // ── Die buttons build the notation, Roll rolls it
  await t.click('#clear');
  for (const s of [6, 6, 6, 20]) await t.click(`.die-btn[data-sides="${s}"]`);
  t.check('taps build 3d6+1d20', await t.ev(val('notation')) === '3d6+1d20', await t.ev(val('notation')));
  await t.click('#roll');
  const faces = await t.ev(`[...document.querySelectorAll('#breakdown .face')].map((f) => Number(f.textContent))`);
  const total = Number(await t.ev(text('total')));
  t.check('four dice shown', faces.length === 4, faces.join());
  t.check('faces in range', faces.slice(0, 3).every((v) => v >= 1 && v <= 6) && faces[3] >= 1 && faces[3] <= 20);
  t.check('total adds up', total === faces.reduce((a, b) => a + b, 0), `${total} vs ${faces}`);
  t.check('range shown', (await t.ev(text('range'))).includes('4 to 38'));
  t.check('in the history', await t.ev(`document.querySelector('#history .h-label').textContent`) === '3d6+1d20');

  // ── Typed notation with keep and a modifier; Enter rolls
  await t.ev(`${$('notation')}.value = ''; ${$('notation')}.focus()`);
  await t.ev(`${$('notation')}.value = '2d20kh1 + 5'`);
  await t.key('Enter');
  const kept = await t.ev(`[...document.querySelectorAll('#breakdown .face')].map((f) => [Number(f.textContent), !f.classList.contains('is-dropped')])`);
  t.check('Enter rolls, notation tidied', await t.ev(val('notation')) === '2d20kh1+5');
  t.check('one die dropped, the higher kept', kept.length === 2 && kept.filter((k) => k[1]).length === 1 && kept.find((k) => k[1])[0] === Math.max(kept[0][0], kept[1][0]), JSON.stringify(kept));
  t.check('dice groups are labelled groups', await t.ev(`[...document.querySelectorAll('#breakdown .group')].every((g) => g.getAttribute('role') === 'group' && g.getAttribute('aria-label').includes('(dropped)'))`));
  t.check('total is kept + 5', Number(await t.ev(text('total'))) === Math.max(kept[0][0], kept[1][0]) + 5);

  // ── Junk is refused with a message, nothing rolled
  const before = await t.ev(text('total'));
  await t.ev(`${$('notation')}.value = '3d6 2'`);
  await t.key('Enter');
  t.check('junk refused with a message', (await t.ev(text('error'))).length > 0 && await t.ev(`${$('notation')}.getAttribute('aria-invalid')`) === 'true');
  t.check('nothing rolled', await t.ev(text('total')) === before);
  await t.ev(`${$('notation')}.value = '500d6'`);
  await t.key('Enter');
  t.check('500 dice refused', (await t.ev(text('error'))).includes('100'));
  await t.click('#clear');
  t.check('Clear drops the invalid mark', await t.ev(`${$('notation')}.hasAttribute('aria-invalid')`) === false && await t.ev(text('error')) === '');
  await t.ev(`${$('notation')}.value = 'abc'`);
  await t.key('Enter');
  await t.click('.die-btn[data-sides="8"]');
  t.check('a die tap replaces junk', await t.ev(val('notation')) === '1d8' && await t.ev(text('error')) === '');

  // ── Keyboard: R rerolls, F flips
  await t.ev('document.activeElement.blur()');
  const count = await t.ev(`document.querySelectorAll('#history li').length`);
  await t.key('r');
  t.check('R rolls what is in the box', await t.ev(`document.querySelector('#history .h-label').textContent`) === '1d8' && await t.ev(`document.querySelectorAll('#history li').length`) === count + 1);
  await t.key('f');
  const coin = await t.ev(text('coin-result'));
  t.check('F flips a coin', coin === 'Heads' || coin === 'Tails', coin);
  await t.sleep(700);
  t.check('coin face matches', await t.ev(`document.getElementById('coin').textContent`) === coin[0]);
  t.check('coin in the history', await t.ev(`document.querySelector('#history .h-value').textContent`) === coin);
  let heads = 0;
  for (let i = 0; i < 40; i++) {
    await t.click('#flip');
    if (await t.ev(text('coin-result')) === 'Heads') heads++;
  }
  t.check('both sides come up', heads > 0 && heads < 40, heads);
  t.check('history capped at 12', await t.ev(`document.querySelectorAll('#history li').length`) === 12);
  await t.key('r', { repeat: true });
  t.check('held key does not repeat', await t.ev(`document.querySelector('#history .h-label').textContent`) === 'Coin');
  await t.ev(`${$('notation')}.focus()`);
  await t.key('r');
  t.check('typing r in the box does not roll', await t.ev(`document.querySelector('#history .h-label').textContent`) === 'Coin');

  // ── Reduced motion: the coin lands at once
  await t.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await t.go(t.url());
  await t.click('#flip');
  t.check('reduced motion: face set at once, no spin', await t.ev(`document.getElementById('coin').textContent === document.getElementById('coin-result').textContent[0] && !document.getElementById('coin').classList.contains('is-flipping')`));
  await t.send('Emulation.setEmulatedMedia', { features: [] });

  // ── Persistence
  await t.ev(`${$('notation')}.value = '4d6dl1'; ${$('notation')}.dispatchEvent(new Event('input'))`);
  await t.go(t.url());
  t.check('notation remembered', await t.ev(val('notation')) === '4d6dl1');
  t.check('history remembered', await t.ev(`document.querySelectorAll('#history li').length`) === 12);
  await t.click('#clear-history');
  await t.go(t.url());
  t.check('history clears', await t.ev(`document.querySelectorAll('#history li').length`) === 0);

  // ── Shared pieces and narrow screens
  t.check('home link set from site.js', await t.ev(`document.querySelector('a[data-home]').getAttribute('href')`) !== '/');
  for (const w of [320, 390]) {
    await t.viewport(w, 800, { mobile: true });
    await t.go(t.url());
    await t.ev(`${$('notation')}.value = '40d100+20d6kh3-100'`);
    await t.click('#roll');
    await t.click('#flip');
    t.check(`fits ${w}px (60 dice)`, await fits(t, w));
    await t.click('#clear');
    for (const s of [4, 6, 8, 10, 12, 20, 100]) await t.click(`.die-btn[data-sides="${s}"]`);
    await t.click('#roll');
    await t.ev(`${$('notation')}.value = '1d4+1d6+1d8+1d10+1d12+1d20+1d100+4d6dl1+2d20kh1+5'`);
    await t.click('#roll');
    t.check(`fits ${w}px (every die, long notation in the history)`, await fits(t, w), await t.ev('document.documentElement.scrollWidth'));
  }
}
