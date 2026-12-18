// Card screenshot: a short passage counted, with a 500-character limit.
const TEXT = 'Writing is easy when the words are counted for you. Paste a cover letter, an essay or a post, ' +
  'and the counts update as you type: words, characters, sentences and the time it takes to read aloud.\n\n' +
  'Set a limit for a bio or a meta description and the bar fills as you go. The words you lean on most ' +
  'show up below, so you can spot the ones you repeat.';

export default async function (t) {
  await t.ev(`(() => { const el = document.getElementById('wc-text'); el.value = ${JSON.stringify(TEXT)}; el.dispatchEvent(new Event('input')); el.style.minHeight = '0'; el.style.height = '0'; el.style.height = (el.scrollHeight + 4) + 'px'; })()`);
  await t.ev(`document.querySelector('.chip[data-limit="500"]').click()`);
  await t.ev(`document.getElementById('wc-stop').click()`);
  await t.sleep(200);
}
