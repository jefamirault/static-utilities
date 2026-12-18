// Card screenshot: the stopwatch stopped after four uneven laps.
export default async function (t) {
  await t.ev(`document.getElementById('sw-primary').click()`);
  for (let k = 0; k < 4; k++) {
    await t.sleep(900 + k * 230);
    await t.ev(`document.getElementById('sw-secondary').click()`);
  }
  await t.sleep(700);
  await t.ev(`document.getElementById('sw-primary').click()`);
}
