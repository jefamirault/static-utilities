// Password Generator page. The rules, the random draws and the entropy math
// live in passgen.js (see its header); this file wires them to the page.
//
// - Every option change makes a fresh batch at once, so what's on screen
//   always matches the options and the entropy shown.
// - The options are remembered (passwords:settings); the passwords never are.
// - Copy uses navigator.clipboard. Where that's refused (an old browser, a
//   page not served over HTTPS), the text is selected instead and the status
//   line says to press Ctrl+C / Cmd+C.
(function () {
  const G = window.PassGen;
  const WORDS = window.EFF_SHORT_WORDLIST;
  const $ = function (id) { return document.getElementById(id); };
  const KEY = 'passwords:settings';

  const el = {
    modes: { password: $('mode-password'), passphrase: $('mode-passphrase') },
    optsPassword: $('opts-password'),
    optsPassphrase: $('opts-passphrase'),
    form: $('options'),
    length: $('pw-length'),
    lengthOut: $('pw-length-out'),
    lower: $('pw-lower'),
    upper: $('pw-upper'),
    digits: $('pw-digits'),
    symbols: $('pw-symbols'),
    similar: $('pw-similar'),
    words: $('pp-words'),
    wordsOut: $('pp-words-out'),
    sep: $('pp-sep'),
    cap: $('pp-cap'),
    num: $('pp-num'),
    count: $('count'),
    entropy: $('entropy'),
    bar: $('meter-bar'),
    strength: $('strength'),
    results: $('results'),
    status: $('status')
  };
  const CLASS_BOXES = ['lower', 'upper', 'digits', 'symbols'];
  let mode = 'password';

  // ── Settings ──────────────────────────────────────────────────────────────
  function read() {
    return {
      mode: mode,
      count: Number(el.count.value),
      password: {
        length: Number(el.length.value),
        lower: el.lower.checked,
        upper: el.upper.checked,
        digits: el.digits.checked,
        symbols: el.symbols.checked,
        avoidLookAlikes: el.similar.checked
      },
      passphrase: {
        words: Number(el.words.value),
        separator: el.sep.value,
        capitalize: el.cap.checked,
        number: el.num.checked
      }
    };
  }

  function apply(s) {
    const pw = G.passwordOptions(s.password);
    const pp = G.passphraseOptions(s.passphrase);
    el.length.value = pw.length;
    CLASS_BOXES.forEach(function (name) { el[name].checked = pw[name]; });
    el.similar.checked = pw.avoidLookAlikes;
    el.words.value = pp.words;
    el.sep.value = pp.separator;
    el.cap.checked = pp.capitalize;
    el.num.checked = pp.number;
    if ([1, 3, 5, 10].indexOf(s.count) >= 0) el.count.value = String(s.count);
    setMode(s.mode === 'passphrase' ? 'passphrase' : 'password');
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(read())); } catch (e) {}
  }

  function setMode(name) {
    mode = name;
    Object.keys(el.modes).forEach(function (k) { el.modes[k].setAttribute('aria-pressed', String(k === name)); });
    el.optsPassword.hidden = name !== 'password';
    el.optsPassphrase.hidden = name !== 'passphrase';
  }

  // ── Generating ────────────────────────────────────────────────────────────
  function generate() {
    const s = read();
    el.lengthOut.textContent = s.password.length;
    el.wordsOut.textContent = s.passphrase.words;
    // A fallback (saved settings with no class, say): lower case.
    if (!CLASS_BOXES.some(function (name) { return el[name].checked; })) el.lower.checked = s.password.lower = true;

    const bits = mode === 'password' ? G.passwordEntropy(s.password) : G.passphraseEntropy(s.passphrase, WORDS.length);
    const rating = G.strength(bits);
    el.entropy.textContent = '';
    const strong = document.createElement('strong');
    strong.textContent = rating;
    el.entropy.append('≈ ' + bits.toFixed(1) + ' bits of entropy, ', strong);
    el.strength.dataset.rating = rating.replace(' ', '-');
    el.bar.style.width = Math.min(100, bits / 128 * 100) + '%';

    el.results.replaceChildren();
    for (let i = 0; i < s.count; i++) {
      const value = mode === 'password' ? G.password(s.password) : G.passphrase(s.passphrase, WORDS);
      el.results.appendChild(row(value, i));
    }
    el.status.textContent = '';
    save();
  }

  function row(value, i) {
    const li = document.createElement('li');
    const code = document.createElement('code');
    code.className = 'output';
    code.textContent = value;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip copy';
    btn.textContent = 'Copy';
    btn.setAttribute('aria-label', 'Copy ' + (mode === 'password' ? 'password' : 'passphrase') + ' ' + (i + 1));
    btn.addEventListener('click', function () { copy(code, btn); });
    li.append(code, btn);
    return li;
  }

  // ── Copying ───────────────────────────────────────────────────────────────
  function copy(code, btn) {
    const text = code.textContent;
    const done = function () {
      el.results.querySelectorAll('.copy').forEach(function (b) { b.textContent = 'Copy'; });
      btn.textContent = 'Copied';
      el.status.textContent = 'Copied to the clipboard.';
    };
    const fallback = function () {
      const range = document.createRange();
      range.selectNodeContents(code);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      el.status.textContent = 'Couldn’t copy automatically: it’s selected, press Ctrl+C (Cmd+C on a Mac).';
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, fallback);
      } else {
        fallback();
      }
    } catch (e) {
      fallback();
    }
  }

  // ── Wiring ────────────────────────────────────────────────────────────────
  Object.keys(el.modes).forEach(function (k) {
    el.modes[k].addEventListener('click', function () {
      setMode(k);
      generate();
    });
  });
  el.form.addEventListener('submit', function (e) {
    e.preventDefault();
    generate();
  });
  // Unticking the only class left would leave nothing to draw from: tick it
  // straight back, so the box clicked is the one that stays on.
  el.form.addEventListener('input', function (e) {
    if (CLASS_BOXES.some(function (name) { return el[name] === e.target; }) &&
        !CLASS_BOXES.some(function (name) { return el[name].checked; })) {
      e.target.checked = true;
    }
    generate();
  });

  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.target.closest('input, select, textarea')) return;
    const key = e.key.toLowerCase();
    if (key === 'g') {
      generate();
    } else if (key === 'c') {
      const first = el.results.querySelector('.copy');
      if (first) first.click();
    } else if (key === 'p') {
      setMode(mode === 'password' ? 'passphrase' : 'password');
      generate();
    }
  });

  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
  if (saved && typeof saved === 'object') apply(saved);
  generate();
})();
