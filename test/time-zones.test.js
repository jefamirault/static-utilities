// Run with: node --test test/*.test.js   (Node ships full ICU, so real zone data)
const test = require('node:test');
const assert = require('node:assert/strict');
const Z = require('../time-zones/zones.js');

const at = (iso) => Date.parse(iso);

test('offsets follow DST', () => {
  assert.equal(Z.offsetMinutes(at('2026-01-15T12:00:00Z'), 'America/New_York'), -300);
  assert.equal(Z.offsetMinutes(at('2026-07-15T12:00:00Z'), 'America/New_York'), -240);
  assert.equal(Z.offsetMinutes(at('2026-07-15T12:00:00Z'), 'Europe/London'), 60);
  assert.equal(Z.offsetMinutes(at('2026-01-15T12:00:00Z'), 'Europe/London'), 0);
  assert.equal(Z.offsetMinutes(at('2026-01-15T12:00:00Z'), 'Asia/Kathmandu'), 345);
  assert.equal(Z.offsetMinutes(at('2026-01-15T12:00:00Z'), 'Australia/Lord_Howe'), 660); // +11 in its summer
  assert.equal(Z.offsetMinutes(at('2026-07-15T12:00:00Z'), 'Australia/Lord_Howe'), 630); // half-hour DST
  assert.equal(Z.offsetMinutes(at('2026-07-15T12:00:00Z'), 'UTC'), 0);
});

test('the exact instant of a DST change (US spring forward 2026-03-08)', () => {
  const change = at('2026-03-08T07:00:00Z'); // 02:00 EST → 03:00 EDT
  assert.equal(Z.offsetMinutes(change - 1000, 'America/New_York'), -300);
  assert.equal(Z.offsetMinutes(change, 'America/New_York'), -240);
  assert.equal(Z.timeText(change - 60000, 'America/New_York'), '01:59');
  assert.equal(Z.timeText(change, 'America/New_York'), '03:00');
});

test('wall time → instant, ordinary and across DST', () => {
  assert.equal(Z.zonedToUtc({ y: 2026, mo: 12, d: 18, h: 9, mi: 30 }, 'America/New_York'), at('2026-12-18T14:30:00Z'));
  assert.equal(Z.zonedToUtc({ y: 2026, mo: 6, d: 1, h: 9, mi: 30 }, 'America/New_York'), at('2026-06-01T13:30:00Z'));
  assert.equal(Z.zonedToUtc({ y: 2026, mo: 6, d: 1, h: 0, mi: 0 }, 'Asia/Kolkata'), at('2026-05-31T18:30:00Z'));
  // 02:30 doesn't exist on spring-forward night: read as 03:30 EDT.
  assert.equal(Z.zonedToUtc({ y: 2026, mo: 3, d: 8, h: 2, mi: 30 }, 'America/New_York'), at('2026-03-08T07:30:00Z'));
  // 01:30 happens twice on fall-back night (2026-11-01): the first one, EDT.
  assert.equal(Z.zonedToUtc({ y: 2026, mo: 11, d: 1, h: 1, mi: 30 }, 'America/New_York'), at('2026-11-01T05:30:00Z'));
  // Europe changes at 01:00 UTC on the last Sunday of March / October.
  assert.equal(Z.zonedToUtc({ y: 2026, mo: 3, d: 29, h: 2, mi: 30 }, 'Europe/Berlin'), at('2026-03-29T01:30:00Z'));
  assert.equal(Z.zonedToUtc({ y: 2026, mo: 10, d: 25, h: 2, mi: 30 }, 'Europe/Berlin'), at('2026-10-25T00:30:00Z'));
  // Southern hemisphere: Sydney leaves DST on 2026-04-05 at 03:00 → 02:00.
  assert.equal(Z.zonedToUtc({ y: 2026, mo: 4, d: 5, h: 2, mi: 30 }, 'Australia/Sydney'), at('2026-04-04T15:30:00Z'));
});

test('wall ⇄ instant round-trips every 37 minutes through a year', () => {
  for (const tz of ['America/New_York', 'Europe/London', 'Australia/Lord_Howe', 'Asia/Kathmandu', 'America/St_Johns']) {
    for (let t = at('2026-01-01T00:00:00Z'); t < at('2027-01-01T00:00:00Z'); t += 37 * 60000) {
      assert.equal(Z.zonedToUtc(Z.wall(t, tz), tz) <= t, true);
      // Only fall-back hours are ambiguous; everything else must round-trip exactly.
      const back = Z.zonedToUtc(Z.wall(t, tz), tz);
      if (back !== t) assert.equal(Z.offsetMinutes(back, tz) - Z.offsetMinutes(t, tz) > 0, true, `${tz} ${new Date(t).toISOString()}`);
    }
  }
});

test('labels', () => {
  assert.equal(Z.offsetLabel(0), 'UTC+0');
  assert.equal(Z.offsetLabel(60), 'UTC+1');
  assert.equal(Z.offsetLabel(-300), 'UTC\u22125');
  assert.equal(Z.offsetLabel(330), 'UTC+5:30');
  assert.equal(Z.offsetLabel(-210), 'UTC\u22123:30');
  assert.equal(Z.cityName('America/Argentina/Buenos_Aires'), 'Buenos Aires');
  assert.equal(Z.regionName('America/Argentina/Buenos_Aires'), 'America / Argentina');
  assert.equal(Z.cityName('UTC'), 'UTC');
  assert.equal(Z.regionName('UTC'), '');
  assert.equal(Z.abbreviation(at('2026-01-15T12:00:00Z'), 'America/New_York'), 'EST');
  assert.equal(Z.abbreviation(at('2026-07-15T12:00:00Z'), 'America/New_York'), 'EDT');
  assert.equal(Z.abbreviation(at('2026-07-15T12:00:00Z'), 'Asia/Kathmandu'), null);
});

test('day shift against a reference zone', () => {
  const t = at('2026-12-18T23:30:00Z');
  assert.equal(Z.dayShift(t, 'Asia/Tokyo', 'UTC'), 1);
  assert.equal(Z.dayShift(t, 'UTC', 'Asia/Tokyo'), -1);
  assert.equal(Z.dayShift(t, 'America/New_York', 'UTC'), 0);
  assert.equal(Z.dayShift(at('2026-12-31T23:30:00Z'), 'Pacific/Kiritimati', 'UTC'), 1); // across a year
});

test('datetime-local value', () => {
  assert.equal(Z.inputValue(at('2026-12-18T14:05:59Z'), 'UTC'), '2026-12-18T14:05');
  assert.equal(Z.inputValue(at('2026-12-18T14:05:00Z'), 'Asia/Kolkata'), '2026-12-18T19:35');
});

test('epoch: seconds vs milliseconds detection', () => {
  assert.deepEqual(Z.parseEpoch('1766066400'), { ms: 1766066400000, kind: 'seconds' });
  assert.deepEqual(Z.parseEpoch('1766066400000'), { ms: 1766066400000, kind: 'milliseconds' });
  assert.deepEqual(Z.parseEpoch(' 1,766,066,400 '), { ms: 1766066400000, kind: 'seconds' });
  assert.deepEqual(Z.parseEpoch('1766066400.5'), { ms: 1766066400500, kind: 'seconds' });
  assert.deepEqual(Z.parseEpoch('0'), { ms: 0, kind: 'seconds' });
  assert.deepEqual(Z.parseEpoch('-86400'), { ms: -86400000, kind: 'seconds' });
  assert.equal(Z.parseEpoch('99999999999').kind, 'seconds'); // year 5138
  assert.equal(Z.parseEpoch('100000000000').kind, 'milliseconds'); // March 1973
  assert.equal(Z.parseEpoch('1e9'), null);
  assert.equal(Z.parseEpoch('12abc'), null);
  assert.equal(Z.parseEpoch(''), null);
  assert.equal(Z.parseEpoch('99999999999999999'), null); // past the Date range
});

test('ISO 8601 in, with or without an offset', () => {
  assert.deepEqual(Z.parseInstant('2026-12-18T14:05:00Z', 'UTC'), { ms: at('2026-12-18T14:05:00Z'), kind: 'iso' });
  assert.equal(Z.parseInstant('2026-12-18T14:05:00.250+05:30', 'UTC').ms, at('2026-12-18T08:35:00.250Z'));
  assert.equal(Z.parseInstant('2026-12-18T14:05-0800', 'UTC').ms, at('2026-12-18T22:05:00Z'));
  assert.equal(Z.parseInstant('2026-12-18 14:05', 'America/New_York').ms, at('2026-12-18T19:05:00Z'));
  assert.equal(Z.parseInstant('2026-12-18 14:05', 'America/New_York').kind, 'local');
  assert.equal(Z.parseInstant('2026-07-04', 'America/New_York').ms, at('2026-07-04T04:00:00Z'));
  assert.equal(Z.parseInstant('2026-03-08T02:30', 'America/New_York').ms, at('2026-03-08T07:30:00Z'));
  assert.equal(Z.parseInstant('0099-01-01T00:00Z', 'UTC').ms, Date.parse('0099-01-01T00:00:00Z'));
  for (const bad of ['2026-02-30', '2026-13-01', '2026-12-18T24:00', 'tomorrow', '18/12/2026']) {
    assert.equal(Z.parseInstant(bad, 'UTC'), null, bad);
  }
  assert.equal(Z.toIso(0), '1970-01-01T00:00:00.000Z');
});

test('zone search ranks city-name matches first', () => {
  const all = Z.allZones();
  assert.ok(all.includes('UTC'));
  assert.ok(all.length > 300);
  assert.equal(Z.search(all, 'new york')[0], 'America/New_York');
  assert.equal(Z.search(all, 'buenos')[0], 'America/Argentina/Buenos_Aires');
  assert.equal(Z.search(all, 'kolkata')[0], 'Asia/Kolkata');
  assert.equal(new Set(all).size, all.length);
  assert.equal(Z.search(all, 'los_angeles')[0], 'America/Los_Angeles');
  assert.ok(Z.search(all, 'europe').length === 8);
  assert.ok(Z.search(all, 'europe', 100).every((z) => z.startsWith('Europe/')));
  assert.deepEqual(Z.search(all, '   '), []);
  assert.deepEqual(Z.search(all, 'zzzz'), []);
  // "lon": cities starting with it (Longyearbyen, London) before ones only containing it (Blanc-Sablon).
  const lon = Z.search(all, 'lon');
  assert.deepEqual(lon.slice(0, 2).sort(), ['Arctic/Longyearbyen', 'Europe/London']);
  assert.ok(lon.indexOf('America/Blanc-Sablon') > 1);
});

test('old zone names become current ones', () => {
  assert.equal(Z.currentName('Asia/Calcutta'), 'Asia/Kolkata');
  assert.equal(Z.currentName('Europe/Kiev'), 'Europe/Kyiv');
  assert.equal(Z.currentName('Europe/Paris'), 'Europe/Paris');
  assert.ok(!Z.allZones().includes('Asia/Calcutta'));
  assert.equal(Z.defaults('Asia/Calcutta')[0], 'Asia/Kolkata');
  assert.deepEqual(Z.sanitize(['Asia/Calcutta', 'Asia/Kolkata']), ['Asia/Kolkata']);
});

test('defaults and stored lists', () => {
  assert.deepEqual(Z.defaults('Europe/Paris'), ['Europe/Paris', 'UTC', 'America/New_York', 'Europe/London']);
  assert.deepEqual(Z.defaults('America/New_York'), ['America/New_York', 'UTC', 'Europe/London', 'Asia/Tokyo']);
  assert.deepEqual(Z.defaults('Etc/UTC'), ['UTC', 'America/New_York', 'Europe/London', 'Asia/Tokyo']);
  assert.deepEqual(Z.defaults('Not/AZone'), ['UTC', 'America/New_York', 'Europe/London', 'Asia/Tokyo']);
  assert.deepEqual(Z.sanitize(['UTC', 'UTC', 'Nope/Nope', 42, 'Asia/Tokyo']), ['UTC', 'Asia/Tokyo']);
  assert.equal(Z.sanitize([]), null);
  assert.equal(Z.sanitize('UTC'), null);
  assert.equal(Z.sanitize(Array(40).fill(0).map((_, i) => Z.allZones()[i])).length, Z.MAX_ZONES);
});

test('near the edge of the Date range nothing throws (review #6)', () => {
  assert.equal(Z.clampInstant(8.64e15), Z.SAFE_MS);
  assert.equal(Z.clampInstant(-8.64e15), -Z.SAFE_MS);
  assert.equal(Z.clampInstant(0), 0);
  for (const t of [Z.SAFE_MS, -Z.SAFE_MS]) {
    for (const tz of ['UTC', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Asia/Tokyo', 'America/New_York']) {
      assert.ok(Number.isFinite(Z.offsetMinutes(t, tz)), `${tz} ${t}`);
      assert.equal(Z.zonedToUtc(Z.wall(t, tz), tz), t, `${tz} ${t}`);
      // Any time on that wall date (a row edit) still resolves.
      const w = Z.wall(t, tz);
      for (const h of [0, 23]) assert.ok(Number.isFinite(Z.zonedToUtc({ y: w.y, mo: w.mo, d: w.d, h, mi: 59 }, tz)), `${tz} ${h}h`);
    }
  }
  // The reviewer's repro: the wall time at the very edge no longer throws.
  assert.doesNotThrow(() => Z.zonedToUtc(Z.wall(8.64e15, 'UTC'), 'UTC'));
  // A wall time past the edge is NaN, and parsing refuses it.
  assert.ok(Number.isNaN(Z.zonedToUtc({ y: 275760, mo: 9, d: 14, h: 0, mi: 0 }, 'America/New_York')));
  assert.equal(Z.parseInstant('+275760-09-14T00:00', 'America/New_York'), null);
});

test('local mean time offsets with seconds round-trip exactly', () => {
  // New York ran on local mean time, −4:56:02, until 1883.
  const t = Date.parse('1850-06-01T12:00:00Z');
  assert.equal(Z.offsetMinutes(t, 'America/New_York'), -296); // rounded, for labels
  assert.equal(Z.zonedToUtc(Z.wall(t, 'America/New_York'), 'America/New_York'), t);
  assert.equal(Z.zonedToUtc({ y: 1850, mo: 6, d: 1, h: 7, mi: 3, s: 58 }, 'America/New_York'), t);
});

test('ISO offsets out of range are refused (review #8)', () => {
  assert.equal(Z.parseInstant('2026-12-18T14:00+99:99', 'UTC'), null);
  assert.equal(Z.parseInstant('2026-12-18T14:00+24:00', 'UTC'), null);
  assert.equal(Z.parseInstant('2026-12-18T14:00+05:60', 'UTC'), null);
  assert.equal(Z.parseInstant('2026-12-18T14:00+14:00', 'UTC').ms, Date.parse('2026-12-18T00:00:00Z'));
  assert.equal(Z.parseInstant('2026-12-18T14:00-23:59', 'UTC').ms, Date.parse('2026-12-19T13:59:00Z'));
  // The ms threshold is 1e11, a 12-digit number (the page says so).
  assert.equal(String(Z.MS_THRESHOLD).length, 12);
});
