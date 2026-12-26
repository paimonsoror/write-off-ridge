// Dev tool: load a page in headless Chromium, optionally run a snippet, save a screenshot,
// and report console errors and failed requests.
//   node scripts/shot.mjs <url> <out.png> [--eval "js"] [--wait ms] [--size 1280x720] [--ready expr]
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { launchBrowser } from './browser.mjs';

const [url, out, ...rest] = process.argv.slice(2);
if (!url || !out) {
  console.error('usage: node scripts/shot.mjs <url> <out.png> [--eval js] [--wait ms] [--size WxH] [--ready expr]');
  process.exit(2);
}
const opt = (name, fallback) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : fallback;
};
const [width, height] = opt('size', '1280x720').split('x').map(Number);

const browser = await launchBrowser();
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') console.log(`[console.${m.type()}] ${m.text()}`);
    if (m.type() === 'error') failed = true;
  });
  page.on('pageerror', (e) => { failed = true; console.log(`[pageerror] ${e.stack ?? e}`); });
  page.on('response', (r) => { if (r.status() >= 400) { failed = true; console.log(`[http ${r.status()}] ${r.url()}`); } });
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.waitForFunction(opt('ready', 'window.__ready'), null, { timeout: 30000 });
  const code = opt('eval');
  if (code) console.log('eval ->', JSON.stringify(await page.evaluate(code)));
  await page.waitForTimeout(Number(opt('wait', '300')));
  mkdirSync(dirname(out), { recursive: true });
  await page.screenshot({ path: out });
  console.log('ready ->', JSON.stringify(await page.evaluate('window.__ready')));
  console.log(`saved ${out}`);
} finally {
  await browser.close();
}
process.exitCode = failed ? 1 : 0;
