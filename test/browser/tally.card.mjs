// Card screenshot: a four-player scoreboard mid-game.
export default async function (t) {
  await t.ev(`localStorage.setItem('tally:state', JSON.stringify({
    counters: [
      { id: 1, name: 'Ava', value: 14 },
      { id: 2, name: 'Ben', value: 21 },
      { id: 3, name: 'Chloe', value: 17 },
      { id: 4, name: 'Dev', value: 9 }
    ],
    step: 1, scoreboard: true, nextId: 5
  }))`);
  await t.go(t.url());
}
