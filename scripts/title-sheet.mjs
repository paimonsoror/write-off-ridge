// Dev tool: load the game like a player would and save the loading screen, the crash into the title,
// and one lap of the staged shots behind it as a contact sheet.
//   node scripts/title-sheet.mjs <out.jpg> [--url http://localhost:4173] [--every 2.6] [--frames 18]
import { writeFileSync } from 'node:fs';
import { launchBrowser } from './browser.mjs';

const [out, ...rest] = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : fallback;
};
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('console', (m) => { if (m.type() === 'error') console.log(`[error] ${m.text()}`); });
  page.on('pageerror', (e) => console.log(`[exception] ${e.stack ?? e}`));
  const shots = [];
  const snap = async (label) => shots.push({ label, png: (await page.screenshot({ type: 'jpeg', quality: 80 })).toString('base64') });

  const started = Date.now();
  await page.goto(`${opt('url', 'http://localhost:4173')}/?debug=title`, { waitUntil: 'commit' });
  await page.waitForSelector('.boot-count');
  await snap(`loading ${Date.now() - started} ms`);
  await page.waitForFunction('Number.parseInt(document.querySelector(".boot-count b")?.textContent ?? "100") > 50', null, { timeout: 45000 });
  await snap(`loading ${Date.now() - started} ms`);
  await page.waitForSelector('.boot-start', { timeout: 45000 });
  await snap(`title ${Date.now() - started} ms`);
  await page.waitForTimeout(1600);
  await page.evaluate(() => {
    const g = window.__game;
    g.renderer.setAnimationLoop(null);
    let now = g.lastFrameMs;
    window.__run = (seconds) => { for (let i = 0; i < Math.round(seconds * 60); i++) g.frame((now += 1000 / 60)); };
  });
  for (let i = 0; i < Number(opt('frames', '18')); i++) {
    const label = await page.evaluate((s) => { window.__run(s); const g = window.__game; return `shot ${g.titleShot} ${g.physics.vehicle.speedKmh.toFixed(0)} km/h ${g.physics.damage.totaledPercent.toFixed(0)}%`; }, Number(opt('every', '2.6')));
    await snap(label);
  }
  const sheet = await page.evaluate(async (items) => {
    const cols = 3, w = 640, h = 360;
    const canvas = document.createElement('canvas');
    canvas.width = cols * w;
    canvas.height = Math.ceil(items.length / cols) * h;
    const ctx = canvas.getContext('2d');
    for (const [i, { label, png }] of items.entries()) {
      const image = new Image();
      image.src = `data:image/jpeg;base64,${png}`;
      await image.decode();
      const x = (i % cols) * w, y = Math.floor(i / cols) * h;
      ctx.drawImage(image, x, y, w, h);
      ctx.fillStyle = '#000a';
      ctx.fillRect(x, y, 230, 22);
      ctx.fillStyle = '#fff';
      ctx.font = '14px sans-serif';
      ctx.fillText(label, x + 6, y + 16);
    }
    return canvas.toDataURL('image/jpeg', 0.85);
  }, shots);
  writeFileSync(out, Buffer.from(sheet.split(',')[1], 'base64'));
  console.log(`${out}: ${shots.map((s) => s.label).join(' | ')}`);
} finally {
  await browser.close();
}
