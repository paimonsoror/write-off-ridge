// Re-renders the menu cut-outs in public/assets/menu from the game's own models.
//   node scripts/render-menu-art.mjs [vehicles|plans|parts|stages ...] [--only name,name] [--url http://localhost:5173]
// Needs the dev server.
import { mkdirSync, writeFileSync } from 'node:fs';
import { bare } from './bare-image.mjs';
import { launchBrowser } from './browser.mjs';

const OUT = 'public/assets/menu';
const QUALITY = { vehicles: 0.8, plans: 0.7, parts: 0.8, stages: 0.72 };

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(`--${name}`) ? args.splice(args.indexOf(`--${name}`), 2)[1] : fallback);
const url = option('url', 'http://localhost:5173');
const only = option('only', null)?.split(',');
const sets = args.length ? args : Object.keys(QUALITY);

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  // Somebody saving a source file must not reload the page halfway through.
  await page.routeWebSocket(/.*/, () => {});
  page.on('pageerror', (e) => console.error(String(e.stack ?? e)));
  await page.goto(`${url}/dev/menu-art.html`, { waitUntil: 'load' });
  await page.waitForFunction('window.__ready', null, { timeout: 60000 });
  for (const set of sets) {
    mkdirSync(`${OUT}/${set}`, { recursive: true });
    let total = 0;
    for (const name of await page.evaluate((s) => window.__names(s), set)) {
      if (only && !only.includes(name)) continue;
      const base64 = await page.evaluate(([s, n, q]) => window.__cutout(s, n, q), [set, name, QUALITY[set]]);
      const bytes = bare(Buffer.from(base64, 'base64'));
      writeFileSync(`${OUT}/${set}/${name}.webp`, bytes);
      total += bytes.length;
    }
    console.log(`${set}: ${Math.round(total / 1024)} KB`);
  }
} finally {
  await browser.close();
}
