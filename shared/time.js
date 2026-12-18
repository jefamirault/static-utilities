// Pure time helpers for the stopwatch and timer: no DOM, so the tests in
// test/ can load them with require(). In the browser they're on
// window.TimeFormat.
(function (root) {
  function pad(n, width) {
    return String(n).padStart(width || 2, '0');
  }

  // Stopwatch reading: "MM:SS.cc" under an hour, "H:MM:SS.cc" from one hour
  // up. Always rounds down: a stopwatch must never show time that hasn't
  // passed yet.
  function stopwatch(ms) {
    const centis = Math.floor(Math.max(0, ms) / 10);
    const cs = centis % 100;
    const totalSeconds = Math.floor(centis / 100);
    const s = totalSeconds % 60;
    const totalMinutes = Math.floor(totalSeconds / 60);
    const m = totalMinutes % 60;
    const h = Math.floor(totalMinutes / 60);
    const tail = pad(s) + '.' + pad(cs);
    return h > 0 ? h + ':' + pad(m) + ':' + tail : pad(m) + ':' + tail;
  }

  // Countdown reading: "MM:SS", or "H:MM:SS" from one hour up. Rounds UP,
  // so it shows 00:01 until the last second is really over and reaches
  // 00:00 exactly when the timer goes off.
  function countdown(ms) {
    const totalSeconds = Math.ceil(Math.max(0, ms) / 1000);
    const s = totalSeconds % 60;
    const totalMinutes = Math.floor(totalSeconds / 60);
    const m = totalMinutes % 60;
    const h = Math.floor(totalMinutes / 60);
    return h > 0 ? h + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s);
  }

  // Hours / minutes / seconds fields → milliseconds. Blank or junk counts
  // as 0, negatives are clamped to 0 and fractions are dropped, so "90"
  // seconds is fine (1:30). Capped at 99:59:59.
  const MAX_MS = (99 * 3600 + 59 * 60 + 59) * 1000;
  function fieldsToMs(h, m, s) {
    function num(v) {
      const n = Math.floor(Number(v));
      return Number.isFinite(n) && n > 0 ? n : 0;
    }
    return Math.min(MAX_MS, ((num(h) * 60 + num(m)) * 60 + num(s)) * 1000);
  }

  // Milliseconds → { h, m, s } for refilling the fields.
  function msToFields(ms) {
    const totalSeconds = Math.round(Math.max(0, ms) / 1000);
    return {
      h: Math.floor(totalSeconds / 3600),
      m: Math.floor(totalSeconds / 60) % 60,
      s: totalSeconds % 60
    };
  }

  // Index of the fastest and slowest lap, or null for both when fewer than
  // two laps make the comparison meaningless. Laps are compared in whole
  // centiseconds, as displayed, so two laps that read the same are never
  // marked as different. Ties go to the earliest lap.
  function lapExtremes(laps) {
    if (!laps || laps.length < 2) return { fastest: null, slowest: null };
    const cs = laps.map(function (ms) { return Math.floor(Math.max(0, ms) / 10); });
    let fastest = 0;
    let slowest = 0;
    cs.forEach(function (lap, i) {
      if (lap < cs[fastest]) fastest = i;
      if (lap > cs[slowest]) slowest = i;
    });
    if (fastest === slowest) return { fastest: null, slowest: null };
    return { fastest: fastest, slowest: slowest };
  }

  const api = { stopwatch: stopwatch, countdown: countdown, fieldsToMs: fieldsToMs,
                msToFields: msToFields, lapExtremes: lapExtremes, MAX_MS: MAX_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TimeFormat = api;
})(this);
