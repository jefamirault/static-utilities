// Card screenshot: a fixed moment in five zones, seen from New York.
export default async function (t) {
  await t.send('Emulation.setTimezoneOverride', { timezoneId: 'America/New_York' });
  await t.go(t.url());
  await t.ev(`localStorage.setItem('time-zones:zones', JSON.stringify(['America/New_York', 'UTC', 'Europe/London', 'Asia/Kolkata', 'Asia/Tokyo']))`);
  await t.go(t.url());
  await t.ev(`(() => { const i = document.getElementById('when'); i.value = '2026-12-18T09:30'; i.dispatchEvent(new Event('change')); })()`);
}
