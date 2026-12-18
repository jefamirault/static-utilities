// Drive a headless Chrome over the DevTools protocol, with no dependencies
// (Node 22's built-in fetch and WebSocket). Used by dev/browser-test.mjs and
// dev/card-images.mjs.
//
//   CHROME_BIN  path to a Chrome / chrome-headless-shell binary (required)
//   CDP_PORT    remote-debugging port (default 9333; give each parallel run its own)
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ width = 1100, height = 1000 } = {}) {
  const bin = process.env.CHROME_BIN;
  if (!bin) throw new Error('Set CHROME_BIN to a Chrome or chrome-headless-shell binary.');
  const port = Number(process.env.CDP_PORT || 9333);
  const chrome = spawn(bin, [
    '--headless', '--disable-gpu', '--no-first-run', '--hide-scrollbars',
    `--remote-debugging-port=${port}`, `--window-size=${width},${height}`, 'about:blank'
  ], { stdio: 'ignore' });

  let targets;
  for (let i = 0; i < 50 && !targets; i++) {
    await sleep(100);
    try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch { /* not up yet */ }
  }
  if (!targets) { chrome.kill(); throw new Error(`Chrome did not open port ${port}`); }

  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });

  let id = 0;
  const waiting = new Map();
  const errors = [];
  ws.addEventListener('message', (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errors.push(d.exception?.description || d.text);
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
    }
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      errors.push(msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
    }
  });

  const send = (method, params = {}) => new Promise((resolve) => {
    const i = ++id;
    waiting.set(i, resolve);
    ws.send(JSON.stringify({ id: i, method, params }));
  });

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');

  const page = {
    send,
    errors,
    sleep,

    // Load a URL and wait for it (plus a beat for scripts and fonts).
    async go(url, settle = 500) {
      await send('Page.navigate', { url: 'about:blank' });
      await sleep(50);
      await send('Page.navigate', { url });
      for (let i = 0; i < 100; i++) {
        await sleep(50);
        const r = await send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true });
        if (r.result?.result?.value === 'complete') break;
      }
      await sleep(settle);
    },

    // Evaluate an expression in the page and return its (JSON-able) value.
    // Promises are awaited. Throws with the page's error message.
    async ev(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.result.exceptionDetails) {
        throw new Error(`${expression}\n  → ${r.result.exceptionDetails.exception?.description}`);
      }
      return r.result.result.value;
    },

    // A real key press. key: ' ', 'Enter', 'ArrowLeft', 'a', '5'…
    async key(key, { repeat = false, shift = false } = {}) {
      const named = {
        ' ': ['Space', 32], Enter: ['Enter', 13], Escape: ['Escape', 27], Tab: ['Tab', 9],
        Backspace: ['Backspace', 8], ArrowLeft: ['ArrowLeft', 37], ArrowUp: ['ArrowUp', 38],
        ArrowRight: ['ArrowRight', 39], ArrowDown: ['ArrowDown', 40]
      };
      const [code, vk] = named[key] || [
        /^[0-9]$/.test(key) ? 'Digit' + key : 'Key' + key.toUpperCase(),
        key.toUpperCase().charCodeAt(0)
      ];
      const text = key.length === 1 ? key : key === 'Enter' ? '\r' : undefined;
      const modifiers = shift ? 8 : 0;
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, text, autoRepeat: repeat, modifiers });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers });
    },

    // A real mouse click at the centre of the first element matching selector.
    async click(selector) {
      const box = await page.ev(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x: box[0], y: box[1], button: 'left', clickCount: 1 });
      }
    },

    // Emulate a viewport (CSS px). mobile: true for touch-style layout.
    async viewport(width, height, { scale = 1, mobile = false } = {}) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
    },

    // True when nothing overflows the page horizontally.
    async fitsWidth() {
      return page.ev('document.documentElement.scrollWidth <= window.innerWidth');
    },

    async screenshot(file, { transparent = false } = {}) {
      if (transparent) await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
      const r = await send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(file, Buffer.from(r.result.data, 'base64'));
      if (transparent) await send('Emulation.setDefaultBackgroundColorOverride', {});
    },

    close() {
      try { ws.close(); } catch { /* already closed */ }
      chrome.kill();
    }
  };
  return page;
}
