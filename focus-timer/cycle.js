// The focus / break cycle with no DOM, so test/focus-timer.test.js can require() it.
// In the browser it's window.FocusCycle.
//
// A session is a work phase, then a break: a short one, except after every
// `every`-th work phase, which earns a long one. `done` counts the work phases
// finished so far; it is all the cycle needs to know where it is.
(function (root) {
  const PHASES = ['work', 'short', 'long'];
  const LABELS = { work: 'Focus', short: 'Short break', long: 'Long break' };

  const DEFAULTS = { work: 25, short: 5, long: 15, every: 4, auto: true };

  // Bounds for each setting, in minutes (and sessions for `every`).
  const LIMITS = { work: [1, 180], short: [1, 60], long: [1, 120], every: [1, 12] };

  // Anything from storage or a form field → valid settings. Blank, junk and
  // fractions fall back or round; out-of-range values are clamped.
  function sanitize(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const out = {};
    Object.keys(LIMITS).forEach(function (key) {
      const n = Math.round(Number(src[key]));
      const lim = LIMITS[key];
      out[key] = Number.isFinite(n) && src[key] !== '' && src[key] !== null
        ? Math.min(lim[1], Math.max(lim[0], n))
        : DEFAULTS[key];
    });
    out.auto = typeof src.auto === 'boolean' ? src.auto : DEFAULTS.auto;
    return out;
  }

  function durationMs(phase, settings) {
    return settings[phase] * 60000;
  }

  // The phase after `phase`, and the new count of finished work phases.
  // Skipping a work phase counts it as done, the same as letting it run out.
  function next(phase, done, settings) {
    if (phase === 'work') {
      const finished = done + 1;
      return { phase: finished % settings.every === 0 ? 'long' : 'short', done: finished };
    }
    return { phase: 'work', done: done };
  }

  // The dots under the readout: one per work phase in a set of `every`, the
  // finished ones filled. During a long break the whole set shows as done;
  // the next work phase starts a fresh, empty set.
  function dots(phase, done, every) {
    let filled = done % every;
    if (phase === 'long' && done > 0 && filled === 0) filled = every;
    const out = [];
    for (let i = 0; i < every; i++) out.push(i < filled);
    return out;
  }

  // The line under the dots. During a break it names the focus session that
  // comes next; a long break that ends a set says so.
  function progressText(phase, done, every) {
    const suffix = done ? ' · ' + done + ' done' : '';
    const next = (done % every) + 1;
    if (phase === 'work') return 'Session ' + next + ' of ' + every + suffix;
    if (phase === 'long' && done > 0 && done % every === 0) {
      return 'Set complete · ' + done + ' focus session' + (done === 1 ? '' : 's') + ' done';
    }
    return 'Break · session ' + next + ' of ' + every + ' next' + suffix;
  }

  const api = { PHASES: PHASES, LABELS: LABELS, DEFAULTS: DEFAULTS, LIMITS: LIMITS,
                sanitize: sanitize, durationMs: durationMs, next: next, dots: dots,
                progressText: progressText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FocusCycle = api;
})(this);
