// Card screenshot: running at 96 BPM in 3/4 with eighths, caught on a beat.
export default async function (t) {
  await t.ev(`(() => {
    const b = document.getElementById('beats-per-bar'); b.value = '3'; b.dispatchEvent(new Event('change'));
    const i = document.getElementById('bpm'); i.value = '96'; i.dispatchEvent(new Event('change'));
    document.querySelector('[data-subdiv="eighths"]').click();
    document.getElementById('primary').click();
  })()`);
  // Wait until beat 2 is lit (not a subdivision), then freeze the lights there.
  for (let i = 0; i < 200; i++) {
    const ok = await t.ev(`!!document.querySelector('#beats li:nth-child(2).is-on:not(.is-sub)')`);
    if (ok) break;
    await t.sleep(10);
  }
  await t.ev(`(() => { const id = requestAnimationFrame(() => {}); for (let k = 0; k <= id; k++) cancelAnimationFrame(k); })()`);
}
