// Click-through tests in headless Chrome: serves the repo over HTTP and runs
// every test/browser/<app>.mjs (or only the apps named on the command line).
//
//   CHROME_BIN=… node dev/browser-test.mjs [app…]
//   PORT (default 8180) and CDP_PORT (default 9333): give parallel runs their own.
//
// A test file exports `default async function (t)`, where t is the page from
// dev/cdp.mjs plus:
//   t.url(path)            http://localhost:PORT/<app>/<path>
//   t.check(name, ok, detail)
// Every run also checks that the page logged no JS errors.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch, sleep } from './cdp.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 8180);
const only = process.argv.slice(2);
const files = readdirSync(join(root, 'test/browser'))
  .filter((f) => f.endsWith('.mjs') && !f.endsWith('.card.mjs'))
  .filter((f) => !only.length || only.includes(f.replace(/\.mjs$/, '')));

const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
let fails = 0;
let passes = 0;
try {
  // python exits at once if the port is taken: fail loudly rather than test
  // whatever else is listening there.
  for (let i = 0; i < 50; i++) {
    try { await fetch(`http://127.0.0.1:${port}/`); break; } catch { await sleep(100); }
  }
  await sleep(200);
  if (server.exitCode !== null) throw new Error(`Port ${port} is in use: set PORT to a free one.`);
  const page = await launch();
  try {
    for (const file of files) {
      const app = file.replace(/\.mjs$/, '');
      console.log(`\n# ${app}`);
      page.errors.length = 0;
      const t = Object.assign(Object.create(page), {
        url: (path = '') => `http://127.0.0.1:${port}/${app}/${path}`,
        check(name, ok, detail) {
          console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail !== undefined ? `  [${detail}]` : ''}`);
          ok ? passes++ : fails++;
        }
      });
      try {
        await (await import(pathToFileURL(join(root, 'test/browser', file)))).default(t);
      } catch (e) {
        t.check('test ran to the end', false, e.message);
      }
      await page.send('Emulation.clearDeviceMetricsOverride');
      t.check('no JS errors', page.errors.length === 0, page.errors.join(' | '));
    }
  } finally {
    page.close();
  }
} finally {
  server.kill();
}
console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
