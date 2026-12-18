// Pomodoro timer: focus phases alternating with short breaks, and a long
// break after every few focus phases (the rules are in cycle.js).
//
// Timing works like the stopwatch's: a phase's end is a performance.now()
// timestamp, and the ticks only redraw (and end an overdue phase), so a throttled background tab can't
// make it drift. With auto-advance on, the next phase starts at the moment
// the last one was due to end, not when the late timer callback ran, and a
// tab that slept through several phases catches up to the right one on
// waking. (A hidden tab may still fire the chime late: Chrome can hold
// background timers for up to a minute. The clock itself stays exact.)
//
// States: ready (full time, not started) → running ⇄ paused → ready (next
// phase, when auto-advance is off). Reset on a running or paused phase puts
// it back to full time; Reset on an untouched phase starts a new cycle.
(function () {
  const fmt = window.TimeFormat;
  const Cycle = window.PomodoroCycle;
  const $ = function (id) { return document.getElementById(id); };
  const now = function () { return performance.now(); };
  const baseTitle = document.title;
  const KEY = 'pomodoro:settings';

  let settings = Cycle.DEFAULTS;
  try { settings = Cycle.sanitize(JSON.parse(localStorage.getItem(KEY))); } catch (e) {}

  const st = { phase: 'work', done: 0, state: 'ready', endAt: 0, left: 0, tick: 0, timeout: 0 };
  st.left = Cycle.durationMs('work', settings);

  const panel = $('panel');
  const readout = $('readout');
  const bar = $('progress').firstElementChild;
  const dotsEl = $('dots');
  const cycleText = $('cycle-text');
  const status = $('status');
  const primary = $('primary');
  const resetBtn = $('reset');
  const skipBtn = $('skip');
  const phaseBtns = document.querySelectorAll('.phases button');
  const form = $('settings-form');

  function left() {
    return st.state === 'running' ? Math.max(0, st.endAt - now()) : st.left;
  }

  function fresh() {
    return st.state === 'ready' && st.left === Cycle.durationMs(st.phase, settings);
  }

  function draw() {
    const ms = left();
    const text = fmt.countdown(ms);
    readout.textContent = text;
    readout.classList.toggle('is-long', text.length > 5);
    bar.style.transform = 'scaleX(' + (ms / Cycle.durationMs(st.phase, settings)) + ')';
    document.title = st.state === 'ready' ? baseTitle
      : text + ' · ' + Cycle.LABELS[st.phase] + (st.state === 'paused' ? ' (paused)' : '');
  }

  function render() {
    panel.dataset.phase = st.phase;
    phaseBtns.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.phase === st.phase)); });

    dotsEl.replaceChildren();
    Cycle.dots(st.phase, st.done, settings.every).forEach(function (on) {
      const li = document.createElement('li');
      if (on) li.className = 'is-done';
      dotsEl.appendChild(li);
    });
    const inSet = st.done % settings.every;
    cycleText.textContent = st.phase === 'long'
      ? 'Set complete: ' + st.done + ' focus session' + (st.done === 1 ? '' : 's') + ' so far'
      : 'Session ' + (inSet + (st.phase === 'work' ? 1 : 0) || settings.every) + ' of ' + settings.every
        + (st.done ? ' · ' + st.done + ' done' : '');

    primary.textContent = { ready: 'Start', running: 'Pause', paused: 'Resume' }[st.state];
    primary.classList.toggle('btn--primary', st.state !== 'running');
    primary.classList.toggle('btn--stop', st.state === 'running');
    readout.classList.toggle('is-paused', st.state === 'paused');
    const untouched = fresh();
    resetBtn.textContent = untouched ? 'New cycle' : 'Reset';
    resetBtn.disabled = untouched && st.done === 0 && st.phase === 'work';
    draw();
  }

  // The redraw tick also ends an overdue phase, so a phase whose timeout a
  // background tab held back ends as soon as the tab is looked at again.
  function tick() {
    if (st.state === 'running' && st.endAt <= now()) finish();
    else draw();
  }

  function schedule() {
    clearInterval(st.tick);
    clearTimeout(st.timeout);
    if (st.state !== 'running') return;
    st.tick = setInterval(tick, 200);
    st.timeout = setTimeout(finish, st.endAt - now());
  }

  function setPhase(phase, done) {
    st.phase = phase;
    st.done = done;
    st.state = 'ready';
    st.left = Cycle.durationMs(phase, settings);
  }

  function start() {
    chime.prime();
    st.endAt = now() + st.left;
    st.state = 'running';
    status.textContent = '';
    schedule();
    render();
  }

  function pause() {
    st.left = left();
    st.state = 'paused';
    schedule();
    render();
  }

  function toggle() {
    st.state === 'running' ? pause() : start();
  }

  function finish() {
    // setTimeout can fire a hair early; never switch before the time is up.
    if (st.endAt - now() > 5) { schedule(); return; }
    const from = st.phase;
    let n = Cycle.next(st.phase, st.done, settings);
    if (settings.auto) {
      // Chain from the scheduled end, catching up on phases a sleeping tab
      // missed entirely.
      let endAt = st.endAt + Cycle.durationMs(n.phase, settings);
      while (endAt <= now()) {
        n = Cycle.next(n.phase, n.done, settings);
        endAt += Cycle.durationMs(n.phase, settings);
      }
      st.phase = n.phase;
      st.done = n.done;
      st.endAt = endAt;
      st.state = 'running';
    } else {
      setPhase(n.phase, n.done);
    }
    status.textContent = Cycle.LABELS[from] + ' over. ' + (n.phase === 'work' ? 'Back to work.' : 'Time for a ' + Cycle.LABELS[n.phase].toLowerCase() + '.');
    chime.play(n.phase === 'work');
    schedule();
    render();
  }

  // Skip ends the phase now, without the chime. A skipped focus phase still
  // counts toward the long break.
  function skip() {
    chime.prime();
    const wasRunning = st.state === 'running';
    const n = Cycle.next(st.phase, st.done, settings);
    setPhase(n.phase, n.done);
    status.textContent = 'Skipped to ' + Cycle.LABELS[n.phase].toLowerCase() + '.';
    if (wasRunning && settings.auto) start();
    schedule();
    render();
  }

  function reset() {
    if (fresh()) setPhase('work', 0);
    else setPhase(st.phase, st.done);
    status.textContent = '';
    schedule();
    render();
  }

  primary.addEventListener('click', toggle);
  skipBtn.addEventListener('click', skip);
  resetBtn.addEventListener('click', reset);
  phaseBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.phase === st.phase && st.state === 'ready') return;
      setPhase(b.dataset.phase, st.done);
      status.textContent = '';
      schedule();
      render();
    });
  });

  // ── Settings ────────────────────────────────────────────────────────────
  // Saved on every change. A new length applies at once to a phase that
  // hasn't started, and from the next time otherwise.
  function fillForm() {
    ['work', 'short', 'long', 'every'].forEach(function (k) { form.elements[k].value = settings[k]; });
    form.elements.auto.checked = settings.auto;
  }

  function readForm() {
    const wasFresh = fresh();
    const raw = { auto: form.elements.auto.checked };
    ['work', 'short', 'long', 'every'].forEach(function (k) { raw[k] = form.elements[k].value; });
    settings = Cycle.sanitize(raw);
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) {}
    if (wasFresh) st.left = Cycle.durationMs(st.phase, settings);
    else if (st.state !== 'running') st.left = Math.min(st.left, Cycle.durationMs(st.phase, settings));
    render();
  }

  form.addEventListener('input', readForm);
  form.addEventListener('change', function () { readForm(); fillForm(); }); // show the clamped values
  form.addEventListener('submit', function (e) { e.preventDefault(); readForm(); fillForm(); });
  $('defaults').addEventListener('click', function () {
    settings = Cycle.sanitize(Cycle.DEFAULTS);
    fillForm();
    readForm();
  });
  fillForm();
  render();

  // ── Chime ───────────────────────────────────────────────────────────────
  // Three soft notes: rising when work starts again, falling into a break.
  // Browsers only allow audio that starts from a click or key press, so
  // prime() makes the AudioContext then, and play() can sound later.
  const chime = (function () {
    let ctx = null;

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

    function play(rising) {
      if (!ctx) return;
      try {
        const notes = rising ? [523.25, 659.25, 783.99] : [783.99, 659.25, 523.25];
        const t = ctx.currentTime + 0.02;
        notes.forEach(function (f, i) {
          const at = t + i * 0.22;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = f;
          gain.gain.setValueAtTime(0.0001, at);
          gain.gain.exponentialRampToValueAtTime(0.3, at + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.9);
          osc.connect(gain).connect(ctx.destination);
          osc.start(at);
          osc.stop(at + 0.95);
        });
      } catch (e) { /* no sound; the switch still happens */ }
    }

    return { prime: prime, play: play };
  })();

  // ── Keyboard ────────────────────────────────────────────────────────────
  // Off while typing in a field; Space is left to a focused button or link.
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.target.closest('input, select, textarea')) return;
    const key = e.key.toLowerCase();
    if (key === ' ') {
      if (e.target.closest('button, a, summary')) return;
      e.preventDefault();
      toggle();
    } else if (key === 's') {
      skip();
    } else if (key === 'r') {
      reset();
    }
  });

  // Redraw at once when the tab comes back, rather than at the next tick.
  document.addEventListener('visibilitychange', tick);
})();
