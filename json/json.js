// JSON formatter & validator. Parsing and formatting are in jsontool.js
// (our own parser: exact error positions in every browser, and numbers and
// strings kept exactly as written).
//
// Big inputs: a 1 MB document parses and formats in tens of milliseconds,
// so it runs on the main thread, debounced longer as the text grows. What
// would freeze the page is laying out megabytes of text in the output box,
// so only the first DISPLAY_LIMIT characters are shown there; Copy and
// Download always use the whole result.
//
// Settings live in localStorage (json:indent, json:sort), and so does the
// text while it's under STORE_LIMIT (json:text).
(function () {
  const J = window.JsonTool;
  const $ = function (id) { return document.getElementById(id); };
  const DISPLAY_LIMIT = 200000;
  const STORE_LIMIT = 1000000;
  const KEY = { text: 'json:text', indent: 'json:indent', sort: 'json:sort' };

  const input = $('js-input');
  const indentGroup = $('js-indent');
  const indentButtons = Array.from(indentGroup.querySelectorAll('button'));
  const sortToggle = $('js-sort');
  const status = $('js-status');
  const gotoBtn = $('js-goto');
  const output = $('js-output');
  const truncated = $('js-truncated');
  const copyBtn = $('js-copy');
  const downloadBtn = $('js-download');

  function load(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* full or private mode */ }
  }

  let indent = load(KEY.indent) || '2';
  if (!indentButtons.some(function (b) { return b.dataset.indent === indent; })) indent = '2';
  sortToggle.checked = load(KEY.sort) === '1';
  input.value = load(KEY.text) || '';

  let result = '';     // the whole formatted text, for Copy and Download
  let error = null;    // the last parse error, for "Go to error"

  function indentValue() {
    return indent === 'tab' ? '\t' : indent === 'min' ? '' : Number(indent);
  }

  function run() {
    timer = 0;
    const text = input.value;
    const parsed = J.parse(text);
    error = null;
    result = '';
    clearTimeout(flashTimer);
    flashBase = null;
    status.className = 'js-status';
    if (parsed.empty) {
      status.textContent = 'Paste or type some JSON.';
    } else if (!parsed.ok) {
      error = parsed.error;
      status.classList.add('is-error');
      status.textContent = 'Line ' + error.line + ', column ' + error.column + ': ' + error.message;
    } else {
      result = J.format(parsed.tree, indentValue(), { sortKeys: sortToggle.checked });
      const info = J.summarize(parsed.tree);
      status.classList.add('is-ok');
      status.textContent = 'Valid JSON · ' + info.keys.toLocaleString() + (info.keys === 1 ? ' key' : ' keys') +
        ', depth ' + info.depth + ' · ' + J.formatBytes(J.byteSize(text)) + ' → ' + J.formatBytes(J.byteSize(result));
    }
    gotoBtn.hidden = !error;
    copyBtn.disabled = downloadBtn.disabled = !result;
    output.classList.toggle('is-empty', !result);
    if (result.length > DISPLAY_LIMIT) {
      output.textContent = result.slice(0, DISPLAY_LIMIT);
      truncated.hidden = false;
      truncated.textContent = 'Showing the first ' + DISPLAY_LIMIT.toLocaleString() + ' of ' +
        result.length.toLocaleString() + ' characters. Copy and Download include all of it.';
    } else {
      output.textContent = result;
      truncated.hidden = true;
    }
  }

  let timer = 0;
  function schedule() {
    clearTimeout(timer);
    const n = input.value.length;
    timer = setTimeout(run, n > 300000 ? 400 : n > 50000 ? 150 : 40);
  }

  let saveTimer = 0;
  input.addEventListener('input', function () {
    schedule();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      save(KEY.text, input.value.length <= STORE_LIMIT ? input.value : '');
    }, 500);
  });

  function drawIndent() {
    indentButtons.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.indent === indent)); });
  }
  indentButtons.forEach(function (b) {
    b.addEventListener('click', function () {
      indent = b.dataset.indent;
      save(KEY.indent, indent);
      drawIndent();
      run();
    });
  });
  drawIndent();

  sortToggle.addEventListener('change', function () {
    save(KEY.sort, sortToggle.checked ? '1' : '0');
    run();
  });

  // Select the character the parser stopped at (or the end), and scroll it
  // into view: focusing after setSelectionRange makes the browser scroll.
  gotoBtn.addEventListener('click', function () {
    if (!error) return;
    const at = error.offset;
    input.focus();
    input.setSelectionRange(at, Math.min(at + 1, input.value.length));
  });

  // Replace the text through the editing commands where the browser has them,
  // so Ctrl+Z can bring the original back.
  function replaceInput(text) {
    input.focus();
    input.select();
    let done = false;
    try { done = document.execCommand('insertText', false, text); } catch (e) { done = false; }
    if (!done || input.value !== text) input.value = text;
    input.setSelectionRange(0, 0);
    input.scrollTop = 0;
    input.dispatchEvent(new Event('input'));
  }

  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      run();
      if (result) replaceInput(result);
    }
  });

  $('js-sample').addEventListener('click', function () {
    replaceInput('{"name":"Ada Lovelace","born":1815,"languages":["English","French"],' +
      '"notes":{"computing":true,"firstProgram":"Bernoulli numbers","id":12345678901234567890},' +
      '"ratio":1.50,"spouse":null}');
  });

  // A short message in the status line, then back to what it said. A second
  // flash restarts the clock and still goes back to the real status, not to
  // the first flash.
  let flashTimer = 0;
  let flashBase = null;
  function flash(text) {
    if (flashBase === null) flashBase = { text: status.textContent, cls: status.className };
    clearTimeout(flashTimer);
    status.textContent = text;
    flashTimer = setTimeout(function () {
      if (status.textContent === text) { status.textContent = flashBase.text; status.className = flashBase.cls; }
      flashBase = null;
    }, 1500);
  }

  // The async Clipboard API needs a secure context and permission; the old
  // execCommand('copy') on a hidden textarea is the fallback.
  copyBtn.addEventListener('click', function () {
    if (!result) return;
    const text = result;
    function fallback() {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.className = 'visually-hidden';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      flash(ok ? 'Copied.' : 'Couldn’t copy: select the output and copy it yourself.');
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { flash('Copied.'); }, fallback);
    } else {
      fallback();
    }
  });

  downloadBtn.addEventListener('click', function () {
    if (!result) return;
    const url = URL.createObjectURL(new Blob([result + '\n'], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = indent === 'min' ? 'data.min.json' : 'data.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
  });

  run();
})();
