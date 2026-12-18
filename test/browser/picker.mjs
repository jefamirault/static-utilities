// Click-through for picker/. Run: node dev/browser-test.mjs picker
const $ = (id) => `document.getElementById('${id}')`;
const NAMES = ['Ann', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jo'];
const setList = (t, lines) => t.ev(`(() => { const l = ${$('list')}; l.value = ${JSON.stringify(lines.join('\n'))}; l.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const listItems = (sel) => `[...document.querySelectorAll('${sel}')].map((li) => li.textContent)`;

// dev/cdp.mjs's fitsWidth() compares with window.innerWidth, which mobile
// emulation widens to fit overflowing content; compare with the width asked
// for instead.
const fits = async (t, w) => (await t.ev('document.documentElement.scrollWidth')) <= w;

export default async function (t) {
  await t.go(t.url());
  await t.ev('localStorage.clear()');
  await t.go(t.url());

  // ── Empty list
  await t.click('#pick-one');
  t.check('empty list: asks for names', (await t.ev(`${$('out')}.textContent`)).includes('Add some names'));

  await setList(t, ['  Ann ', '', ...NAMES.slice(1)]);
  t.check('count ignores blanks', await t.ev(`${$('list-count')}.textContent`) === '10 items');

  // ── Pick one: spins, then lands on a name from the list
  await t.click('#pick-one');
  await t.sleep(150);
  t.check('spinning: not landed yet', await t.ev(`!document.querySelector('.winner').classList.contains('is-landed')`));
  await t.sleep(1700);
  const winner = await t.ev(`document.querySelector('.winner .reel').textContent`);
  t.check('lands on a name', NAMES.includes(winner) && await t.ev(`document.querySelector('.winner').classList.contains('is-landed')`), winner);
  t.check('screen readers get only the winner', await t.ev(`document.querySelector('.winner .visually-hidden').textContent`) === winner);
  t.check('list untouched without "remove"', await t.ev(`${$('list-count')}.textContent`) === '10 items');

  // ── Pick N
  await t.ev(`${$('n')}.value = '4'`);
  await t.click('#pick-n');
  const four = await t.ev(listItems('.picked li'));
  t.check('pick 4: four different names', four.length === 4 && new Set(four).size === 4 && four.every((n) => NAMES.includes(n)), four.join());
  await t.ev(`${$('n')}.value = '99'`);
  await t.click('#pick-n');
  t.check('pick more than there are: all, clamped', (await t.ev(listItems('.picked li'))).length === 10 && await t.ev(`${$('n')}.value`) === '10');

  // ── Shuffle (keyboard)
  await t.ev('document.activeElement.blur()');
  let orders = new Set();
  for (let i = 0; i < 5; i++) {
    await t.key('s');
    const order = await t.ev(listItems('.shuffled li'));
    t.check(`S shuffles: same names (${i + 1})`, order.slice().sort().join() === NAMES.slice().sort().join());
    orders.add(order.join());
  }
  t.check('shuffles differ', orders.size > 1);

  // ── Teams by count, then by size (keyboard T)
  await t.ev(`${$('k')}.value = '3'`);
  await t.click('#make-teams');
  let sizes = await t.ev(`[...document.querySelectorAll('.team')].map((s) => s.querySelectorAll('li').length)`);
  t.check('3 teams of 4, 3, 3', sizes.join() === '4,3,3', sizes.join());
  const everyone = await t.ev(listItems('.team li'));
  t.check('everyone on exactly one team', everyone.slice().sort().join() === NAMES.slice().sort().join());
  await t.click('#by-size');
  t.check('label follows the mode', await t.ev(`${$('k-label')}.textContent`) === 'People per team');
  await t.ev('document.activeElement.blur()');
  await t.key('t');
  sizes = await t.ev(`[...document.querySelectorAll('.team')].map((s) => s.querySelectorAll('li').length)`);
  t.check('teams of at most 3: 3, 3, 2, 2', sizes.join() === '3,3,2,2', sizes.join());

  // ── Remove picked, with duplicate lines
  await setList(t, ['Ann', 'Ann', 'Bo']);
  await t.click('#remove');
  await t.ev(`${$('n')}.value = '1'`);
  await t.ev(`(() => { const ki = ${$('n')}; ki.focus(); })()`);
  await t.key('Enter');
  const picked = await t.ev(listItems('.picked li'));
  const left = await t.ev(`${$('list')}.value.split('\\n')`);
  t.check('Enter in the box picks; remove takes one line', left.length === 2 && picked.length === 1 && [...left, picked[0]].sort().join() === 'Ann,Ann,Bo', `${picked} | ${left}`);
  await t.ev('document.activeElement.blur()');
  await t.key('p'); await t.key('p'); await t.sleep(50);
  // The spin is still going for the second pick: the removal is immediate.
  t.check('P picks; list empties', await t.ev(`${$('list')}.value`) === '' && await t.ev(`${$('list-count')}.textContent`) === '0 items');

  // ── Reduced motion: lands at once
  await t.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await setList(t, NAMES);
  await t.ev(`${$('remove')}.checked = false; ${$('remove')}.dispatchEvent(new Event('change'))`);
  await t.click('#pick-one');
  t.check('reduced motion: winner at once', await t.ev(`document.querySelector('.winner').classList.contains('is-landed')`));
  await t.send('Emulation.setEmulatedMedia', { features: [] });

  // ── Persistence
  await t.go(t.url());
  t.check('list remembered', await t.ev(`${$('list')}.value`) === NAMES.join('\n') && await t.ev(`${$('list-count')}.textContent`) === '10 items');
  t.check('options remembered', await t.ev(`${$('by-size')}.getAttribute('aria-pressed') === 'true' && ${$('k')}.value === '3' && !${$('remove')}.checked`));

  // ── Text is text
  await setList(t, ['<img src=x onerror="window.__x=1">', '<b>bold</b>']);
  await t.ev(`${$('n')}.value = '2'`);
  await t.click('#pick-n');
  t.check('markup shown as text', await t.ev(`!document.querySelector('#out img, #out b') && !window.__x`));

  // ── Shared pieces and narrow screens
  t.check('home link set from site.js', await t.ev(`document.querySelector('a[data-home]').getAttribute('href')`) !== '/');
  for (const w of [320, 390]) {
    await t.viewport(w, 800, { mobile: true });
    await t.go(t.url());
    await setList(t, [...NAMES, 'Maximiliana-Wolfeschlegelsteinhausen', 'x'.repeat(80)]);
    await t.click('#make-teams');
    t.check(`fits ${w}px (teams)`, await fits(t, w));
    await t.ev(`document.getElementById('n').value = '12'`);
    await t.click('#pick-n');
    t.check(`fits ${w}px (picks)`, await fits(t, w));
    const spill = await t.ev(`[...document.querySelectorAll('.actions button')].filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent)`);
    t.check(`no button label spills out at ${w}px`, spill.length === 0, spill.join(', '));
  }
}
