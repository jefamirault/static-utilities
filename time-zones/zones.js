// Time-zone and epoch conversions with no DOM, so test/time-zones.test.js can
// require() them. In the browser they're window.Zones.
//
// Everything goes through Intl.DateTimeFormat, which carries the IANA time
// zone database: no offsets are hard-coded, so DST rules are the browser's
// (and Node's, in the tests). An instant is always a plain number of
// milliseconds since 1970-01-01T00:00:00Z.
(function (root) {
  const formatters = {};

  // A cached en-US 24-hour formatter per zone; en-US because its parts are
  // plain ASCII digits whatever the visitor's locale.
  function partsFormatter(tz) {
    if (!formatters[tz]) {
      formatters[tz] = new Intl.DateTimeFormat('en-US', {
        timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
        hour: 'numeric', minute: 'numeric', second: 'numeric', era: 'short'
      });
    }
    return formatters[tz];
  }

  function isZone(tz) {
    if (typeof tz !== 'string' || !tz) return false;
    try {
      partsFormatter(tz);
      return true;
    } catch (e) {
      return false;
    }
  }

  // The wall-clock reading in `tz` at instant `ms`: { y, mo, d, h, mi, s }.
  // Years before 1 CE come back as astronomical years (0, −1, …).
  function wall(ms, tz) {
    const out = {};
    let bc = false;
    partsFormatter(tz).formatToParts(new Date(ms)).forEach(function (p) {
      if (p.type === 'era') bc = /^B/.test(p.value);
      else if (p.type !== 'literal') out[p.type] = Number(p.value);
    });
    return { y: bc ? 1 - out.year : out.year, mo: out.month, d: out.day,
             h: out.hour === 24 ? 0 : out.hour, mi: out.minute, s: out.second };
  }

  // Date.UTC treats years 0–99 as 1900–1999; this doesn't.
  function utcOf(w) {
    const d = new Date(0);
    d.setUTCFullYear(w.y, w.mo - 1, w.d);
    d.setUTCHours(w.h || 0, w.mi || 0, w.s || 0, 0);
    return d.getTime();
  }

  // Milliseconds `tz` is ahead of UTC at instant `ms`, to the second: before
  // standard time, zones ran on local mean time (Amsterdam was +0:19:32).
  function offsetMs(ms, tz) {
    const whole = Math.floor(ms / 1000) * 1000;
    return utcOf(wall(whole, tz)) - whole;
  }

  // Minutes `tz` is ahead of UTC at instant `ms` (New York in winter: −300),
  // rounded: for labels.
  function offsetMinutes(ms, tz) {
    return Math.round(offsetMs(ms, tz) / 60000);
  }

  function sameWall(a, b) {
    return a.y === b.y && a.mo === b.mo && a.d === b.d && a.h === b.h && a.mi === b.mi && (a.s || 0) === (b.s || 0);
  }

  // The instant a wall-clock time in `tz` names. Around DST changes a wall
  // time can name two instants (clocks went back: the earlier one is used)
  // or none (clocks went forward: it is read with the offset from before the
  // change, so 02:30 on a spring-forward night becomes 03:30), the same as
  // the browser does for its own zone.
  //
  // The offsets are probed a day either side, kept inside the Date range so a
  // wall time near its edge can't throw. NaN for a wall time outside it.
  function zonedToUtc(w, tz) {
    const asUtc = utcOf(w);
    if (!Number.isFinite(asUtc) || Math.abs(asUtc) > MAX_MS) return NaN;
    const probe = function (t) { return offsetMs(Math.max(-PROBE_MS, Math.min(PROBE_MS, t)), tz); };
    const before = asUtc - probe(asUtc - 86400000);
    const after = asUtc - probe(asUtc + 86400000);
    const valid = [before, after].filter(function (t) { return Math.abs(t) <= MAX_MS && sameWall(wall(t, tz), w); });
    return valid.length ? Math.min.apply(null, valid) : before;
  }

  // ── Labels ──────────────────────────────────────────────────────────────
  function pad(n) { return String(n).padStart(2, '0'); }

  // "UTC+0", "UTC+1", "UTC−5", "UTC+5:30" (with a real minus sign).
  function offsetLabel(min) {
    if (!min) return 'UTC+0';
    const a = Math.abs(min);
    return 'UTC' + (min < 0 ? '\u2212' : '+') + Math.floor(a / 60) + (a % 60 ? ':' + pad(a % 60) : '');
  }

  // "Buenos Aires" for America/Argentina/Buenos_Aires; the region is the
  // part before the first slash.
  function cityName(tz) {
    const parts = tz.split('/');
    return parts[parts.length - 1].replace(/_/g, ' ');
  }

  function regionName(tz) {
    const parts = tz.split('/');
    return parts.length > 1 ? parts.slice(0, -1).join(' / ').replace(/_/g, ' ') : '';
  }

  // "14:05" (24-hour).
  function timeText(ms, tz) {
    const w = wall(ms, tz);
    return pad(w.h) + ':' + pad(w.mi);
  }

  // The zone's own abbreviation where the locale has one ("EST", "CET"),
  // otherwise null (Intl falls back to "GMT+5:30", which the offset already says).
  function abbreviation(ms, tz, locale) {
    try {
      const part = new Intl.DateTimeFormat(locale || 'en-US', { timeZone: tz, timeZoneName: 'short' })
        .formatToParts(new Date(ms)).find(function (p) { return p.type === 'timeZoneName'; });
      return part && !/^(GMT|UTC)/.test(part.value) ? part.value : null;
    } catch (e) {
      return null;
    }
  }

  // Calendar days between the wall date in `tz` and in `refTz` (−1, 0, +1…).
  function dayShift(ms, tz, refTz) {
    const a = wall(ms, tz);
    const b = wall(ms, refTz);
    return Math.round((utcOf({ y: a.y, mo: a.mo, d: a.d }) - utcOf({ y: b.y, mo: b.mo, d: b.d })) / 86400000);
  }

  // "2026-12-18T14:05" for a datetime-local input showing `tz`.
  function inputValue(ms, tz) {
    const w = wall(ms, tz);
    return String(w.y).padStart(4, '0') + '-' + pad(w.mo) + '-' + pad(w.d) + 'T' + pad(w.h) + ':' + pad(w.mi);
  }

  // ── Parsing ─────────────────────────────────────────────────────────────
  const MAX_MS = 8.64e15; // the range of a JavaScript Date
  // Every zone's wall clock (up to ±14 h) at this instant, and a day either
  // side of it, still fits in a Date; offsetMinutes() needs that.
  const PROBE_MS = MAX_MS - 86400000;
  // The furthest the shared instant may go, with room to edit a row's time
  // anywhere in that day: four days inside the Date range.
  const SAFE_MS = MAX_MS - 4 * 86400000;
  function clampInstant(ms) {
    return Math.max(-SAFE_MS, Math.min(SAFE_MS, ms));
  }

  // A Unix timestamp, seconds or milliseconds. Anything 1e11 or more (in
  // size) is read as milliseconds: as seconds that would be after the year
  // 5000, as milliseconds it is any time from March 1973 on. Below that it is
  // seconds, which covers 1970 ± 3000 years.
  const MS_THRESHOLD = 1e11;
  function parseEpoch(text) {
    const s = String(text).trim().replace(/[_,\s]/g, '');
    if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return null;
    const n = Number(s);
    const unit = Math.abs(n) >= MS_THRESHOLD ? 'milliseconds' : 'seconds';
    const ms = unit === 'seconds' ? Math.round(n * 1000) : Math.round(n);
    return Math.abs(ms) <= MAX_MS ? { ms: ms, kind: unit } : null;
  }

  // "2026-12-18", "2026-12-18T14:05", "2026-12-18 14:05:30.250", with an
  // optional "Z" or "+05:30" / "-0800" offset. Without one, the time is read
  // in `tz`.
  const ISO = /^([+-]?\d{4,6})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;
  function parseIso(text, tz) {
    const m = ISO.exec(String(text).trim());
    if (!m) return null;
    const w = { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]),
                h: Number(m[4] || 0), mi: Number(m[5] || 0), s: Number(m[6] || 0) };
    const frac = m[7] ? Math.floor(Number('0.' + m[7]) * 1000) : 0;
    if (w.mo < 1 || w.mo > 12 || w.d < 1 || w.h > 23 || w.mi > 59 || w.s > 59) return null;
    // Reject dates that don't exist (Feb 30) instead of rolling them over.
    const check = new Date(utcOf(w));
    if (check.getUTCDate() !== w.d || check.getUTCMonth() !== w.mo - 1) return null;
    let ms;
    if (m[8]) {
      let off = 0;
      if (m[8].toUpperCase() !== 'Z') {
        const digits = m[8].replace(':', '');
        const oh = Number(digits.slice(1, 3));
        const om = Number(digits.slice(3, 5) || 0);
        if (oh > 23 || om > 59) return null; // "+99:99" is no offset
        off = (oh * 60 + om) * (digits[0] === '-' ? -1 : 1);
      }
      ms = utcOf(w) - off * 60000;
    } else {
      ms = zonedToUtc(w, tz);
    }
    ms += frac;
    return Math.abs(ms) <= MAX_MS ? { ms: ms, kind: m[8] ? 'iso' : 'local' } : null;
  }

  // Epoch or ISO text → { ms, kind: 'seconds' | 'milliseconds' | 'iso' | 'local' }, or null.
  function parseInstant(text, tz) {
    return parseEpoch(text) || parseIso(text, tz);
  }

  // Full ISO 8601 in UTC; years outside 0–9999 get the extended ±YYYYYY form.
  function toIso(ms) {
    return new Date(ms).toISOString();
  }

  // ── Zone lists ──────────────────────────────────────────────────────────
  // Chrome lists (and reports as the visitor's zone) some cities by their
  // old IANA names: Asia/Calcutta, Europe/Kiev… People search for the
  // current name, so use it wherever the browser accepts it.
  const RENAMED = {
    'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Asia/Katmandu': 'Asia/Kathmandu',
    'Asia/Rangoon': 'Asia/Yangon', 'Asia/Dacca': 'Asia/Dhaka', 'Asia/Thimbu': 'Asia/Thimphu',
    'Asia/Ulan_Bator': 'Asia/Ulaanbaatar', 'Europe/Kiev': 'Europe/Kyiv', 'America/Godthab': 'America/Nuuk',
    'Atlantic/Faeroe': 'Atlantic/Faroe', 'Pacific/Truk': 'Pacific/Chuuk', 'Pacific/Ponape': 'Pacific/Pohnpei',
    'Pacific/Enderbury': 'Pacific/Kanton', 'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
    'America/Catamarca': 'America/Argentina/Catamarca', 'America/Cordoba': 'America/Argentina/Cordoba',
    'America/Jujuy': 'America/Argentina/Jujuy', 'America/Mendoza': 'America/Argentina/Mendoza',
    'America/Indianapolis': 'America/Indiana/Indianapolis', 'America/Louisville': 'America/Kentucky/Louisville'
  };
  function currentName(tz) {
    const modern = RENAMED[tz];
    return modern && isZone(modern) ? modern : tz;
  }

  function allZones() {
    let list = [];
    try { list = Intl.supportedValuesOf('timeZone').map(currentName); } catch (e) { /* old browser */ }
    if (list.indexOf('UTC') === -1) list.unshift('UTC');
    return list.filter(function (tz, i) { return list.indexOf(tz) === i; });
  }

  function normalize(s) {
    return s.toLowerCase().replace(/[_/]+/g, ' ');
  }

  // Zones matching every word of the query, best first: city names that
  // start with the query, then cities containing it, then anything else
  // (region or full path). Empty query: no results.
  function search(zones, query, limit) {
    const q = normalize(String(query).trim());
    if (!q) return [];
    const words = q.split(/\s+/);
    const scored = [];
    zones.forEach(function (tz, i) {
      const full = normalize(tz);
      if (!words.every(function (w) { return full.indexOf(w) !== -1; })) return;
      const city = normalize(cityName(tz));
      const score = city.indexOf(q) === 0 ? 0 : city.indexOf(q) !== -1 ? 1 : 2;
      scored.push({ tz: tz, score: score, i: i });
    });
    scored.sort(function (a, b) { return a.score - b.score || a.i - b.i; });
    return scored.slice(0, limit || 8).map(function (x) { return x.tz; });
  }

  const EXTRA = ['America/New_York', 'Europe/London', 'Asia/Tokyo', 'Australia/Sydney', 'America/Los_Angeles'];
  const UTC_ALIASES = ['UTC', 'Etc/UTC', 'Etc/GMT', 'GMT', 'Etc/Universal', 'Etc/Zulu'];

  // The visitor's zone, UTC and two others.
  function defaults(localTz) {
    const out = [];
    const add = function (tz) { if (out.length < 4 && isZone(tz) && out.indexOf(tz) === -1) out.push(tz); };
    if (UTC_ALIASES.indexOf(localTz) === -1) add(currentName(localTz));
    add('UTC');
    EXTRA.forEach(add);
    return out;
  }

  // A stored list → valid, de-duplicated zones (at most 24), or null if
  // nothing usable is left.
  const MAX_ZONES = 24;
  function sanitize(list) {
    if (!Array.isArray(list)) return null;
    const out = [];
    list.forEach(function (tz) {
      if (!isZone(tz)) return;
      tz = currentName(tz);
      if (out.length < MAX_ZONES && out.indexOf(tz) === -1) out.push(tz);
    });
    return out.length ? out : null;
  }

  const api = { isZone: isZone, wall: wall, offsetMinutes: offsetMinutes, zonedToUtc: zonedToUtc,
                offsetLabel: offsetLabel, cityName: cityName, regionName: regionName, timeText: timeText,
                abbreviation: abbreviation, dayShift: dayShift, inputValue: inputValue,
                parseEpoch: parseEpoch, parseIso: parseIso, parseInstant: parseInstant, toIso: toIso,
                allZones: allZones, currentName: currentName, search: search, defaults: defaults, sanitize: sanitize,
                MAX_ZONES: MAX_ZONES, MS_THRESHOLD: MS_THRESHOLD, MAX_MS: MAX_MS, SAFE_MS: SAFE_MS,
                clampInstant: clampInstant };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Zones = api;
})(this);
