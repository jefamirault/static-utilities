// Render an app's portfolio card images into <app>/card/:
//   logo.png        400×400, transparent, from <app>/logo.svg
//   screenshot.png  1280×860 CSS px at 1.5× (1920×1290), scrollbars hidden
//
//   CHROME_BIN=… node dev/card-images.mjs <app>
//
// If test/browser/<app>.card.mjs exists, its default export runs before the
// screenshot to put the app in a good-looking state (a game mid-play, a
// filled-in form). It gets the same `t` as a browser test, minus check().
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch, sleep } from './cdp.mjs';

const app = process.argv[2];
if (!app) { console.error('Usage: node dev/card-images.mjs <app>'); process.exit(2); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, app);
if (!existsSync(join(dir, 'index.html'))) { console.error(`No ${app}/index.html`); process.exit(2); }
mkdirSync(join(dir, 'card'), { recursive: true });

const port = Number(process.env.PORT || 8180);
const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
const page = await launch();
try {
  // python exits at once if the port is taken: fail loudly rather than test
  // whatever else is listening there.
  for (let i = 0; i < 50; i++) {
    try { await fetch(`http://127.0.0.1:${port}/`); break; } catch { await sleep(100); }
  }
  await sleep(200);
  if (server.exitCode !== null) throw new Error(`Port ${port} is in use: set PORT to a free one.`);
  const t = Object.assign(Object.create(page), {
    url: (path = '') => `http://127.0.0.1:${port}/${app}/${path}`
  });

  await page.viewport(1280, 860, { scale: 1.5 });
  await page.go(t.url());
  await page.ev('localStorage.clear()');
  await page.go(t.url());
  const setup = join(root, 'test/browser', `${app}.card.mjs`);
  if (existsSync(setup)) await (await import(pathToFileURL(setup))).default(t);
  await page.ev('document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0)');
  await sleep(700); // let transitions finish
  await page.screenshot(join(dir, 'card/screenshot.png'));

  if (existsSync(join(dir, 'logo.svg'))) {
    await page.viewport(400, 400);
    await page.go(t.url('logo.svg'), 200);
    // Scale the SVG to fill the viewport whatever its own width/height say.
    await page.ev(`(() => { const s = document.documentElement; s.setAttribute('width', '400'); s.setAttribute('height', '400'); })()`);
    await page.screenshot(join(dir, 'card/logo.png'), { transparent: true });
  } else {
    console.warn(`No ${app}/logo.svg: skipped the logo.`);
  }
  console.log(`Wrote ${app}/card/screenshot.png and ${app}/card/logo.png`);
} finally {
  page.close();
  server.kill();
}
