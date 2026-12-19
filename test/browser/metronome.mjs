// Click-through for metronome/. Run: node dev/browser-test.mjs metronome
const $ = (id) => `document.getElementById('${id}')`;
// Count the clicks handed to Web Audio, and whether the audio clock is in use.
const countClicks = `(() => { window.__osc = 0; const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function () { window.__osc++; return start.apply(this, arguments); }; })()`;
const lit = `[...document.querySelectorAll('#beats li')].findIndex((li) => li.classList.contains('is-on'))`;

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
  await t.ev(countClicks);

  t.check('defaults: 120 BPM, 4 beats, accent first', await t.ev(`${$('bpm')}.value + ${$('beats-per-bar')}.value + document.querySelectorAll('#beats li').length + document.querySelector('#beats li').className`) === '12044is-accent');
  t.check('tempo marking', await t.ev(`${$('marking')}.textContent`) === 'Allegro');

  // Start by key; sample the lights for two seconds.
  await t.ev('document.activeElement.blur()');
  await t.key(' ');
  t.check('Space starts', await t.ev(`${$('primary')}.textContent`) === 'Stop');
  const seen = [];
  for (let i = 0; i < 40; i++) { seen.push(await t.ev(lit)); await t.sleep(50); }
  const beats = new Set(seen.filter((b) => b >= 0));
  t.check('the lights walk through the bar', beats.size >= 3, seen.join(''));
  const clicks = await t.ev('window.__osc');
  t.check('clicks are scheduled on the audio clock (~4-6 in 2 s at 120)', clicks >= 4 && clicks <= 7, clicks);
  await t.key(' ');
  t.check('Space stops, lights off', await t.ev(`${$('primary')}.textContent === 'Start' && ${lit} === -1`));
  const after = await t.ev('window.__osc');
  await t.sleep(400);
  t.check('no clicks after stop', await t.ev('window.__osc') === after);

  // Tempo controls.
  await t.key('ArrowUp'); await t.key('ArrowRight');
  t.check('↑ +1, → +5', await t.ev(`${$('bpm')}.value`) === '126');
  await t.key('ArrowLeft'); await t.key('ArrowDown'); await t.key('ArrowDown');
  t.check('← −5, ↓ −1', await t.ev(`${$('bpm')}.value`) === '119');
  await t.ev(`document.querySelector('.step[data-step="5"]').click()`);
  t.check('+5 button, slider follows', await t.ev(`${$('bpm')}.value + '/' + ${$('slider')}.value`) === '124/124');
  await t.ev(`(() => { const s = ${$('slider')}; s.value = '300'; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await t.ev(`document.querySelector('.step[data-step="5"]').click()`);
  t.check('slider sets it; capped at 300', await t.ev(`${$('bpm')}.value`) === '300');
  await t.ev(`(() => { const i = ${$('bpm')}; i.focus(); i.value = '1'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  t.check('typing a partial number leaves it alone', await t.ev(`${$('bpm')}.value + '/' + ${$('slider')}.value`) === '1/300');
  await t.ev(`(() => { const i = ${$('bpm')}; i.value = '15'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  t.check('committing a too-low number clamps to 30', await t.ev(`${$('bpm')}.value`) === '30');
  await t.ev(`(() => { const i = ${$('bpm')}; i.value = '96'; i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); })()`);
  t.check('typing a valid number applies it', await t.ev(`${$('slider')}.value + ${$('marking')}.textContent`) === '96Andante');

  // Tap tempo: T key at ~100 BPM (600 ms apart), then the button.
  for (let i = 0; i < 4; i++) { await t.key('t'); if (i < 3) await t.sleep(600); }
  const tapped = Number(await t.ev(`${$('bpm')}.value`));
  t.check('T taps a tempo in', tapped >= 92 && tapped <= 101, tapped);
  t.check('tap status', (await t.ev(`${$('status')}.textContent`)).includes('4 taps'));
  await t.sleep(2100);
  await t.ev(`${$('tap')}.click()`);
  t.check('a 2 s pause starts over', (await t.ev(`${$('status')}.textContent`)).startsWith('Keep tapping'));
  await t.sleep(300);
  await t.click('#tap');
  t.check('a real pointer tap counts once', (await t.ev(`${$('status')}.textContent`)).includes('from 2 taps') && Math.abs(Number(await t.ev(`${$('bpm')}.value`)) - 195) <= 10, await t.ev(`${$('bpm')}.value`));

  // Bar and subdivision: 3/4 with triplets → 9 clicks per bar.
  await t.ev(`(() => { const s = ${$('beats-per-bar')}; s.value = '3'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await t.ev(`document.querySelector('[data-subdiv="triplets"]').click()`);
  await t.ev(`${$('bpm')}.value = '60'; ${$('bpm')}.dispatchEvent(new Event('change', { bubbles: true }))`);
  t.check('3 beat lights', await t.ev(`document.querySelectorAll('#beats li').length`) === 3);
  t.check('subdivision pressed', await t.ev(`document.querySelector('[aria-pressed="true"][data-subdiv]').dataset.subdiv`) === 'triplets');
  const before = await t.ev('window.__osc');
  await t.ev(`${$('primary')}.click()`);
  let sawSub = false;
  for (let i = 0; i < 40; i++) { if (await t.ev(`!!document.querySelector('#beats li.is-sub')`)) sawSub = true; await t.sleep(50); }
  await t.ev(`${$('primary')}.click()`);
  const n = (await t.ev('window.__osc')) - before;
  t.check('triplets at 60 BPM: ~3 clicks a second', n >= 6 && n <= 9, n);
  t.check('subdivision clicks show on the lights', sawSub);

  await t.go(t.url());
  t.check('settings persist across a reload', await t.ev(`${$('bpm')}.value + ${$('beats-per-bar')}.value + document.querySelector('[aria-pressed="true"][data-subdiv]').dataset.subdiv`) === '603triplets');

  // Safari / mobile: the AudioContext starts suspended and resumes a moment
  // after Start (review #4). The first downbeat must still sound.
  await t.ev(`localStorage.setItem('metronome:settings', JSON.stringify({ bpm: 30, beats: 4, subdiv: 'none' }))`);
  await t.go(t.url());
  await t.ev(countClicks);
  await t.ev(`(() => {
    const Real = window.AudioContext;
    window.AudioContext = class extends Real {
      constructor() {
        super();
        let state = 'suspended';
        Object.defineProperty(this, 'state', { get: () => state });
        this.resume = () => new Promise((resolve) => setTimeout(() => { state = 'running'; resolve(); }, 5));
      }
    };
  })()`);
  await t.click('#primary'); // a real click: the audio needs a user gesture
  await t.sleep(400);
  t.check('suspended-then-resumed audio: beat 1 sounds (30 BPM, within 0.4 s)', await t.ev('window.__osc') === 1 && await t.ev(lit) === 0, await t.ev('window.__osc') + ' lit ' + await t.ev(lit));
  await t.ev(`${$('primary')}.click()`);

  t.check('home link set from site.js', await t.ev(`document.querySelector('a[data-home]').getAttribute('href')`) !== '/');
  // Long content, then the real page width: under mobile emulation Chrome
  // widens innerWidth to fit overflow, so fitsWidth() alone can miss it.
  for (const w of [320, 390]) {
    await t.ev(`localStorage.setItem('metronome:settings', JSON.stringify({ bpm: 300, beats: 12, subdiv: 'sixteenths' }))`);
    await t.viewport(w, 800, { mobile: true });
    await t.go(t.url());
    t.check(`fits ${w}px`, await t.fitsWidth());
    t.check(`page is no wider than ${w}px`, await t.ev('document.documentElement.scrollWidth') <= w, await t.ev('document.documentElement.scrollWidth'));
    t.check(`nothing spills out of the panel at ${w}px`, await t.ev(insidePanel));
  }
}
