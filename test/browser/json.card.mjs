// Card screenshot: a small minified document, formatted with sorted keys.
const TEXT = '{"name":"Ada Lovelace","born":1815,"languages":["English","French"],' +
  '"notes":{"computing":true,"firstProgram":"Bernoulli numbers"},"id":12345678901234567890,"spouse":null}';

export default async function (t) {
  await t.ev(`(() => { const el = document.getElementById('js-input'); el.value = ${JSON.stringify(TEXT)}; el.rows = 3; el.style.minHeight = '0'; el.style.whiteSpace = 'pre-wrap'; el.dispatchEvent(new Event('input')); el.style.height = '0'; el.style.height = (el.scrollHeight + 4) + 'px'; })()`);
  await t.ev(`document.getElementById('js-sort').click()`);
  await t.sleep(200);
}
