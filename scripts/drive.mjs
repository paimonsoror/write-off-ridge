// Dev tool: let the autopilot drive the real game and save a screenshot every few seconds.
// By default it fast-forwards between shots by stepping the game without drawing; --live runs in real time.
//   node scripts/drive.mjs <outPrefix> [--at 300,900,...] [--live] [--url http://localhost:5173] [--car "Stiletto"]
//                          [--seconds 40] [--every 5] [--size 1280x720] [--eval "js run before launch"]
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { launchBrowser } from './browser.mjs';

const [prefix = '.shots/drive', ...rest] = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : fallback;
};
const [width, height] = opt('size', '1280x720').split('x').map(Number);
const seconds = Number(opt('seconds', '40'));
const every = Number(opt('every', '5'));
mkdirSync(dirname(prefix), { recursive: true });

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => console.log(`[exception] ${e.stack ?? e}`));
  const t0 = Date.now();
  await page.goto(`${opt('url', 'http://localhost:5173')}/?debug=autopilot`);
  await page.waitForFunction('window.__game', null, { timeout: 45000 });
  console.log(`ready in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  const car = opt('car');
  // Click the real picker so the car gets its own stock tune.
  if (car) await page.getByRole('button', { name: new RegExp(car, 'i') }).first().click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${prefix}-garage.png` });
  await page.keyboard.press('Enter');
  await page.waitForFunction('window.__game.phase === "racing"', null, { timeout: 15000 });
  if (opt('eval')) console.log('eval ->', JSON.stringify(await page.evaluate(opt('eval'))));
  const status = () => page.evaluate(() => {
    const g = window.__game, v = g.physics.vehicle, r = g.renderer.info.render;
    return `${g.phase} d=${g.judge.cursor.toFixed(0)} t=${g.judge.elapsed.toFixed(0)}s ${v.speedKmh.toFixed(0)}km/h dmg=${g.physics.damage.totaledPercent.toFixed(1)} calls=${r.calls} tris=${(r.triangles / 1000).toFixed(0)}k`;
  });
  const isLive = rest.includes('--live');
  const marks = opt('at', '120,420,760,1000,1250,1650,2000,2300,2650,3000,3199').split(',').map(Number);
  for (const mark of isLive ? [] : marks) {
    await page.evaluate((d) => {
      const g = window.__game;
      for (let i = 0; i < 9000 && g.phase === 'racing' && g.judge.cursor < d; i++) g.simulate(1 / 60);
    }, mark);
    // Let the camera and shadows settle for a few real frames.
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${prefix}-${String(mark).padStart(4, '0')}.png` });
    const s = await status();
    console.log(s);
    if (!s.startsWith('racing')) {
      await page.waitForFunction('window.__game.phase === "summary"', null, { timeout: 8000 });
      await page.waitForTimeout(900);
      await page.screenshot({ path: `${prefix}-summary.png` });
      break;
    }
  }
  for (let t = every; isLive && t <= seconds; t += every) {
    await page.waitForTimeout(every * 1000);
    const s = await page.evaluate(() => {
      const g = window.__game, v = g.physics.vehicle, r = g.renderer.info.render;
      return `${g.phase} d=${g.judge.cursor.toFixed(0)} ${v.speedKmh.toFixed(0)}km/h dmg=${g.physics.damage.totaledPercent.toFixed(1)} avg=${g.quality.averageMs.toFixed(1)}ms calls=${r.calls} tris=${(r.triangles / 1000).toFixed(0)}k`;
    });
    await page.screenshot({ path: `${prefix}-${String(t).padStart(2, '0')}.png` });
    console.log(`t=${t} ${s}`);
    if (s.startsWith('summary')) break;
  }
} finally {
  await browser.close();
}
