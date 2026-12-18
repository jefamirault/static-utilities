// Stopwatch & Timer. Both keep running while the other tab is showing.
// Time is measured from performance.now() timestamps, never by counting
// ticks, so a throttled background tab can't make either one drift: the
// ticks only redraw.
(function () {
  const fmt = window.TimeFormat;
  const $ = function (id) { return document.getElementById(id); };
  const now = function () { return performance.now(); };
  const baseTitle = document.title;

  // ── Tabs ────────────────────────────────────────────────────────────────
  const tabs = [$('tab-stopwatch'), $('tab-timer')];
  let mode = 'stopwatch';

  function showTab(name, focus) {
    mode = name;
    tabs.forEach(function (tab) {
      const on = tab.id === 'tab-' + name;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      $(tab.getAttribute('aria-controls')).hidden = !on;
      if (on && focus) tab.focus();
    });
    if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
  }

  tabs.forEach(function (tab, i) {
    tab.addEventListener('click', function () { showTab(tab.id.slice(4)); });
    tab.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      showTab(tabs[(i + 1) % tabs.length].id.slice(4), true);
    });
  });
  showTab(location.hash === '#timer' ? 'timer' : 'stopwatch');

  // ── Stopwatch ───────────────────────────────────────────────────────────
  const sw = { running: false, startedAt: 0, banked: 0, laps: [], lapBase: 0, frame: 0 };
  const swReadout = $('sw-readout');
  const swPrimary = $('sw-primary');
  const swSecondary = $('sw-secondary');
  const swLaps = $('sw-laps');

  function swElapsed() {
    return sw.banked + (sw.running ? now() - sw.startedAt : 0);
  }

  function swDraw() {
    const text = fmt.stopwatch(swElapsed());
    swReadout.textContent = text;
    swReadout.classList.toggle('is-long', text.length > 8);
    if (sw.running) sw.frame = requestAnimationFrame(swDraw);
  }

  function swRender() {
    const elapsed = swElapsed();
    swPrimary.textContent = sw.running ? 'Stop' : (elapsed > 0 ? 'Resume' : 'Start');
    swPrimary.classList.toggle('btn--primary', !sw.running);
    swPrimary.classList.toggle('btn--stop', sw.running);
    swSecondary.textContent = sw.running || elapsed === 0 ? 'Lap' : 'Reset';
    swSecondary.disabled = !sw.running && elapsed === 0;
    swReadout.classList.toggle('is-paused', !sw.running && elapsed > 0);
    swDraw();
  }

  function swDrawLaps() {
    const ext = fmt.lapExtremes(sw.laps);
    swLaps.replaceChildren();
    let total = 0;
    const rows = sw.laps.map(function (lap, i) {
      total += lap;
      const li = document.createElement('li');
      if (i === ext.fastest) li.className = 'is-fastest';
      if (i === ext.slowest) li.className = 'is-slowest';
      [['Lap ' + (i + 1), 'lap-name'], [fmt.stopwatch(lap), 'lap-time'], [fmt.stopwatch(total), 'lap-total']]
        .forEach(function (cell) {
          const span = document.createElement('span');
          span.className = cell[1];
          span.textContent = cell[0];
          li.appendChild(span);
        });
      return li;
    });
    rows.reverse().forEach(function (li) { swLaps.appendChild(li); });
  }

  function swToggle() {
    if (sw.running) {
      sw.banked = swElapsed();
      sw.running = false;
      cancelAnimationFrame(sw.frame);
    } else {
      sw.startedAt = now();
      sw.running = true;
    }
    swRender();
  }

  function swLap() {
    if (!sw.running) return;
    const elapsed = swElapsed();
    sw.laps.push(elapsed - sw.lapBase);
    sw.lapBase = elapsed;
    swDrawLaps();
  }

  function swReset() {
    if (sw.running) return;
    sw.banked = 0;
    sw.laps = [];
    sw.lapBase = 0;
    swDrawLaps();
    swRender();
  }

  swPrimary.addEventListener('click', swToggle);
  swSecondary.addEventListener('click', function () { sw.running ? swLap() : swReset(); });
  swRender();

  // ── Timer ───────────────────────────────────────────────────────────────
  // state: idle (fields showing) → running ⇄ paused → ringing → idle.
  const tm = { state: 'idle', duration: 0, endAt: 0, left: 0, tick: 0, done: 0 };
  const tmFields = { h: $('tm-h'), m: $('tm-m'), s: $('tm-s') };
  const tmSetup = $('tm-setup');
  const tmReadout = $('tm-readout');
  const tmProgress = $('tm-progress');
  const tmBar = tmProgress.firstElementChild;
  const tmDone = $('tm-done');
  const tmPrimary = $('tm-primary');
  const tmSecondary = $('tm-secondary');
  const tmPlus = $('tm-plus');
  const panel = document.querySelector('.panel');

  function tmLeft() {
    return tm.state === 'running' ? Math.max(0, tm.endAt - now()) : tm.left;
  }

  function fillFields(ms) {
    const f = fmt.msToFields(ms);
    tmFields.h.value = f.h;
    tmFields.m.value = f.m;
    tmFields.s.value = f.s;
  }

  // The last duration used comes back on the next visit; 5 minutes the
  // first time.
  let lastUsed = 0;
  try { lastUsed = Number(localStorage.getItem('timer:last')); } catch (e) {}
  fillFields(lastUsed > 0 ? Math.min(lastUsed, fmt.MAX_MS) : 300000);

  function tmDraw() {
    const left = tmLeft();
    const text = fmt.countdown(left);
    tmReadout.textContent = text;
    tmReadout.classList.toggle('is-long', text.length > 5);
    tmBar.style.transform = 'scaleX(' + (tm.duration ? left / tm.duration : 0) + ')';
    if (tm.state === 'running' || tm.state === 'paused') document.title = text + ' · ' + baseTitle;
  }

  function tmRender() {
    const s = tm.state;
    tmSetup.hidden = s !== 'idle';
    tmReadout.hidden = tmProgress.hidden = s === 'idle';
    tmDone.hidden = s !== 'ringing';
    tmPlus.hidden = s !== 'running' && s !== 'paused';
    panel.classList.toggle('is-ringing', s === 'ringing');
    tmReadout.classList.toggle('is-paused', s === 'paused');
    tmPrimary.textContent = { idle: 'Start', running: 'Pause', paused: 'Resume', ringing: 'Stop' }[s];
    tmPrimary.classList.toggle('btn--primary', s === 'idle' || s === 'paused');
    tmPrimary.classList.toggle('btn--stop', s === 'running' || s === 'ringing');
    tmSecondary.disabled = s === 'idle';
    if (s === 'idle') document.title = baseTitle;
    if (s === 'ringing') document.title = '⏰ Time’s up · ' + baseTitle;
    tmDraw();
  }

  function tmSchedule() {
    clearInterval(tm.tick);
    clearTimeout(tm.done);
    if (tm.state !== 'running') return;
    tm.tick = setInterval(tmDraw, 100);
    tm.done = setTimeout(tmFinish, tm.endAt - now());
  }

  function tmStart() {
    const ms = fmt.fieldsToMs(tmFields.h.value, tmFields.m.value, tmFields.s.value);
    if (!ms) {
      tmFields.m.focus();
      return;
    }
    try { localStorage.setItem('timer:last', String(ms)); } catch (e) {}
    alarm.prime();
    tm.duration = ms;
    tm.endAt = now() + ms;
    tm.state = 'running';
    tmSchedule();
    tmRender();
  }

  function tmPause() {
    tm.left = tmLeft();
    tm.state = 'paused';
    tmSchedule();
    tmRender();
  }

  function tmResume() {
    alarm.prime();
    tm.endAt = now() + tm.left;
    tm.state = 'running';
    tmSchedule();
    tmRender();
  }

  function tmFinish() {
    // setTimeout can fire a hair early; never ring before the time is up.
    if (tm.endAt - now() > 5) {
      tmSchedule();
      return;
    }
    tm.left = 0;
    tm.state = 'ringing';
    tmSchedule();
    // Bring the alarm to the front if the Stopwatch tab is showing, so its
    // message and Stop button are visible and Space silences it. The
    // stopwatch keeps running underneath.
    showTab('timer');
    tmRender();
    alarm.start();
  }

  function tmReset() {
    alarm.stop();
    tm.state = 'idle';
    tm.left = 0;
    tmSchedule();
    fillFields(tm.duration);
    tmRender();
  }

  // Never past the 99:59:59 the fields can hold.
  function tmAddMinute() {
    const add = Math.min(60000, fmt.MAX_MS - tm.duration, fmt.MAX_MS - tmLeft());
    if (add <= 0) return;
    if (tm.state === 'running') tm.endAt += add;
    else if (tm.state === 'paused') tm.left += add;
    else return;
    tm.duration += add;
    tmSchedule();
    tmDraw();
  }

  function tmPrimaryAction() {
    ({ idle: tmStart, running: tmPause, paused: tmResume, ringing: tmReset })[tm.state]();
  }

  tmSetup.addEventListener('submit', function (e) {
    e.preventDefault();
    tmStart();
  });
  tmSetup.querySelectorAll('.chip').forEach(function (chip) {
    chip.addEventListener('click', function () {
      fillFields(Number(chip.dataset.minutes) * 60000);
      tmStart();
    });
  });
  tmPrimary.addEventListener('click', tmPrimaryAction);
  tmSecondary.addEventListener('click', tmReset);
  tmPlus.addEventListener('click', tmAddMinute);
  tmRender();

  // ── Alarm ───────────────────────────────────────────────────────────────
  // Three short beeps a second, for up to a minute. Browsers only let audio
  // start from a click or key press, so prime() creates the AudioContext when
  // the timer is started and start() can play later without one.
  const alarm = (function () {
    let ctx = null;
    let loop = 0;
    let stopAt = 0;

    // Audio is a bonus: if the browser refuses it, the timer still runs and
    // still shows the alarm.
    function prime() {
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        if (!ctx) ctx = new Ctx();
        if (ctx.state === 'suspended') ctx.resume().catch(function () {});
      } catch (e) {
        ctx = null;
      }
    }

    function beeps() {
      if (!ctx || now() > stopAt) return stop();
      try { playBeeps(); } catch (e) { stop(); }
    }

    function playBeeps() {
      const t = ctx.currentTime;
      [0, 0.18, 0.36].forEach(function (offset) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.0001, t + offset);
        gain.gain.exponentialRampToValueAtTime(0.25, t + offset + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + offset + 0.12);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t + offset);
        osc.stop(t + offset + 0.13);
      });
    }

    function start() {
      stop();
      stopAt = now() + 60000;
      beeps();
      loop = setInterval(beeps, 1000);
    }

    function stop() {
      clearInterval(loop);
      loop = 0;
    }

    return { prime: prime, start: start, stop: stop };
  })();

  // ── Keyboard ────────────────────────────────────────────────────────────
  // Shortcuts act on the pane that is showing. They're off while typing in a
  // field, and Space is left alone on a focused button or link, which it
  // already presses (after clicking Start, Space on that button stops it).
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.target.closest('input, select, textarea')) return;
    const key = e.key.toLowerCase();
    if (key === ' ') {
      if (e.target.closest('button, a')) return;
      e.preventDefault();
      mode === 'stopwatch' ? swToggle() : tmPrimaryAction();
    } else if (key === 'l' && mode === 'stopwatch') {
      swLap();
    } else if (key === 'r') {
      mode === 'stopwatch' ? swReset() : (tm.state !== 'idle' && tmReset());
    } else if (key === 't') {
      showTab(mode === 'stopwatch' ? 'timer' : 'stopwatch');
    }
  });
})();
