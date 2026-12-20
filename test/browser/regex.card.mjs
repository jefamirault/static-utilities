// Card screenshot: the built-in example (a date pattern with named groups)
// with the d flag on, so the table shows where each group matched.
export default async function (t) {
  await t.ev(`document.querySelector('[data-flag="d"]').click()`);
  await t.ev(`(() => { const el = document.getElementById('rx-text'); el.style.height = '0'; el.style.height = (el.scrollHeight + 4) + 'px'; })()`);
  await t.sleep(400);
}
