// Click-through for tally/. Run: node dev/browser-test.mjs tally
const $ = (id) => `document.getElementById('${id}')`;
const vals = `[...document.querySelectorAll('.counter')].map((li) => li.querySelector('.counter-value').textContent).join(',')`;
const names = `[...document.querySelectorAll('.counter')].map((li) => li.querySelector('.counter-name').value).join(',')`;
const shown = (id) => `getComputedStyle(document.getElementById('${id}')).display !== 'none'`;
const card = (n) => `document.querySelectorAll('.counter')[${n}]`;

// True when every element inside the panel stays within its edges.
const insidePanel = `[...document.querySelectorAll('.panel *')].every((e) => {
  const p = e.closest('.panel').getBoundingClientRect();
  const r = e.getBoundingClientRect();
  return r.width === 0 || getComputedStyle(e).position === 'absolute' || (r.left >= p.left - 0.5 && r.right <= p.right + 0.5);
})`;

// Shift+digit as a real keyboard sends key "!" (US layout) with code Digit1.
async function shiftDigit(t, d) {
  const key = ')!@#$%^&*('[d];
  for (const type of ['keyDown', 'keyUp']) {
    await t.send('Input.dispatchKeyEvent', { type, key, code: 'Digit' + d, windowsVirtualKeyCode: 48 + d, modifiers: 8, text: type === 'keyDown' ? key : undefined });
  }
}

export default async function (t) {
  await t.go(t.url());
  await t.ev('localStorage.clear()');
  await t.go(t.url());

  t.check('two counters at zero', await t.ev(vals) === '0,0' && await t.ev(names) === 'Counter 1,Counter 2');
  t.check('keys shown on cards', await t.ev(`${card(1)}.querySelector('.counter-key').textContent`) === '2');
  t.check('nothing to reset yet, no undo bar', await t.ev(`${$('reset')}.disabled`) && !(await t.ev(shown('undo-bar'))));
  t.check('names read as titles, not boxes', await t.ev(`getComputedStyle(${card(0)}.querySelector('.counter-name')).backgroundColor`) === 'rgba(0, 0, 0, 0)');

  // Click and keyboard.
  await t.click('.counter:nth-child(1) .counter-plus');
  await t.click('.counter:nth-child(1) .counter-plus');
  await t.ev(`${card(1)}.querySelector('.counter-minus').click()`);
  t.check('+ and − buttons', await t.ev(vals) === '2,-1');
  await t.ev('document.activeElement.blur()');
  await t.key('2'); await t.key('2'); await t.key('2');
  t.check('2 adds to counter 2', await t.ev(vals) === '2,2');
  await shiftDigit(t, 1);
  t.check('Shift+1 takes from counter 1', await t.ev(vals) === '1,2');
  await t.key('9');
  t.check('a key with no counter does nothing', await t.ev(vals) === '1,2');
  t.check('announced for screen readers', await t.ev(`${$('status')}.textContent`) === 'Counter 1: 1');
  await t.ev(`${card(0)}.querySelector('.counter-plus').focus()`);
  await t.key(' ');
  t.check('Space on a focused + presses it once', await t.ev(vals) === '2,2');

  // Custom step.
  await t.ev(`(() => { const s = ${$('step')}; s.value = '5'; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  t.check('step relabels the buttons', await t.ev(`${card(0)}.querySelector('.counter-plus').textContent + ${card(0)}.querySelector('.counter-minus').textContent`) === '+5\u22125');
  await t.ev('document.activeElement.blur()');
  await t.key('1');
  t.check('keys use the step too', await t.ev(vals) === '7,2');
  await t.ev(`(() => { const s = ${$('step')}; s.value = '0'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  t.check('a bad step falls back to 1', await t.ev(`${$('step')}.value`) === '1');

  // Add, rename inline.
  await t.ev('document.activeElement.blur()');
  await t.key('a');
  t.check('A adds a counter and focuses its name', await t.ev(`document.querySelectorAll('.counter').length === 3 && document.activeElement === ${card(2)}.querySelector('.counter-name')`));
  await t.ev(`(() => { const n = document.activeElement; n.value = 'Carol'; n.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await t.key('Enter');
  t.check('rename inline', (await t.ev(names)).endsWith(',Carol') && await t.ev(`document.activeElement.tagName`) !== 'INPUT');
  await t.ev(`(() => { const n = ${card(0)}.querySelector('.counter-name'); n.focus(); n.value = '   '; n.dispatchEvent(new Event('input', { bubbles: true })); n.dispatchEvent(new Event('change', { bubbles: true })); n.blur(); })()`);
  t.check('a blank name gets its default back', (await t.ev(names)).startsWith('Counter 1,'));
  await t.ev(`(() => { const n = ${card(0)}.querySelector('.counter-name'); n.focus(); })()`);
  await t.key('3');
  t.check('a digit typed in a name goes into the name, not the count', await t.ev(vals) === '7,2,0' && (await t.ev(names)).startsWith('Counter 13,'));
  await t.ev('document.activeElement.blur()');
  await t.key('3'); await t.key('3'); await t.key('3'); await t.key('3'); await t.key('3'); await t.key('3'); await t.key('3'); await t.key('3');
  t.check('3 counts Carol', await t.ev(vals) === '7,2,8');

  // Scoreboard: sorted, leader highlighted, keys still follow the added order.
  await t.ev(`${$('scoreboard')}.click()`);
  t.check('scoreboard sorts by score', await t.ev(names) === 'Carol,Counter 13,Counter 2', await t.ev(names));
  t.check('leader highlighted', await t.ev(`[...document.querySelectorAll('.counter.is-leader')].map((li) => li.querySelector('.counter-name').value).join()`) === 'Carol');
  t.check('card numbers stay with their counter', await t.ev(`${card(0)}.querySelector('.counter-key').textContent`) === '3');
  await t.ev(`document.querySelector('.counter[data-id="1"] .counter-plus').focus()`);
  await t.key(' ');
  t.check('a tie: both lead, order kept stable', await t.ev(`[...document.querySelectorAll('.counter.is-leader')].length`) === 2);
  await t.key(' ');
  t.check('overtaking reorders, focus stays on the button', await t.ev(names) === 'Counter 13,Carol,Counter 2' && await t.ev(`document.activeElement.closest('.counter').dataset.id`) === '1', await t.ev(names));

  // Remove with undo; reset all with undo.
  await t.ev(`document.querySelector('.counter[data-id="2"] .counter-remove').click()`);
  t.check('× removes, Undo offered', await t.ev(`document.querySelectorAll('.counter').length`) === 2 && await t.ev(shown('undo-bar')) && (await t.ev(`${$('undo-text')}.textContent`)) === 'Removed Counter 2.');
  await t.ev('document.activeElement.blur()');
  await t.key('u');
  t.check('U undoes the removal (value and place)', await t.ev(`document.querySelectorAll('.counter').length`) === 3 && await t.ev(`document.querySelector('.counter[data-id="2"] .counter-value').textContent`) === '2' && !(await t.ev(shown('undo-bar'))));
  await t.ev(`${$('reset')}.click()`);
  t.check('reset all', await t.ev(vals) === '0,0,0');
  await t.ev(`${$('undo')}.click()`);
  t.check('Undo brings the scores back', await t.ev(vals) === '9,8,2');
  await t.ev(`${$('reset')}.click()`);
  await t.ev('document.activeElement.blur()');
  await t.key('1');
  t.check('any other change closes the undo offer', !(await t.ev(shown('undo-bar'))));
  await t.key('u');
  t.check('…so U does nothing then', await t.ev(vals) === '1,0,0');

  // Any edit closes the Undo offer, so Undo can't revert it (review #2).
  const edits = [
    ['a rename', `(() => { const n = ${card(0)}.querySelector('.counter-name'); n.focus(); n.value = 'Renamed'; n.dispatchEvent(new Event('input', { bubbles: true })); n.blur(); })()`],
    ['a step change', `(() => { const s = ${$('step')}; s.value = '3'; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); })()`],
    ['the scoreboard toggle', `${$('scoreboard')}.click()`]
  ];
  for (const [what, edit] of edits) {
    await t.ev(`${$('reset')}.disabled ? ${card(0)}.querySelector('.counter-plus').click() : null`);
    await t.ev(`${$('reset')}.click()`);
    const afterReset = await t.ev(`${names} + '|' + ${$('step')}.value + '|' + ${$('scoreboard')}.getAttribute('aria-pressed')`);
    await t.ev(edit);
    const afterEdit = await t.ev(`${names} + '|' + ${$('step')}.value + '|' + ${$('scoreboard')}.getAttribute('aria-pressed')`);
    await t.ev('document.activeElement.blur()');
    await t.key('u');
    t.check(`${what} closes the Undo offer and survives U`, afterEdit !== afterReset && !(await t.ev(shown('undo-bar'))) && await t.ev(`${names} + '|' + ${$('step')}.value + '|' + ${$('scoreboard')}.getAttribute('aria-pressed')`) === afterEdit, afterEdit);
  }

  // Removing the top card of a sorted scoreboard keeps focus at the top
  // (review #9). The last-added counter is pushed to the top, so its place
  // on screen (first) and in the list (last) differ.
  await t.ev(`${$('scoreboard')}.getAttribute('aria-pressed') === 'true' || ${$('scoreboard')}.click()`);
  const lastId = await t.ev(`String(Math.max(...[...document.querySelectorAll('.counter')].map((li) => Number(li.dataset.id))))`);
  await t.ev(`(() => { const s = ${$('step')}; s.value = '500'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await t.ev(`document.querySelector('.counter[data-id="${lastId}"] .counter-plus').click()`);
  t.check('the last-added counter sorts to the top', await t.ev(`${card(0)}.dataset.id`) === lastId);
  await t.ev(`${card(0)}.querySelector('.counter-remove').click()`);
  t.check('focus moves to the new top card, not the bottom one', await t.ev(`document.activeElement === ${card(0)}.querySelector('.counter-remove')`), await t.ev(`document.activeElement.closest('.counter') && document.activeElement.closest('.counter').dataset.id`));
  await t.ev(`${$('undo')}.click()`);
  await t.ev(`${$('scoreboard')}.click()`);
  await t.ev(`(() => { const s = ${$('step')}; s.value = '1'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);

  // Persistence.
  const before = await t.ev(`${names} + '|' + ${vals} + '|' + ${$('step')}.value + '|' + ${$('scoreboard')}.getAttribute('aria-pressed')`);
  await t.go(t.url());
  t.check('everything persists across a reload', await t.ev(`${names} + '|' + ${vals} + '|' + ${$('step')}.value + '|' + ${$('scoreboard')}.getAttribute('aria-pressed')`) === before, before);

  // Remove all: an empty list, kept empty after a reload.
  for (let i = 0; i < 3; i++) await t.ev(`document.querySelector('.counter-remove').click()`);
  t.check('removing every counter shows the empty note', await t.ev(`!${$('empty')}.hidden && document.querySelectorAll('.counter').length === 0`));
  await t.go(t.url());
  t.check('…and stays empty after a reload', await t.ev(`document.querySelectorAll('.counter').length`) === 0);
  await t.ev(`${$('add')}.click()`);
  t.check('Add works from empty', await t.ev(names) === 'Counter 1');

  t.check('home link set from site.js', await t.ev(`document.querySelector('a[data-home]').getAttribute('href')`) !== '/');
  await t.ev(`localStorage.setItem('tally:state', JSON.stringify({ counters: [{ id: 1, name: 'A rather long team name here', value: -123456789 }, { id: 2, name: 'B', value: 5 }], scoreboard: true }))`);
  // Long content, then the real page width: under mobile emulation Chrome
  // widens innerWidth to fit overflow, so fitsWidth() alone can miss it.
  for (const w of [320, 390]) {
    await t.viewport(w, 800, { mobile: true });
    await t.go(t.url());
    t.check(`fits ${w}px`, await t.fitsWidth());
    t.check(`page is no wider than ${w}px`, await t.ev('document.documentElement.scrollWidth') <= w, await t.ev('document.documentElement.scrollWidth'));
    t.check(`nothing spills out of the panel at ${w}px`, await t.ev(insidePanel));
  }
}
