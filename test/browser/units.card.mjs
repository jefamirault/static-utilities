// Card screenshot: decimal vs binary terabytes, the table filled in.
export default async function (t) {
  await t.click('#cats [data-cat="data"]');
  await t.ev(`(() => { const a = document.getElementById('unit-a'); a.value = 'TB'; a.dispatchEvent(new Event('change')); const i = document.getElementById('val-a'); i.value = '2'; i.dispatchEvent(new Event('input')); })()`);
}
