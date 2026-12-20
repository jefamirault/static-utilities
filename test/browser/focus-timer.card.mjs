// Card screenshot: the third focus session of a set, a few minutes in.
export default async function (t) {
  await t.ev(`(() => { const real = performance.now.bind(performance); window.__skew = 0; performance.now = () => real() + window.__skew; })()`);
  for (let i = 0; i < 4; i++) await t.ev(`document.getElementById('skip').click()`);
  await t.ev(`document.getElementById('primary').click()`);
  await t.ev(`window.__skew += 377000`);
  await t.sleep(400);
}
