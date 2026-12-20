// Card screenshot: a link and its code at level Q.
export default async function (t) {
  await t.ev(`(() => {
    const e = document.getElementById('text');
    e.value = 'https://example.com/menu?table=12';
    e.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-level="Q"]').click();
  })()`);
}
