// Click-through for focus-timer/. Run: node dev/browser-test.mjs focus-timer
// Phases last minutes, so the test moves the page's clock instead of waiting:
// performance.now() gets a skew the test can add to.
const $ = (id) => `document.getElementById('${id}')`;
const skewClock = `(() => { const real = performance.now.bind(performance); window.__skew = 0; performance.now = () => real() + window.__skew; })()`;
const jump = (min) => `window.__skew += ${min} * 60000`;
const text = (id) => `${$(id)}.textContent`;
const phase = `${$('panel')}.dataset.phase`;
const filled = `document.querySelectorAll('#dots .is-done').length`;

// True when every element inside the panel stays within its edges (a
// clipped pill or a wide input doesn't always widen the page itself).
const insidePanel = `[...document.querySelectorAll('.panel *')].every((e) => {
  const p = e.closest('.panel').getBoundingClientRect();
  const r = e.getBoundingClientRect();
  return r.width === 0 || getComputedStyle(e).position === 'absolute' || (r.left >= p.left - 0.5 && r.right <= p.right + 0.5);
})`;

export default async function (t) {
  await t.go(t.url());
  await t.ev('localStorage.clear()');
  await t.go(t.url());
  await t.ev(skewClock);

  t.check('starts at 25:00, focus, 4 empty dots', await t.ev(`${text('readout')} + ${phase} + document.querySelectorAll('#dots li').length + ${filled}`) === '25:00work40');
  t.check('nothing to reset yet', await t.ev(`${$('reset')}.disabled`));
  await t.ev('document.activeElement.blur()');
  await t.key(' ');
  await t.sleep(1200);
  t.check('Space starts, counts down', await t.ev(text('readout')) === '24:59', await t.ev(text('readout')));
  t.check('time left in the title', (await t.ev('document.title')).startsWith('24:5') && (await t.ev('document.title')).includes('Focus'), await t.ev('document.title'));
  await t.key(' ');
  const held = await t.ev(text('readout'));
  await t.sleep(1100);
  t.check('Space pauses', held === await t.ev(text('readout')) && await t.ev(text('primary')) === 'Resume');
  await t.ev(`${$('primary')}.click()`);

  // The phase runs out: auto-advance (on by default) starts the short break.
  await t.ev(jump(25));
  await t.sleep(500);
  t.check('focus ends into a running short break', await t.ev(`${phase} + ${filled} + ${text('primary')}`) === 'short1Pause');
  t.check('short break is 5 minutes', ['05:00', '04:59'].includes(await t.ev(text('readout'))), await t.ev(text('readout')));
  t.check('status says so', (await t.ev(text('status'))).includes('short break'));
  t.check('title follows the phase', (await t.ev('document.title')).includes('Short break'));

  // Skip by key and by click, through to the long break.
  await t.key('s');
  t.check('skip while running announces itself (review #5)', await t.ev(text('status')) === 'Skipped to focus.', await t.ev(text('status')));
  t.check('S skips to focus, session 2', await t.ev(`${phase} + ' ' + ${text('cycle-text')}`) === 'work Session 2 of 4 · 1 done', await t.ev(text('cycle-text')));
  for (let i = 0; i < 4; i++) await t.ev(`${$('skip')}.click()`); // short, work, short, work
  await t.key('s');
  t.check('fourth focus earns the long break, all dots filled', await t.ev(`${phase} + ${filled}`) === 'long4');
  t.check('skip keeps running with auto-advance', await t.ev(text('primary')) === 'Pause');

  // A tab asleep through several phases wakes up in the right one, on time.
  await t.ev(jump(15 + 25 + 2));
  await t.sleep(500);
  t.check('catches up: long → focus → short, 3 min into it', await t.ev(`${phase} + ${filled}`) === 'short1' && ['03:00', '02:59'].includes(await t.ev(text('readout'))), await t.ev(text('readout')));

  await t.key('r');
  t.check('R puts the phase back to full time', await t.ev(`${phase} + ${text('readout')} + ${text('primary')} + ${text('reset')}`) === 'short05:00StartNew cycle');
  await t.key('r');
  t.check('R again starts a new cycle', await t.ev(`${phase} + ${filled} + ${text('readout')}`) === 'work025:00');

  // A break picked by hand before any focus session (review #7).
  await t.ev(`document.querySelector('.phases [data-phase="short"]').click()`);
  t.check('a break before session 1 says what comes next', await t.ev(text('cycle-text')) === 'Break · session 1 of 4 next', await t.ev(text('cycle-text')));
  await t.ev(`document.querySelector('.phases [data-phase="work"]').click()`);

  // Restore defaults on an untouched, shortened phase (review #1).
  await t.ev(`${$('settings')}.open = true`);
  await t.ev(`(() => { const f = ${$('settings-form')}; f.elements.work.value = '10'; f.elements.work.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  t.check('shortened untouched phase shows 10:00', await t.ev(text('readout')) === '10:00');
  await t.ev(`${$('defaults')}.click()`);
  t.check('Restore defaults puts the untouched phase back to 25:00', await t.ev(`${text('readout')} + ' ' + ${text('reset')} + ' ' + ${$('reset')}.disabled`) === '25:00 New cycle true', await t.ev(`${text('readout')} + ' ' + ${text('reset')}`));
  t.check('…with a full progress bar', await t.ev(`document.querySelector('#progress span').style.transform`) === 'scaleX(1)');

  // Settings: shorter focus, no auto-advance, kept across a reload.
  await t.ev(`${$('settings')}.open = true`);
  await t.ev(`(() => { const f = ${$('settings-form')}; f.elements.work.value = '1'; f.elements.work.dispatchEvent(new Event('input', { bubbles: true })); f.elements.auto.click(); })()`);
  t.check('new length applies to the untouched phase', await t.ev(text('readout')) === '01:00');
  await t.ev(`(() => { const f = ${$('settings-form')}; f.elements.short.value = '500'; f.elements.short.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  t.check('out-of-range values are clamped', await t.ev(`${$('settings-form')}.elements.short.value`) === '60');
  await t.go(t.url());
  await t.ev(skewClock);
  t.check('settings persist across a reload', await t.ev(`${text('readout')} + ${$('settings-form')}.elements.auto.checked + ${$('settings-form')}.elements.short.value`) === '01:00false60');

  await t.ev(`${$('primary')}.click()`);
  await t.ev(jump(1));
  await t.sleep(500);
  t.check('without auto-advance the break waits for Start', await t.ev(`${phase} + ${text('primary')} + ${text('readout')}`) === 'shortStart1:00:00');
  t.check('title back to normal when waiting', await t.ev('document.title') === 'Focus Timer');

  await t.ev(`document.querySelector('.phases [data-phase="long"]').click()`);
  t.check('phase buttons jump to a phase', await t.ev(`${phase} + ${text('readout')}`) === 'long15:00');

  await t.ev(`${$('defaults')}.click()`);
  t.check('restore defaults', await t.ev(`${$('settings-form')}.elements.work.value + ${$('settings-form')}.elements.auto.checked`) === '25true');

  t.check('home link set from site.js', await t.ev(`document.querySelector('a[data-home]').getAttribute('href')`) !== '/');
  // Long content, then the real page width: under mobile emulation Chrome
  // widens innerWidth to fit overflow, so fitsWidth() alone can miss it.
  for (const w of [320, 390]) {
    await t.ev(`localStorage.setItem('focus-timer:settings', JSON.stringify({ work: 180, short: 60, long: 120, every: 12, auto: true }))`);
    await t.viewport(w, 800, { mobile: true });
    await t.go(t.url());
    await t.ev(`${$('settings')}.open = true`);
    t.check(`fits ${w}px`, await t.fitsWidth());
    t.check(`page is no wider than ${w}px`, await t.ev('document.documentElement.scrollWidth') <= w, await t.ev('document.documentElement.scrollWidth'));
    t.check(`nothing spills out of the panel at ${w}px`, await t.ev(insidePanel));
  }
}
