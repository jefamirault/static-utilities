// Card screenshot: a teal, with its darkest shade as text on its lightest tint.
export default async function (t) {
  await t.ev(`(() => { const el = document.getElementById('f-hex'); el.value = '#2a8c9d'; el.dispatchEvent(new Event('input')); el.blur(); })()`);
  await t.ev(`document.querySelector('#palette .swatch:nth-child(9)').click(); document.getElementById('use-fg').click()`);
  await t.ev(`document.querySelector('#palette .swatch:nth-child(1)').click(); document.getElementById('use-bg').click()`);
  await t.ev(`(() => { const el = document.getElementById('f-hex'); el.value = '#2a8c9d'; el.dispatchEvent(new Event('input')); el.blur(); })()`);
  await t.ev(`document.getElementById('status').textContent = ''`);
}
