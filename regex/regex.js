// Regex tester. Every evaluation runs in a Web Worker (regex-worker.js),
// because a pattern like (a+)+$ can backtrack for minutes and a regex can't
// be interrupted on the main thread. If the worker hasn't answered within
// TIMEOUT ms, it is terminated, the page says so, and a fresh worker takes
// the next job.
//
// One job is in flight at a time. Edits made meanwhile replace a single
// pending job, which is sent as soon as the current one finishes (its stale
// result isn't drawn), so fast typing never queues up work.
//
// Highlights are built from text nodes and <mark> elements, never HTML.
// Pattern, flags, text and replacement are kept in localStorage
// (regex:state).
(function () {
  const R = window.RegexLib;
  const $ = function (id) { return document.getElementById(id); };
  const TIMEOUT = 500;
  const KEY = 'regex:state';

  const patternInput = $('rx-pattern');
  const flagButtons = Array.from(document.querySelectorAll('.rx-flags .chip'));
  const flagsText = $('rx-flags-text');
  const textInput = $('rx-text');
  const replaceInput = $('rx-replace');
  const status = $('rx-status');
  const highlight = $('rx-highlight');
  const tableWrap = $('rx-table-wrap');
  const rows = $('rx-rows');
  const replaced = $('rx-replaced');

  const DEFAULTS = {
    pattern: '(?<year>\\d{4})-(?<month>\\d{2})-(\\d{2})',
    flags: 'g',
    text: 'Launch on 2025-03-14, review on 2025-04-01.\nNo date on this line.\nDeadline: 2026-12-31',
    replacement: '$<month>/$3/$<year>'
  };

  let state = Object.assign({}, DEFAULTS);
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved && typeof saved === 'object') {
      ['pattern', 'flags', 'text', 'replacement'].forEach(function (k) {
        if (typeof saved[k] === 'string') state[k] = saved[k];
      });
    }
  } catch (e) { /* no storage, or junk in it: start from the defaults */ }
  state.flags = R.normalizeFlags(state.flags);

  patternInput.value = state.pattern;
  textInput.value = state.text;
  replaceInput.value = state.replacement;

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* full or private mode */ }
  }

  function drawFlags() {
    flagButtons.forEach(function (b) {
      b.setAttribute('aria-pressed', String(state.flags.indexOf(b.dataset.flag) !== -1));
    });
    flagsText.textContent = state.flags;
  }

  // ── Worker ──────────────────────────────────────────────────────────────

  let worker = null;
  let inflight = null;
  let pending = null;
  let timer = 0;
  let seq = 0;

  function spawn() {
    worker = new Worker('regex-worker.js');
    worker.onmessage = onResult;
    worker.onerror = function (e) {
      e.preventDefault();
      clearTimeout(timer);
      worker.terminate();
      inflight = null;
      spawn();
      // An edit made meanwhile still runs; otherwise say what happened.
      if (!next()) showProblem('The regex worker failed: ' + (e.message || 'unknown error'));
    };
  }

  function send(job) {
    inflight = job;
    worker.postMessage(job);
    timer = setTimeout(onTimeout, TIMEOUT);
  }

  // Send the waiting job, if any. An empty pattern isn't worth a trip to
  // the worker: it just clears the results.
  function next() {
    if (!pending) return false;
    const job = pending;
    pending = null;
    if (job.pattern) send(job);
    else clearResults('Type a pattern to see its matches.', '');
    return true;
  }

  function onResult(e) {
    if (!inflight || e.data.id !== inflight.id) return;
    clearTimeout(timer);
    const job = inflight;
    inflight = null;
    if (next()) return; // a newer job is waiting: skip drawing this one
    draw(job, e.data);
  }

  function onTimeout() {
    worker.terminate();
    spawn();
    inflight = null;
    if (next()) return;
    showProblem('Took too long (over ' + TIMEOUT / 1000 + ' s): catastrophic backtracking? Try a pattern with less nesting, like a+$ instead of (a+)+$.');
  }

  function submit() {
    const job = { id: ++seq, pattern: state.pattern, flags: state.flags, text: state.text, replacement: state.replacement };
    if (!state.pattern) {
      // Nothing to run: an empty pattern would "match" between every character.
      pending = null;
      if (!inflight) clearResults('Type a pattern to see its matches.', '');
      else pending = job;
      return;
    }
    if (inflight) pending = job;
    else send(job);
  }

  // ── Drawing ─────────────────────────────────────────────────────────────

  function setStatus(text, kind) {
    status.textContent = text;
    status.className = 'rx-status' + (kind ? ' is-' + kind : '');
  }

  function clearResults(message, kind) {
    setStatus(message, kind);
    highlight.textContent = state.text;
    rows.replaceChildren();
    tableWrap.hidden = true;
    replaced.textContent = state.text;
  }

  function showProblem(message) {
    clearResults(message, 'error');
  }

  function span(cls, text) {
    const s = document.createElement('span');
    s.className = cls;
    s.textContent = text;
    return s;
  }

  function draw(job, result) {
    if (!job.pattern) return clearResults('Type a pattern to see its matches.', '');
    if (!result.ok) return showProblem(result.error);

    const n = result.matches.length;
    setStatus(R.summary(result), n ? 'ok' : '');

    // Highlights: alternate two colours so neighbouring matches stay apart.
    const frag = document.createDocumentFragment();
    R.segments(job.text, result.matches).forEach(function (seg) {
      if (seg.match === null) {
        frag.appendChild(document.createTextNode(seg.text));
      } else {
        const mark = document.createElement('mark');
        mark.className = 'm' + (seg.match % 2) + (seg.text ? '' : ' is-empty');
        mark.textContent = seg.text;
        mark.title = 'Match ' + (seg.match + 1);
        frag.appendChild(mark);
      }
    });
    highlight.replaceChildren(frag);

    rows.replaceChildren();
    result.matches.forEach(function (m, k) {
      const tr = document.createElement('tr');
      const td = function (child) { const c = document.createElement('td'); c.appendChild(child); tr.appendChild(c); return c; };
      td(document.createTextNode(String(k + 1)));
      td(document.createTextNode(m.index + (m.end !== m.index ? '–' + m.end : '')));
      td(m.text ? span('rx-val', m.text) : span('muted', '(empty)'));
      const groups = document.createElement('div');
      groups.className = 'rx-groups';
      m.groups.forEach(function (g) {
        groups.appendChild(groupRow(g.name ? g.n + ' ' + g.name : String(g.n), g));
      });
      if (!groups.childNodes.length) groups.appendChild(span('muted', '—'));
      td(groups);
      rows.appendChild(tr);
    });
    tableWrap.hidden = n === 0;

    replaced.textContent = typeof result.replaced === 'string' ? result.replaced : job.text;
  }

  function groupRow(label, g) {
    const row = document.createElement('div');
    row.appendChild(span('rx-group-name', label + ':'));
    row.appendChild(document.createTextNode(' '));
    if (g.value === null) row.appendChild(span('muted', 'not matched'));
    else if (g.value === '') row.appendChild(span('muted', '(empty)'));
    else row.appendChild(span('rx-val', g.value));
    if (g.start !== undefined) row.appendChild(span('muted rx-pos', ' @' + g.start + '–' + g.end));
    return row;
  }

  // ── Wiring ──────────────────────────────────────────────────────────────

  let debounce = 0;
  function changed() {
    state.pattern = patternInput.value;
    state.text = textInput.value;
    state.replacement = replaceInput.value;
    save();
    clearTimeout(debounce);
    debounce = setTimeout(submit, 60);
  }

  [patternInput, textInput, replaceInput].forEach(function (el) { el.addEventListener('input', changed); });
  flagButtons.forEach(function (b) {
    b.addEventListener('click', function () {
      const f = b.dataset.flag;
      state.flags = R.normalizeFlags(state.flags.indexOf(f) === -1 ? state.flags + f : state.flags.replace(f, ''));
      drawFlags();
      changed();
    });
  });

  drawFlags();
  spawn();
  submit();
})();
