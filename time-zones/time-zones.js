// Time zones & epoch converter. The conversions are in zones.js; this file
// keeps one shared instant and draws it in every listed zone.
//
// The instant is a plain UTC millisecond count. Every row, the datetime
// input and the slider only ever turn a wall-clock reading into that number
// (Zones.zonedToUtc, which picks a side at DST gaps and overlaps) and back
// (Intl.DateTimeFormat), so the zones can never disagree with each other.
//
// "Live" follows the clock, once a second. Any edit freezes the instant
// there; Now (or N) goes back to live. The slider moves the instant up to
// 12 hours either way from where it was when it was last set some other way.
// Rows are redrawn in place, and a field that has focus is never rewritten
// under the visitor's cursor.
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const KEY = 'time-zones:zones';
  const STEP_MIN = 15;

  let localTz = 'UTC';
  try { localTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) {}
  localTz = Zones.isZone(localTz) ? Zones.currentName(localTz) : 'UTC';

  let zones = null;
  try { zones = Zones.sanitize(JSON.parse(localStorage.getItem(KEY))); } catch (e) {}
  if (!zones) zones = Zones.defaults(localTz);
  const ALL = Zones.allZones();

  const st = { instant: Date.now(), base: Date.now(), live: true };

  const whenInput = $('when');
  const nowBtn = $('now');
  const scrub = $('scrub');
  const scrubLabel = $('scrub-label');
  const list = $('zones');
  const addInput = $('add');
  const results = $('add-results');
  const status = $('status');

  $('local-name').textContent = Zones.cityName(localTz) + ' (your zone)';
  $('out-local-label').textContent = 'In ' + Zones.cityName(localTz);

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(zones)); } catch (e) {}
  }

  // ── Formatting ──────────────────────────────────────────────────────────
  const dateFmts = {};
  function dateText(ms, tz) {
    if (!dateFmts[tz]) dateFmts[tz] = new Intl.DateTimeFormat(undefined, { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric' });
    return dateFmts[tz].format(ms);
  }

  const rtf = typeof Intl.RelativeTimeFormat === 'function' ? new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }) : null;
  function relative(diff) {
    const a = Math.abs(diff);
    if (a < 45000) return 'right now';
    let n;
    let unit;
    if (a < 3600000) { n = Math.round(a / 60000); unit = 'minute'; }
    else if (a < 172800000) { n = Math.round(a / 360000) / 10; unit = 'hour'; }
    else if (a < 365 * 86400000) { n = Math.round(a / 86400000); unit = 'day'; }
    else { n = Math.round(a / (365.2425 * 86400000) * 10) / 10; unit = 'year'; }
    if (rtf) return rtf.format(diff < 0 ? -n : n, unit);
    return n + ' ' + unit + (n === 1 ? '' : 's') + (diff < 0 ? ' ago' : ' from now');
  }

  function setValue(input, value) {
    if (document.activeElement !== input && input.value !== value) input.value = value;
  }

  // ── Rows ────────────────────────────────────────────────────────────────
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function buildRows() {
    list.replaceChildren();
    zones.forEach(function (tz, i) {
      const city = Zones.cityName(tz);
      const li = el('li', 'zone' + (tz === localTz ? ' is-local' : ''));
      li.dataset.tz = tz;

      const name = el('div', 'zone-name');
      name.appendChild(el('strong', '', city));
      name.appendChild(el('span', 'zone-meta'));
      li.appendChild(name);

      const time = el('input');
      time.type = 'time';
      time.className = 'zone-time';
      time.setAttribute('aria-label', 'Time in ' + city);
      time.addEventListener('change', function () { editRow(tz, time); });
      time.addEventListener('blur', draw);
      li.appendChild(time);

      const date = el('div', 'zone-date');
      date.appendChild(el('span', 'zone-day'));
      date.appendChild(el('span', 'zone-shift'));
      li.appendChild(date);

      const remove = el('button', 'zone-remove', '\u00d7');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Remove ' + city);
      remove.addEventListener('click', function () { removeZone(i); });
      li.appendChild(remove);

      list.appendChild(li);
    });
    if (!zones.length) list.appendChild(el('li', 'zone-empty', 'No zones yet: add one below.'));
    draw();
  }

  function draw() {
    const t = st.instant;
    Array.prototype.forEach.call(list.querySelectorAll('.zone'), function (li) {
      const tz = li.dataset.tz;
      const off = Zones.offsetMinutes(t, tz);
      const abbr = Zones.abbreviation(t, tz);
      const region = Zones.regionName(tz);
      const meta = [region, Zones.offsetLabel(off), abbr, tz === localTz ? 'your zone' : '']
        .filter(Boolean).join(' · ');
      li.querySelector('.zone-meta').textContent = meta;
      setValue(li.querySelector('.zone-time'), Zones.timeText(t, tz));
      li.querySelector('.zone-day').textContent = dateText(t, tz);
      const shift = Zones.dayShift(t, tz, localTz);
      li.querySelector('.zone-shift').textContent = shift ? (shift > 0 ? '+' : '\u2212') + Math.abs(shift) + 'd' : '';
      li.querySelector('.zone-shift').title = shift ? Math.abs(shift) + ' day' + (Math.abs(shift) === 1 ? '' : 's') + (shift > 0 ? ' ahead of' : ' behind') + ' your date' : '';
    });
    setValue(whenInput, Zones.inputValue(t, localTz));
    nowBtn.setAttribute('aria-pressed', String(st.live));
    scrubLabel.textContent = st.live ? 'Live: following the clock' : 'Showing ' + relative(t - Date.now());
    if (!epochInput.value.trim()) showEpoch(t, null);
  }

  // ── Setting the instant ─────────────────────────────────────────────────
  // how: 'live' (the clock), 'scrub' (the slider: keeps its base), or
  // 'edit' (anything else the visitor typed or pressed).
  // Clamped short of the Date range's edge, where Intl would throw.
  function setInstant(ms, how) {
    ms = Zones.clampInstant(ms);
    st.instant = ms;
    st.live = how === 'live';
    if (how !== 'scrub') {
      st.base = ms;
      scrub.value = '0';
    }
    draw();
  }

  function goLive() {
    setInstant(Date.now(), 'live');
  }

  function editRow(tz, input) {
    const m = /^(\d{2}):(\d{2})/.exec(input.value);
    if (!m) { draw(); return; }
    const w = Zones.wall(st.instant, tz);
    const ms = Zones.zonedToUtc({ y: w.y, mo: w.mo, d: w.d, h: Number(m[1]), mi: Number(m[2]) }, tz);
    if (Number.isFinite(ms)) setInstant(ms, 'edit');
    // draw() leaves a focused field alone, and the field is still focused
    // here: show what was understood (02:30 on a spring-forward night is 03:30).
    input.value = Zones.timeText(st.instant, tz);
  }

  whenInput.addEventListener('change', function () {
    const r = Zones.parseIso(whenInput.value, localTz);
    if (r) setInstant(r.ms, 'edit');
    else draw();
    whenInput.value = Zones.inputValue(st.instant, localTz); // as in editRow()
  });
  // A field left half-edited (or never committed) shows the instant again.
  whenInput.addEventListener('blur', draw);
  nowBtn.addEventListener('click', goLive);
  scrub.addEventListener('input', function () {
    setInstant(st.base + Number(scrub.value) * 60000, 'scrub');
  });

  function nudge(min) {
    setInstant(st.instant + min * 60000, 'edit');
  }

  setInterval(function () {
    if (st.live) goLive();
    else scrubLabel.textContent = 'Showing ' + relative(st.instant - Date.now());
  }, 1000);

  // ── Adding and removing zones ───────────────────────────────────────────
  let matches = [];
  let active = -1;

  function showResults() {
    matches = Zones.search(ALL, addInput.value, 50).filter(function (tz) { return zones.indexOf(tz) === -1; }).slice(0, 8);
    active = matches.length ? 0 : -1;
    results.replaceChildren();
    matches.forEach(function (tz, i) {
      const li = el('li', 'result');
      li.id = 'result-' + i;
      li.setAttribute('role', 'option');
      li.appendChild(el('strong', '', Zones.cityName(tz)));
      li.appendChild(el('span', 'zone-meta', [Zones.regionName(tz), Zones.offsetLabel(Zones.offsetMinutes(st.instant, tz))].filter(Boolean).join(' · ')));
      // mousedown, so the pick happens before the input loses focus.
      li.addEventListener('mousedown', function (e) { e.preventDefault(); addZone(tz); });
      results.appendChild(li);
    });
    const open = matches.length > 0;
    results.hidden = !open;
    addInput.setAttribute('aria-expanded', String(open));
    if (!open && addInput.value.trim()) status.textContent = 'No matching zone.';
    else status.textContent = '';
    markActive();
  }

  function markActive() {
    Array.prototype.forEach.call(results.children, function (li, i) {
      li.setAttribute('aria-selected', String(i === active));
    });
    if (active >= 0) addInput.setAttribute('aria-activedescendant', 'result-' + active);
    else addInput.removeAttribute('aria-activedescendant');
  }

  function closeResults() {
    results.hidden = true;
    results.replaceChildren();
    matches = [];
    active = -1;
    addInput.setAttribute('aria-expanded', 'false');
    addInput.removeAttribute('aria-activedescendant');
  }

  function addZone(tz) {
    if (zones.length >= Zones.MAX_ZONES) {
      status.textContent = 'That’s the most zones the list can hold (' + Zones.MAX_ZONES + ').';
      return;
    }
    zones.push(tz);
    save();
    addInput.value = '';
    closeResults();
    buildRows();
    status.textContent = 'Added ' + Zones.cityName(tz) + '.';
  }

  function removeZone(i) {
    const tz = zones[i];
    zones.splice(i, 1);
    save();
    buildRows();
    status.textContent = 'Removed ' + Zones.cityName(tz) + '.';
    // Keep focus in the list: on the next row's remove button, or the add box.
    const buttons = list.querySelectorAll('.zone-remove');
    (buttons[Math.min(i, buttons.length - 1)] || addInput).focus();
  }

  addInput.addEventListener('input', showResults);
  addInput.addEventListener('blur', closeResults);
  addInput.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!matches.length) return;
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
      markActive();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (active >= 0) addZone(matches[active]);
    } else if (e.key === 'Escape') {
      addInput.value = '';
      closeResults();
    }
  });

  // ── Epoch box ───────────────────────────────────────────────────────────
  const epochInput = $('epoch');
  const epochKind = $('epoch-kind');
  const epochUse = $('epoch-use');
  const out = { s: $('out-s'), ms: $('out-ms'), iso: $('out-iso'), local: $('out-local'), rel: $('out-rel') };
  const localFmt = new Intl.DateTimeFormat(undefined, { timeZone: localTz, dateStyle: 'full', timeStyle: 'long' });
  let parsed = null;

  function showEpoch(ms, kind) {
    if (ms === null) {
      Object.keys(out).forEach(function (k) { out[k].textContent = '—'; });
      return;
    }
    const secs = ms / 1000;
    out.s.textContent = Number.isInteger(secs) ? String(secs) : secs.toFixed(3);
    out.ms.textContent = String(ms);
    out.iso.textContent = Zones.toIso(ms);
    out.local.textContent = localFmt.format(ms);
    out.rel.textContent = relative(ms - Date.now());
    if (kind === null) epochKind.textContent = 'Showing the moment above.';
  }

  const KINDS = { seconds: 'Read as Unix seconds.', milliseconds: 'Read as Unix milliseconds (12 digits or more).',
                  iso: 'Read as ISO 8601 with its offset.', local: 'Read as ISO 8601 in your zone (no offset given).' };

  epochInput.addEventListener('input', function () {
    const text = epochInput.value.trim();
    parsed = text ? Zones.parseInstant(text, localTz) : null;
    epochUse.disabled = !parsed;
    if (!text) { draw(); return; }
    if (!parsed) {
      epochKind.textContent = 'Not a Unix timestamp or an ISO 8601 date.';
      showEpoch(null);
      return;
    }
    epochKind.textContent = KINDS[parsed.kind];
    showEpoch(parsed.ms, parsed.kind);
  });
  epochUse.addEventListener('click', function () {
    if (parsed) setInstant(parsed.ms, 'edit');
  });

  // ── Keyboard ────────────────────────────────────────────────────────────
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest('input, select, textarea')) return;
    if (e.key === 'n' || e.key === 'N') goLive();
    else if (e.key === '[') nudge(-STEP_MIN);
    else if (e.key === ']') nudge(STEP_MIN);
    else if (e.key === '/') { e.preventDefault(); addInput.focus(); }
  });

  buildRows();
})();
