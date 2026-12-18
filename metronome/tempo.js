// Metronome rules with no DOM, so test/metronome.test.js can require() them.
// In the browser they're window.Tempo.
//
// Times here are in seconds on whatever clock the caller uses (the page uses
// the AudioContext's currentTime), except tap times, which are milliseconds
// from performance.now().
(function (root) {
  const MIN_BPM = 30;
  const MAX_BPM = 300;
  const MAX_BEATS = 12;
  const TAP_RESET_MS = 2000; // a pause this long starts a new tap sequence
  const MAX_TAPS = 8;        // the average uses the last 8 taps (7 intervals)

  // Clicks per beat for each subdivision.
  const SUBDIVISIONS = { none: 1, eighths: 2, triplets: 3, sixteenths: 4 };

  function clampBpm(v, fallback) {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || v === '' || v === null) return fallback === undefined ? 120 : fallback;
    return Math.min(MAX_BPM, Math.max(MIN_BPM, n));
  }

  function clampBeats(v, fallback) {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || v === '' || v === null) return fallback === undefined ? 4 : fallback;
    return Math.min(MAX_BEATS, Math.max(1, n));
  }

  function subdivision(name) {
    return Object.prototype.hasOwnProperty.call(SUBDIVISIONS, name) ? name : 'none';
  }

  // Settings from storage (anything) → valid settings.
  function sanitize(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return { bpm: clampBpm(src.bpm), beats: clampBeats(src.beats), subdiv: subdivision(src.subdiv) };
  }

  // The traditional Italian name for a tempo, as a rough guide.
  const MARKINGS = [[40, 'Grave'], [60, 'Largo'], [66, 'Larghetto'], [76, 'Adagio'],
    [108, 'Andante'], [120, 'Moderato'], [156, 'Allegro'], [176, 'Vivace'],
    [200, 'Presto'], [Infinity, 'Prestissimo']];
  function marking(bpm) {
    for (let i = 0; i < MARKINGS.length; i++) if (bpm < MARKINGS[i][0]) return MARKINGS[i][1];
    return MARKINGS[MARKINGS.length - 1][1];
  }

  // ── Tap tempo ───────────────────────────────────────────────────────────
  // The taps so far plus a new one at `t`. A long pause starts over, and only
  // the most recent taps are kept, so the tempo follows a change quickly.
  function addTap(taps, t) {
    const last = taps.length ? taps[taps.length - 1] : null;
    if (last === null || t - last > TAP_RESET_MS || t <= last) return [t];
    return taps.concat([t]).slice(-MAX_TAPS);
  }

  // Average tempo of the taps, or null with fewer than two. The mean interval
  // is (last − first) / (n − 1): every tap counts once, and one early or late
  // tap only shifts its two neighbouring intervals, which cancel out.
  function tapBpm(taps) {
    if (taps.length < 2) return null;
    const interval = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
    return clampBpm(60000 / interval);
  }

  // ── Scheduling ──────────────────────────────────────────────────────────
  function tickSeconds(bpm, subdiv) {
    return 60 / bpm / SUBDIVISIONS[subdivision(subdiv)];
  }

  // 'accent' (the first beat of the bar), 'beat', or 'sub' (a subdivision).
  function kind(beat, sub, beats) {
    if (sub > 0) return 'sub';
    return beat === 0 && beats > 1 ? 'accent' : 'beat';
  }

  // A fresh position: the first click is at `time`.
  function startState(time) {
    return { nextTime: time, beat: 0, sub: 0 };
  }

  // Every click due before `until` (now + the lookahead), and the state to
  // carry to the next call. The settings are read click by click, so a tempo
  // change applies from the next click. If the caller fell behind `now` (a
  // throttled tab), the missed clicks are dropped, not played in a burst, and
  // the bar position moves on as if they had played.
  function plan(state, now, until, settings) {
    const s = { nextTime: state.nextTime, beat: state.beat, sub: state.sub };
    const ticks = [];
    const subs = SUBDIVISIONS[subdivision(settings.subdiv)];
    const dur = tickSeconds(settings.bpm, settings.subdiv);
    // Settings may have changed under the position: fewer beats or
    // subdivisions than the position points at.
    if (s.beat >= settings.beats) { s.beat = 0; s.sub = 0; }
    if (s.sub >= subs) { s.sub = 0; s.beat = (s.beat + 1) % settings.beats; }
    // Skip what was missed in one step: no backlog, however long the gap.
    if (s.nextTime < now - 0.001) {
      const missed = Math.ceil((now - 0.001 - s.nextTime) / dur);
      const pos = s.beat * subs + s.sub + missed;
      s.nextTime += missed * dur;
      s.sub = pos % subs;
      s.beat = Math.floor(pos / subs) % settings.beats;
    }
    while (s.nextTime < until) {
      ticks.push({ time: s.nextTime, beat: s.beat, sub: s.sub, kind: kind(s.beat, s.sub, settings.beats) });
      s.nextTime += dur;
      s.sub += 1;
      if (s.sub >= subs) {
        s.sub = 0;
        s.beat = (s.beat + 1) % settings.beats;
      }
    }
    return { ticks: ticks, state: s };
  }

  const api = { MIN_BPM: MIN_BPM, MAX_BPM: MAX_BPM, MAX_BEATS: MAX_BEATS, TAP_RESET_MS: TAP_RESET_MS,
                MAX_TAPS: MAX_TAPS, SUBDIVISIONS: SUBDIVISIONS, clampBpm: clampBpm, clampBeats: clampBeats,
                subdivision: subdivision, sanitize: sanitize, marking: marking, addTap: addTap,
                tapBpm: tapBpm, tickSeconds: tickSeconds, kind: kind, startState: startState, plan: plan };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Tempo = api;
})(this);
