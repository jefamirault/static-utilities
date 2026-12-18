// Card screenshot: a few rolls in the history, a coin flip, and a roll with
// dropped dice on top.
export default async function (t) {
  const roll = async (n) => {
    await t.ev(`document.getElementById('notation').value = '${n}'`);
    await t.ev(`document.getElementById('roll').click()`);
  };
  await roll('1d20+5');
  await roll('3d6');
  await t.ev(`document.getElementById('flip').click()`);
  await roll('4d6dl1+2d20kh1+3');
  await t.sleep(800);
}
