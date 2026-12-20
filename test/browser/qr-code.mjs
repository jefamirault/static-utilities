// Click-through for qr-code/. Run: node dev/browser-test.mjs qr-code
// The encoder's correctness is proven in test/qr-code.test.js (an
// independent decoder); here we check the page draws exactly those modules
// and that the downloads hold them.
const $ = (id) => `document.getElementById('${id}')`;
const type = (t, s) => t.ev(`(() => { const e = ${$('text')}; e.value = ${JSON.stringify(s)}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);

// Sample the canvas at each module's centre and compare with the encoder.
const canvasMatches = `(() => {
  const c = document.getElementById('canvas');
  const qr = QR.encode(document.getElementById('text').value, { level: document.querySelector('[data-level][aria-pressed="true"]').dataset.level });
  const scale = c.width / (qr.size + 8);
  if (!Number.isInteger(scale)) return 'scale ' + scale;
  const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  const dark = (x, y) => px[(y * c.width + x) * 4] < 128;
  for (let r = -4; r < qr.size + 4; r++) for (let col = -4; col < qr.size + 4; col++) {
    const want = r >= 0 && col >= 0 && r < qr.size && col < qr.size && qr.modules[r][col];
    const x = Math.floor((col + 4 + 0.5) * scale), y = Math.floor((r + 4 + 0.5) * scale);
    if (dark(x, y) !== want) return 'mismatch at ' + r + ',' + col;
  }
  return 'ok v' + qr.version;
})()`;

// dev/cdp.mjs's fitsWidth() compares with window.innerWidth, which mobile
// emulation widens to fit overflowing content; compare with the width asked
// for instead.
const fits = async (t, w) => (await t.ev('document.documentElement.scrollWidth')) <= w;

export default async function (t) {
  await t.go(t.url());
  await t.ev('localStorage.clear()');
  await t.go(t.url());

  t.check('empty: asks for text, downloads off', (await t.ev(`${$('info')}.textContent`)).includes('Type something') && await t.ev(`${$('dl-png')}.disabled && ${$('dl-svg')}.disabled`));

  await t.ev(`${$('text')}.focus()`);
  for (const k of 'https://x.io') await t.key(k);
  t.check('typing draws a code', await t.ev(`!${$('dl-png')}.disabled`) && (await t.ev(`${$('info')}.textContent`)).startsWith('Version 1 (21×21), level M'), await t.ev(`${$('info')}.textContent`));
  t.check('canvas = encoder modules (v1, M)', await t.ev(canvasMatches) === 'ok v1', await t.ev(canvasMatches));

  await type(t, 'Grüße aus dem Café ☕ — '.repeat(3));
  await t.click('[data-level="H"]');
  t.check('level H, UTF-8 text: canvas matches', (await t.ev(canvasMatches)).startsWith('ok v'), await t.ev(canvasMatches));
  t.check('H help shown', (await t.ev(`${$('level-help')}.textContent`)).includes('30%'));
  await type(t, 'z'.repeat(271));
  await t.click('[data-level="L"]');
  t.check('271 bytes at L: version 10', await t.ev(canvasMatches) === 'ok v10');
  await t.ev(`(() => { const s = ${$('png-size')}; s.value = '20'; s.dispatchEvent(new Event('change')); })()`);
  t.check('PNG size large: 1300 px, still matches', await t.ev(`${$('canvas')}.width`) === 1300 && await t.ev(canvasMatches) === 'ok v10');
  t.check('size options show the pixels', await t.ev(`[...${$('png-size')}.options].map((o) => o.textContent).join('|')`) === 'small · 260 px|medium · 650 px|large · 1300 px');

  await t.click('[data-level="M"]');
  t.check('too long at M: explained, downloads off', (await t.ev(`${$('info')}.textContent`)).includes('213') && await t.ev(`${$('info')}.classList.contains('is-error') && ${$('dl-png')}.disabled`));

  // ── Downloads, captured instead of saved
  await type(t, 'https://example.com/download-check');
  await t.ev(`(() => {
    window.__dl = [];
    URL.createObjectURL = (blob) => { window.__blob = blob; return 'blob:fake'; };
    HTMLAnchorElement.prototype.click = function () { window.__dl.push(this.download); };
  })()`);
  await t.click('#dl-svg');
  const svg = await t.ev(`window.__blob.text()`);
  t.check('SVG download: name, type, content', await t.ev(`window.__dl.join() === 'qr-code.svg' && window.__blob.type === 'image/svg+xml'`) && svg === await t.ev(`QR.toSvg(QR.encode('https://example.com/download-check', { level: 'M' }), 4)`));
  await t.click('#dl-png');
  await t.sleep(300);
  t.check('PNG download: name and type', await t.ev(`window.__dl[1] === 'qr-code.png' && window.__blob.type === 'image/png' && window.__blob.size > 500`));
  const pngMatches = await t.ev(`(async () => {
    const bmp = await createImageBitmap(window.__blob);
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
    const a = g.getImageData(0, 0, c.width, c.height).data;
    const b = document.getElementById('canvas').getContext('2d').getImageData(0, 0, c.width, c.height).data;
    return bmp.width === document.getElementById('canvas').width && a.every((v, i) => v === b[i]);
  })()`);
  t.check('PNG file has the same pixels as the preview', pngMatches);

  // ── Settings persist, the text doesn't
  await t.go(t.url());
  t.check('level and size remembered, text not', await t.ev(`document.querySelector('[data-level="M"]').getAttribute('aria-pressed') === 'true' && ${$('png-size')}.value === '20' && ${$('text')}.value === ''`));
  t.check('nothing typed is stored', await t.ev(`!JSON.stringify(localStorage).includes('example.com')`));

  // ── Shared pieces and narrow screens
  t.check('home link set from site.js', await t.ev(`document.querySelector('a[data-home]').getAttribute('href')`) !== '/');
  for (const w of [320, 390]) {
    await t.viewport(w, 800, { mobile: true });
    await t.go(t.url());
    await type(t, 'z'.repeat(200));
    t.check(`fits ${w}px`, await fits(t, w));
    const box = await t.ev(`(() => { const r = document.getElementById('canvas').getBoundingClientRect(); return [r.width, r.height]; })()`);
    t.check(`canvas stays square at ${w}px`, Math.abs(box[0] - box[1]) < 0.5, box.join('×'));
  }
}
