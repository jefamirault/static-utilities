// Metronome with tap tempo. The rules (tap averaging, click timing) are in
// tempo.js; this file wires them to the page and to Web Audio.
//
// Timing: a classic lookahead scheduler. Every 25 ms a setInterval asks
// Tempo.plan() for the clicks due in the next 100 ms and hands each one to
// Web Audio with its exact start time on audioContext.currentTime. JavaScript
// timers jitter by many milliseconds; the audio clock doesn't, so the clicks
// land exactly on time as long as the interval runs at least once per
// lookahead window. (A tab that is playing sound is not throttled, so this
// holds in the background too.) There is never a setTimeout per beat.
//
// The beat lights follow the same plan: scheduled clicks wait in a queue and
// requestAnimationFrame lights each one when the audio clock reaches it.
//
// Without audio (refused or unsupported), the same scheduler runs on a
// performance.now() clock and only the lights show the beat. If the
// AudioContext only comes up after Start (Safari resumes it asynchronously),
// the running timeline moves onto the audio clock without losing its place.
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const KEY = 'metronome:settings';
  const LOOKAHEAD = 0.1;   // seconds of clicks scheduled ahead
  const INTERVAL = 25;     // ms between scheduler runs

  let settings = Tempo.sanitize(null);
  try { settings = Tempo.sanitize(JSON.parse(localStorage.getItem(KEY))); } catch (e) {}

  const bpmInput = $('bpm');
  const slider = $('slider');
  const markingEl = $('marking');
  const beatsSelect = $('beats-per-bar');
  const beatsEl = $('beats');
  const primary = $('primary');
  const tapBtn = $('tap');
  const status = $('status');
  const subdivBtns = document.querySelectorAll('.subdivs button');

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) {}
  }

  // ── Settings ────────────────────────────────────────────────────────────
  // `keepInput` leaves the number field alone while someone is typing in it,
  // so "1" on the way to "120" isn't rewritten to 30.
  function setBpm(v, keepInput) {
    settings.bpm = Tempo.clampBpm(v, settings.bpm);
    if (!keepInput) bpmInput.value = settings.bpm;
    slider.value = settings.bpm;
    markingEl.textContent = Tempo.marking(settings.bpm);
    save();
  }

  function setBeats(n) {
    settings.beats = Tempo.clampBeats(n, settings.beats);
    beatsSelect.value = String(settings.beats);
    beatsEl.replaceChildren();
    for (let i = 0; i < settings.beats; i++) {
      const li = document.createElement('li');
      if (i === 0 && settings.beats > 1) li.className = 'is-accent';
      beatsEl.appendChild(li);
    }
    save();
  }

  function setSubdiv(name) {
    settings.subdiv = Tempo.subdivision(name);
    subdivBtns.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.subdiv === settings.subdiv)); });
    save();
  }

  for (let i = 1; i <= Tempo.MAX_BEATS; i++) {
    const opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = String(i);
    beatsSelect.appendChild(opt);
  }

  bpmInput.addEventListener('input', function () {
    const n = Number(bpmInput.value);
    if (bpmInput.value !== '' && n >= Tempo.MIN_BPM && n <= Tempo.MAX_BPM) setBpm(n, true);
  });
  bpmInput.addEventListener('change', function () { setBpm(bpmInput.value); });
  bpmInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') setBpm(bpmInput.value);
  });
  slider.addEventListener('input', function () { setBpm(slider.value); });
  document.querySelectorAll('.step').forEach(function (b) {
    b.addEventListener('click', function () { setBpm(settings.bpm + Number(b.dataset.step)); });
  });
  beatsSelect.addEventListener('change', function () { setBeats(beatsSelect.value); });
  subdivBtns.forEach(function (b) {
    b.addEventListener('click', function () { setSubdiv(b.dataset.subdiv); });
  });

  setBpm(settings.bpm);
  setBeats(settings.beats);
  setSubdiv(settings.subdiv);

  // ── Audio ───────────────────────────────────────────────────────────────
  let ctx = null;

  // Make (or wake) the AudioContext. Only called from a click or key press,
  // which browsers require before any sound.
  function prime() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!ctx) ctx = new Ctx();
      if (ctx.state === 'suspended') {
        ctx.resume().then(function () { if (run.on && !run.audio) moveToAudioClock(); }).catch(function () {});
      }
    } catch (e) {
      ctx = null;
    }
  }

  const PITCH = { accent: 1760, beat: 1320, sub: 880 };
  const LEVEL = { accent: 0.6, beat: 0.4, sub: 0.18 };

  function click(tick) {
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = PITCH[tick.kind];
      gain.gain.setValueAtTime(0.0001, tick.time);
      gain.gain.exponentialRampToValueAtTime(LEVEL[tick.kind], tick.time + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, tick.time + 0.04);
      osc.connect(gain).connect(ctx.destination);
      osc.start(tick.time);
      osc.stop(tick.time + 0.05);
    } catch (e) { /* a missed click; the lights keep going */ }
  }

  // ── Scheduler ───────────────────────────────────────────────────────────
  const run = { on: false, audio: false, state: null, queue: [], timer: 0, frame: 0 };

  function clock() {
    return run.audio ? ctx.currentTime : performance.now() / 1000;
  }

  function schedule() {
    const t = clock();
    const r = Tempo.plan(run.state, t, t + LOOKAHEAD, settings);
    run.state = r.state;
    r.ticks.forEach(function (tick) {
      if (run.audio) click(tick);
      run.queue.push(tick);
    });
  }

  // Shift the running timeline from performance time to audio time.
  function moveToAudioClock() {
    if (!ctx || ctx.state !== 'running') return;
    const shift = ctx.currentTime - performance.now() / 1000;
    run.state.nextTime += shift;
    // The clicks already planned on the old clock had no sound: give the
    // ones still ahead theirs, so the first downbeat isn't silent.
    run.queue.forEach(function (tick) {
      tick.time += shift;
      if (tick.time >= ctx.currentTime) click(tick);
    });
    run.audio = true;
  }

  function light() {
    const t = clock();
    let shown = null;
    while (run.queue.length && run.queue[0].time <= t) shown = run.queue.shift();
    if (shown) {
      Array.prototype.forEach.call(beatsEl.children, function (li, i) {
        li.classList.toggle('is-on', i === shown.beat);
        li.classList.toggle('is-sub', i === shown.beat && shown.sub > 0);
      });
    }
    run.frame = requestAnimationFrame(light);
  }

  function start() {
    prime();
    run.audio = !!ctx && ctx.state === 'running';
    run.state = Tempo.startState(clock() + 0.05);
    run.queue = [];
    run.on = true;
    schedule();
    run.timer = setInterval(schedule, INTERVAL);
    run.frame = requestAnimationFrame(light);
    status.textContent = ctx ? '' : 'Sound isn’t available in this browser: follow the lights.';
    render();
  }

  function stop() {
    run.on = false;
    clearInterval(run.timer);
    cancelAnimationFrame(run.frame);
    run.queue = [];
    Array.prototype.forEach.call(beatsEl.children, function (li) { li.classList.remove('is-on', 'is-sub'); });
    render();
  }

  function toggle() {
    run.on ? stop() : start();
  }

  function render() {
    primary.textContent = run.on ? 'Stop' : 'Start';
    primary.classList.toggle('btn--primary', !run.on);
    primary.classList.toggle('btn--stop', run.on);
  }

  primary.addEventListener('click', toggle);

  // ── Tap tempo ───────────────────────────────────────────────────────────
  let taps = [];
  function tap() {
    taps = Tempo.addTap(taps, performance.now());
    const bpm = Tempo.tapBpm(taps);
    if (bpm === null) {
      status.textContent = 'Keep tapping…';
    } else {
      setBpm(bpm);
      status.textContent = bpm + ' BPM from ' + taps.length + ' taps';
    }
    tapBtn.classList.remove('is-tapped');
    void tapBtn.offsetWidth; // restart the flash
    tapBtn.classList.add('is-tapped');
  }
  // pointerdown, not click: a tap registers the moment the finger lands.
  // Keyboard presses of the focused button still come through as clicks.
  tapBtn.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    e.preventDefault();
    tap();
  });
  tapBtn.addEventListener('click', function (e) {
    if (e.detail === 0) tap();
  });

  // ── Keyboard ────────────────────────────────────────────────────────────
  // Off while typing in a field (the slider and select keep their own arrow
  // keys); Space is left to a focused button or link.
  const NUDGE = { ArrowUp: 1, ArrowDown: -1, ArrowRight: 5, ArrowLeft: -5 };
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest('input, select, textarea')) return;
    if (NUDGE[e.key]) {
      e.preventDefault();
      setBpm(settings.bpm + NUDGE[e.key]);
      return;
    }
    if (e.repeat) return;
    if (e.key === ' ') {
      if (e.target.closest('button, a')) return;
      e.preventDefault();
      toggle();
    } else if (e.key.toLowerCase() === 't') {
      tap();
    }
  });
})();
