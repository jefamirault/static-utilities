// Click-through for time-zones/. Run: node dev/browser-test.mjs time-zones
// The browser's zone is pinned to New York so the expected readings are fixed.
const $ = (id) => `document.getElementById('${id}')`;
const row = (tz) => `document.querySelector('.zone[data-tz="${tz}"]')`;
const timeIn = (tz) => `${row(tz)}.querySelector('.zone-time').value`;
const zoneList = `[...document.querySelectorAll('.zone')].map((li) => li.dataset.tz).join(',')`;
const setAndChange = (sel, value) => `(() => { const i = ${sel}; i.value = ${JSON.stringify(value)}; i.dispatchEvent(new Event('change', { bubbles: true })); })()`;
const type = (sel, value) => `(() => { const i = ${sel}; i.focus(); i.value = ${JSON.stringify(value)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`;

// True when every element inside the panel stays within its edges (a
// clipped pill or a wide input doesn't always widen the page itself).
const insidePanel = `[...document.querySelectorAll('.panel *')].every((e) => {
  const p = e.closest('.panel').getBoundingClientRect();
  const r = e.getBoundingClientRect();
  return r.width === 0 || getComputedStyle(e).position === 'absolute' || (r.left >= p.left - 0.5 && r.right <= p.right + 0.5);
})`;

// The UTC clock reading is the current minute, read just before or just after
// (a minute can tick over between the two evaluations).
async function showsNow(t, expr) {
  const minute = `new Date().toISOString().slice(11, 16)`;
  const before = await t.ev(minute);
  const shown = await t.ev(expr);
  const after = await t.ev(minute);
  return shown === before || shown === after;
}

export default async function (t) {
  await t.send('Emulation.setTimezoneOverride', { timezoneId: 'America/New_York' });
  try {
    await run(t);
  } finally {
    await t.send('Emulation.setTimezoneOverride', { timezoneId: '' });
  }
}

async function run(t) {
  await t.go(t.url());
  await t.ev('localStorage.clear()');
  await t.go(t.url());

  t.check('defaults: your zone, UTC and two more', await t.ev(zoneList) === 'America/New_York,UTC,Europe/London,Asia/Tokyo', await t.ev(zoneList));
  t.check('row time fields use their own size', await t.ev(`getComputedStyle(${row('UTC')}.querySelector('.zone-time')).fontSize`) === '18.4px');
  t.check('your zone marked', await t.ev(`${row('America/New_York')}.classList.contains('is-local')`));
  t.check('live at first', await t.ev(`${$('now')}.getAttribute('aria-pressed')`) === 'true');
  t.check('live shows the current time', await showsNow(t, timeIn('UTC')), await t.ev(timeIn('UTC')));

  // The datetime input sets the instant for every row.
  await t.ev(setAndChange($('when'), '2026-07-04T09:00'));
  t.check('datetime input → every zone', await t.ev(`[${timeIn('UTC')}, ${timeIn('Europe/London')}, ${timeIn('Asia/Tokyo')}].join()`) === '13:00,14:00,22:00');
  t.check('editing stops live', await t.ev(`${$('now')}.getAttribute('aria-pressed')`) === 'false');
  t.check('summer offsets and abbreviation', (await t.ev(`${row('America/New_York')}.querySelector('.zone-meta').textContent`)).includes('UTC\u22124 · EDT'));
  t.check('Tokyo a day ahead? no: same date at 22:00', await t.ev(`${row('Asia/Tokyo')}.querySelector('.zone-shift').textContent`) === '');
  await t.ev(setAndChange($('when'), '2026-07-04T19:00'));
  t.check('Tokyo marked +1d past midnight', await t.ev(`${row('Asia/Tokyo')}.querySelector('.zone-shift').textContent`) === '+1d');

  // Any row edits the instant.
  await t.ev(setAndChange(`${row('UTC')}.querySelector('.zone-time')`, '06:30'));
  t.check('editing a row (keeping its date) moves the others', await t.ev(`${timeIn('America/New_York')} + ' ' + ${$('when')}.value`) === '02:30 2026-07-04T02:30', await t.ev(`${$('when')}.value`));

  // Across the spring-forward gap with the ] key.
  await t.ev(setAndChange($('when'), '2026-03-08T01:30'));
  await t.ev('document.activeElement.blur()');
  for (let i = 0; i < 4; i++) await t.key(']');
  t.check('] ×4 across the DST gap: 01:30 EST + 1 h = 03:30 EDT', await t.ev(`${timeIn('America/New_York')} + ' ' + ${timeIn('UTC')}`) === '03:30 07:30');
  await t.key('[');
  t.check('[ goes back 15 minutes', await t.ev(timeIn('UTC')) === '07:15');
  await t.ev(setAndChange($('when'), '2026-03-08T02:30'));
  t.check('a time that doesn’t exist reads as after the jump', await t.ev(`${timeIn('UTC')} + ' ' + ${$('when')}.value`) === '07:30 2026-03-08T03:30');

  // The same, typed into a focused field and committed (review #3): the field
  // itself must show the time it was understood as, during and after focus.
  const focusedEdit = (sel, value) => `(() => { const i = ${sel}; i.focus(); i.value = ${JSON.stringify(value)}; i.dispatchEvent(new Event('change', { bubbles: true })); })()`;
  await t.ev(setAndChange($('when'), '2026-03-08T01:00'));
  await t.ev(focusedEdit(`${row('America/New_York')}.querySelector('.zone-time')`, '02:30'));
  t.check('a focused row edited into the DST gap shows 03:30 at once', await t.ev(timeIn('America/New_York')) === '03:30', await t.ev(timeIn('America/New_York')));
  await t.ev('document.activeElement.blur()');
  t.check('…and after blur, matching the other rows', await t.ev(`${timeIn('America/New_York')} + ' ' + ${timeIn('UTC')} + ' ' + ${$('when')}.value`) === '03:30 07:30 2026-03-08T03:30');
  await t.ev(focusedEdit($('when'), '2026-03-08T02:30'));
  t.check('the focused datetime input shows the resolved time', await t.ev(`${$('when')}.value`) === '2026-03-08T03:30', await t.ev(`${$('when')}.value`));
  await t.ev('document.activeElement.blur()');
  t.check('…and keeps it after blur', await t.ev(`${$('when')}.value + ' ' + ${timeIn('America/New_York')}`) === '2026-03-08T03:30 03:30');
  await t.ev(`(() => { const i = ${$('when')}; i.focus(); i.value = ''; i.blur(); })()`);
  t.check('a field cleared and left shows the instant again', await t.ev(`${$('when')}.value`) === '2026-03-08T03:30');

  // The slider scrubs ±12 h from the last set instant.
  await t.ev(setAndChange($('when'), '2026-12-18T12:00'));
  await t.ev(`(() => { const s = ${$('scrub')}; s.value = '135'; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  t.check('slider +2 h 15 min', await t.ev(timeIn('America/New_York')) === '14:15');
  await t.ev(`(() => { const s = ${$('scrub')}; s.value = '-720'; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  t.check('slider −12 h from the same base', await t.ev(`${timeIn('America/New_York')} + ' ' + ${$('when')}.value`) === '00:00 2026-12-18T00:00');
  t.check('slider label says when', (await t.ev(`${$('scrub-label')}.textContent`)).startsWith('Showing'));

  await t.key('n');
  t.check('N goes live again, slider back to 0', await t.ev(`${$('now')}.getAttribute('aria-pressed') + ${$('scrub')}.value`) === 'true0' && await showsNow(t, timeIn('UTC')));

  // Add zones: search, arrow keys, Enter.
  await t.key('/');
  t.check('/ focuses the add box', await t.ev(`document.activeElement === ${$('add')}`));
  await t.ev(type($('add'), 'kolk'));
  t.check('search finds Kolkata', await t.ev(`${$('add-results')}.hidden === false && document.querySelector('#add-results .result strong').textContent`) === 'Kolkata');
  await t.key('Enter');
  t.check('Enter adds it', (await t.ev(zoneList)).endsWith(',Asia/Kolkata') && await t.ev(`${$('add')}.value`) === '');
  await t.ev(type($('add'), 'america new'));
  t.check('zones already listed are left out', await t.ev(`[...document.querySelectorAll('#add-results strong')].map((s) => s.textContent).includes('New York')`) === false);
  await t.ev(type($('add'), 'sao'));
  await t.key('ArrowDown'); await t.key('ArrowUp'); await t.key('ArrowUp');
  const picked = await t.ev(`document.getElementById(${$('add')}.getAttribute('aria-activedescendant')).querySelector('strong').textContent`);
  await t.key('Enter');
  t.check('arrow keys pick a result', (await t.ev(zoneList)).split(',').length === 6 && (await t.ev(`[...document.querySelectorAll('.zone strong')].pop().textContent`)) === picked, picked);
  await t.ev(type($('add'), 'zzzz'));
  t.check('no match says so', await t.ev(`${$('status')}.textContent`) === 'No matching zone.');
  await t.key('Escape');

  // Remove with the × button; the list survives a reload.
  await t.ev(`${row('Europe/London')}.querySelector('.zone-remove').click()`);
  t.check('× removes a zone', !(await t.ev(zoneList)).includes('London') && (await t.ev(`${$('status')}.textContent`)) === 'Removed London.');
  const kept = await t.ev(zoneList);
  await t.go(t.url());
  t.check('zone list persists across a reload', await t.ev(zoneList) === kept, kept);

  // Epoch converter.
  await t.ev(type($('epoch'), '1766066400'));
  t.check('seconds detected', (await t.ev(`${$('epoch-kind')}.textContent`)).includes('seconds') && await t.ev(`${$('out-iso')}.textContent`) === '2025-12-18T14:00:00.000Z');
  t.check('both units shown', await t.ev(`${$('out-ms')}.textContent + ' ' + ${$('out-s')}.textContent`) === '1766066400000 1766066400');
  t.check('local reading in New York', (await t.ev(`${$('out-local')}.textContent`)).includes('9:00:00'), await t.ev(`${$('out-local')}.textContent`));
  await t.ev(type($('epoch'), '1766066400123'));
  t.check('milliseconds detected', (await t.ev(`${$('epoch-kind')}.textContent`)).includes('milliseconds') && await t.ev(`${$('out-s')}.textContent`) === '1766066400.123');
  await t.ev(type($('epoch'), '2026-12-18T14:00:00+01:00'));
  t.check('ISO with offset → Unix', await t.ev(`${$('out-s')}.textContent`) === String(Date.parse('2026-12-18T13:00:00Z') / 1000));
  await t.ev(type($('epoch'), 'next tuesday'));
  t.check('nonsense is refused', (await t.ev(`${$('epoch-kind')}.textContent`)).startsWith('Not a') && await t.ev(`${$('epoch-use')}.disabled`));
  await t.ev(type($('epoch'), '0'));
  await t.ev(`${$('epoch-use')}.click()`);
  t.check('“Show in the zones” sets the instant', await t.ev(`${timeIn('UTC')} + ' ' + ${$('when')}.value`) === '00:00 1969-12-31T19:00');
  await t.ev(type($('epoch'), ''));
  t.check('empty box shows the shared instant', await t.ev(`${$('out-s')}.textContent`) === '0' && (await t.ev(`${$('epoch-kind')}.textContent`)).startsWith('Showing'));
  // The edge of the Date range (review #6): no RangeError, the instant is clamped.
  await t.ev(type($('epoch'), '8640000000000000'));
  await t.ev(`${$('epoch-use')}.click()`);
  await t.ev('document.activeElement.blur()');
  await t.key(']'); await t.key(']');
  t.check('8640000000000000 then ] stays usable', /^\d{2}:\d{2}$/.test(await t.ev(timeIn('UTC'))) && (await t.ev(`${$('when')}.value`)).startsWith('275760-09-'), await t.ev(`${$('when')}.value`));
  await t.ev(type($('epoch'), '-8640000000000000'));
  await t.ev(`${$('epoch-use')}.click()`);
  await t.ev('document.activeElement.blur()');
  await t.key('[');
  t.check('…and the negative edge with [', /^\d{2}:\d{2}$/.test(await t.ev(timeIn('UTC'))), await t.ev(timeIn('UTC')));
  t.check('ms threshold copy says 12 digits', await t.ev(`(() => { const i = ${$('epoch')}; i.value = '100000000000'; i.dispatchEvent(new Event('input', { bubbles: true })); return ${$('epoch-kind')}.textContent; })()`) === 'Read as Unix milliseconds (12 digits or more).');

  t.check('home link set from site.js', await t.ev(`document.querySelector('a[data-home]').getAttribute('href')`) !== '/');
  // Long content, then the real page width: under mobile emulation Chrome
  // widens innerWidth to fit overflow, so fitsWidth() alone can miss it.
  for (const w of [320, 390]) {
    await t.ev(`localStorage.setItem('time-zones:zones', JSON.stringify(['America/North_Dakota/New_Salem', 'America/Argentina/Buenos_Aires', 'Antarctica/DumontDUrville', 'UTC']))`);
    await t.viewport(w, 800, { mobile: true });
    await t.go(t.url());
    await t.ev(type($('epoch'), '-8640000000000000'));
    await t.ev(type($('add'), 'a'));
    t.check(`fits ${w}px`, await t.fitsWidth());
    t.check(`page is no wider than ${w}px`, await t.ev('document.documentElement.scrollWidth') <= w, await t.ev('document.documentElement.scrollWidth'));
    t.check(`nothing spills out of the panel at ${w}px`, await t.ev(insidePanel));
  }
}
