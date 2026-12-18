// Card screenshot: a three-way split that doesn't divide evenly.
export default async function (t) {
  await t.ev(`(() => {
    const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input')); };
    set('bill', '84.37');
    set('tax', '6.12');
    set('people', '3');
  })()`);
  await t.click('#presets [data-pct="20"]');
}
