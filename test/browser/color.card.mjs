// Card screenshot: a teal, with its darkest shade as text on its lightest
// tint. The palette follows the picked color, so the teal is picked again
// before taking the tint (else it would be the darkest shade's tint).
const setTeal = `(() => { const el = document.getElementById('f-hex'); el.value = '#2a8c9d'; el.dispatchEvent(new Event('input')); el.blur(); })()`;

export default async function (t) {
  await t.ev(setTeal);
  await t.ev(`document.querySelector('#palette .swatch:nth-child(9)').click(); document.getElementById('use-fg').click()`);
  await t.ev(setTeal);
  await t.ev(`document.querySelector('#palette .swatch:nth-child(1)').click(); document.getElementById('use-bg').click()`);
  await t.ev(setTeal);
  await t.ev(`document.getElementById('status').textContent = ''`);
}
