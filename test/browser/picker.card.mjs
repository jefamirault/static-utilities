// Card screenshot: a class list split into three teams.
export default async function (t) {
  const names = ['Ana', 'Ben', 'Chloe', 'Dev', 'Ema', 'Finn', 'Grace', 'Hugo', 'Isla', 'Jonah', 'Kai', 'Lena'];
  await t.ev(`(() => {
    const l = document.getElementById('list');
    l.value = ${JSON.stringify(names.join('\n'))};
    l.dispatchEvent(new Event('input', { bubbles: true }));
    l.style.height = l.scrollHeight + 2 + 'px';
    document.getElementById('k').value = '3';
    document.getElementById('make-teams').click();
  })()`);
}
