// QR Code Generator page. The encoder is qr.js (see its header for how a
// symbol is built); this file draws it and offers the downloads.
//
// - The code is redrawn on every keystroke: even the largest (version 10,
//   all eight masks scored) takes a few milliseconds.
// - The canvas holds the PNG at its download resolution (the chosen pixels
//   per module, with the standard 4-module quiet zone) and CSS shrinks it for
//   the page with image-rendering: pixelated, so the preview and the file
//   are the same pixels.
// - Downloads are made here as Blobs (canvas.toBlob for PNG, the SVG string
//   for SVG) and saved through a temporary <a download>; nothing is fetched.
// - The level and PNG size are remembered (qr-code:settings). The text is
//   not, since it may be a private link or a Wi-Fi password.
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const QUIET = 4;
  const HELP = {
    L: 'L: survives about 7% damage. Smallest code.',
    M: 'M: survives about 15% damage. A good default.',
    Q: 'Q: survives about 25% damage.',
    H: 'H: survives about 30% damage. For print that may get scuffed.'
  };

  const el = {
    text: $('text'),
    levels: document.querySelectorAll('[data-level]'),
    help: $('level-help'),
    info: $('info'),
    canvas: $('canvas'),
    size: $('png-size'),
    png: $('dl-png'),
    svg: $('dl-svg')
  };
  const ctx = el.canvas.getContext('2d');
  let level = 'M';
  let current = null;

  try {
    const s = JSON.parse(localStorage.getItem('qr-code:settings')) || {};
    if (window.QR.LEVELS.indexOf(s.level) >= 0) level = s.level;
    if (['4', '10', '20'].indexOf(String(s.scale)) >= 0) el.size.value = String(s.scale);
  } catch (e) {}

  function save() {
    try { localStorage.setItem('qr-code:settings', JSON.stringify({ level: level, scale: Number(el.size.value) })); } catch (e) {}
  }

  function setLevel(l) {
    level = l;
    el.levels.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.level === l)); });
    el.help.textContent = HELP[l];
  }

  function draw() {
    const text = el.text.value;
    current = null;
    if (text === '') {
      blank();
      el.info.textContent = 'Type something to make a code.';
      el.info.classList.remove('is-error');
      return enableDownloads();
    }
    try {
      current = window.QR.encode(text, { level: level });
    } catch (e) {
      if (!(e instanceof RangeError)) throw e;
      blank();
      el.info.textContent = 'Too long for this generator: ' + e.bytes + ' bytes, and level ' + level + ' holds ' + e.max + '. Shorten it' + (level === 'L' ? '.' : ' or pick a lower level.');
      el.info.classList.add('is-error');
      return enableDownloads();
    }
    const scale = Number(el.size.value);
    const full = (current.size + 2 * QUIET) * scale;
    el.canvas.width = el.canvas.height = full;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, full, full);
    ctx.fillStyle = '#000';
    current.modules.forEach(function (row, r) {
      row.forEach(function (dark, c) {
        if (dark) ctx.fillRect((c + QUIET) * scale, (r + QUIET) * scale, scale, scale);
      });
    });
    el.canvas.setAttribute('aria-label', 'QR code for: ' + text);
    el.info.classList.remove('is-error');
    el.info.textContent = 'Version ' + current.version + ' (' + current.size + '×' + current.size + '), level ' + level +
      ', mask ' + current.mask + ' · ' + current.bytes + ' of ' + window.QR.capacity(10, level) + ' bytes';
    // Each size option says what it would make for this code.
    Array.prototype.forEach.call(el.size.options, function (opt) {
      const px = (current.size + 2 * QUIET) * Number(opt.value);
      opt.textContent = opt.dataset.name + ' · ' + px + ' px';
    });
    enableDownloads();
  }

  function blank() {
    el.canvas.width = el.canvas.height = 290;
    ctx.clearRect(0, 0, 290, 290);
    el.canvas.setAttribute('aria-label', 'No QR code yet');
    Array.prototype.forEach.call(el.size.options, function (opt) { opt.textContent = opt.dataset.name; });
  }

  function enableDownloads() {
    el.png.disabled = el.svg.disabled = !current;
  }

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
  }

  el.png.addEventListener('click', function () {
    if (!current) return;
    el.canvas.toBlob(function (blob) { if (blob) download(blob, 'qr-code.png'); }, 'image/png');
  });
  el.svg.addEventListener('click', function () {
    if (!current) return;
    download(new Blob([window.QR.toSvg(current, QUIET)], { type: 'image/svg+xml' }), 'qr-code.svg');
  });
  el.levels.forEach(function (b) {
    b.addEventListener('click', function () {
      setLevel(b.dataset.level);
      save();
      draw();
    });
  });
  el.size.addEventListener('change', function () { save(); draw(); });
  el.text.addEventListener('input', draw);

  setLevel(level);
  draw();
})();
