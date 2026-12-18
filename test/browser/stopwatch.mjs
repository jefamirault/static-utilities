// Click-through for stopwatch/. Run: node dev/browser-test.mjs stopwatch
const $ = (id) => `document.getElementById('${id}')`;

export default async function (t) {
  await t.go(t.url());
  await t.ev('localStorage.clear()');
  await t.go(t.url());

  // ── Stopwatch
  t.check('starts at zero', await t.ev(`${$('sw-readout')}.textContent`) === '00:00.00');
  await t.ev(`${$('sw-primary')}.click()`);
  await t.sleep(600);
  const running = await t.ev(`${$('sw-readout')}.textContent`);
  t.check('runs', running > '00:00.40' && running < '00:01.20', running);
  await t.ev('document.activeElement.blur()');
  await t.key('l'); await t.sleep(300); await t.key('l');
  t.check('L adds laps', await t.ev(`document.querySelectorAll('#sw-laps li').length`) === 2);
  t.check('fastest and slowest marked', await t.ev(`!!document.querySelector('#sw-laps .is-fastest') && !!document.querySelector('#sw-laps .is-slowest')`));
  t.check('newest lap on top', await t.ev(`document.querySelector('#sw-laps .lap-name').textContent`) === 'Lap 2');
  await t.key(' ');
  const stopped = await t.ev(`${$('sw-readout')}.textContent`);
  await t.sleep(300);
  t.check('Space stops', stopped === await t.ev(`${$('sw-readout')}.textContent`), stopped);
  t.check('Resume / Reset labels', await t.ev(`${$('sw-primary')}.textContent + '/' + ${$('sw-secondary')}.textContent`) === 'Resume/Reset');
  await t.key('r');
  t.check('R resets', await t.ev(`${$('sw-readout')}.textContent + document.querySelectorAll('#sw-laps li').length`) === '00:00.000');
  await t.ev(`${$('sw-primary')}.focus()`);
  await t.key(' '); await t.sleep(200);
  t.check('Space on the focused button toggles once', await t.ev(`${$('sw-primary')}.textContent`) === 'Stop');
  await t.key(' ');

  // ── Timer
  await t.ev('document.activeElement.blur()');
  await t.key('t');
  t.check('T opens the timer, #timer in the URL', await t.ev(`!${$('pane-timer')}.hidden && location.hash === '#timer'`));
  t.check('5:00 the first time', await t.ev(`[...document.querySelectorAll('.fields input')].map((i) => i.value).join(':')`) === '0:5:0');
  await t.ev(`${$('tm-m')}.value = '0'; ${$('tm-s')}.value = '2'; ${$('tm-s')}.focus()`);
  await t.key('Enter');
  await t.sleep(200);
  t.check('Enter in a field starts it', await t.ev(`${$('tm-setup')}.hidden && ${$('tm-primary')}.textContent === 'Pause'`));
  t.check('countdown in the title', (await t.ev('document.title')).startsWith('00:0'));
  await t.ev(`${$('tm-primary')}.click()`);
  const paused = await t.ev(`${$('tm-readout')}.textContent`);
  await t.sleep(1200);
  t.check('pause holds', await t.ev(`${$('tm-readout')}.textContent`) === paused);
  await t.ev(`${$('tm-primary')}.click(); ${$('tab-stopwatch')}.click(); document.activeElement.blur()`);
  await t.sleep(2600);
  t.check('the alarm brings the Timer tab forward', await t.ev(`!${$('pane-timer')}.hidden && !${$('tm-done')}.hidden && document.querySelector('.panel').classList.contains('is-ringing')`));
  await t.key(' ');
  t.check('Space silences it', await t.ev(`!document.querySelector('.panel').classList.contains('is-ringing') && ${$('tm-primary')}.textContent === 'Start'`));
  t.check('back to the setup with the last time', await t.ev(`[...document.querySelectorAll('.fields input')].map((i) => i.value).join(':')`) === '0:0:2');
  await t.ev(`document.querySelector('.chip[data-minutes="3"]').click(); ${$('tm-plus')}.click()`);
  await t.sleep(150);
  t.check('preset + 1 min', await t.ev(`${$('tm-readout')}.textContent`) === '04:00');
  await t.ev(`${$('tm-secondary')}.click()`);
  await t.go(t.url('#timer'));
  t.check('#timer deep link remembers the last time', await t.ev(`!${$('pane-timer')}.hidden && ${$('tm-m')}.value`) === '3');

  // ── Shared pieces and narrow screens
  t.check('home link set from site.js', await t.ev(`document.querySelector('a[data-home]').getAttribute('href')`) !== '/');
  for (const w of [320, 390]) {
    await t.viewport(w, 800, { mobile: true });
    await t.go(t.url('#timer'));
    t.check(`fits ${w}px (timer)`, await t.fitsWidth());
  }
}
