// Card screenshot: five long passwords and a full entropy bar.
export default async function (t) {
  await t.ev(`(() => {
    const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); };
    set('count', '5');
    set('pw-length', '24');
  })()`);
}
