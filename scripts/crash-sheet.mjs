// Dev tool: stage a crash and save it as a contact sheet of frames.
//   node scripts/crash-sheet.mjs <out.png> --car Bulwark [--from 905] [--kmh 165] [--steer 1] [--camera far]
//        [--tune '{"crashBounce":1}'] [--after 0.8] [--step 0.35] [--frames 12] [--url http://localhost:4173]
import { launchBrowser } from './browser.mjs';
import { writeFileSync } from 'node:fs';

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
  await page.goto(`${opt('url', 'http://localhost:4173')}/?debug`);
  await page.waitForFunction('window.__game?.phase === "garage"', null, { timeout: 45000 });
  await page.getByRole('button', { name: new RegExp(opt('car', 'Bulwark'), 'i') }).first().click();
  await page.keyboard.press('Enter');
  await page.waitForFunction('window.__game.phase === "racing"', null, { timeout: 15000 });
  const result = await page.evaluate((o) => {
    const g = window.__game;
    g.renderer.setAnimationLoop(null);
    Object.assign(g.config, o.tune);
    g.resetRun(g.config, { distanceMeters: o.from, lateral: o.lateral, speedKmh: o.kmh });
    let t = 0;
    g.driver = () => ({ throttle: 1, brake: 0, steer: t > o.steerAt && t < o.steerAt + 0.6 ? o.steer : 0, handbrake: false });
    g.useDrivingCamera(o.camera, g.physics.vehicle);
    let now = g.lastFrameMs;
    const run = (seconds) => { for (let i = 0; i < Math.round(seconds * 60); i++) { t += 1 / 60; g.frame((now += 1000 / 60)); } };
    const cols = 3, w = 640, h = 360;
    const sheet = document.createElement('canvas');
    sheet.width = cols * w;
    sheet.height = Math.ceil(o.frames / cols) * h;
    const ctx = sheet.getContext('2d');
    run(o.after);
    for (let i = 0; i < o.frames; i++) {
      run(o.step);
      const x = (i % cols) * w, y = Math.floor(i / cols) * h;
      ctx.drawImage(g.renderer.domElement, x, y, w, h);
      ctx.fillStyle = '#000a';
      ctx.fillRect(x, y, 330, 24);
      ctx.fillStyle = '#fff';
      ctx.font = '15px sans-serif';
      const v = g.physics.vehicle;
      ctx.fillText(`${t.toFixed(1)}s ${v.speedKmh.toFixed(0)}km/h ${g.physics.damage.totaledPercent.toFixed(0)}% ${g.stunts.live ?? g.stunts.last?.label ?? ''}`, x + 6, y + 17);
    }
    return { png: sheet.toDataURL('image/jpeg', 0.85), stunts: g.stunts.stunts.map((s) => `${s.label} +${s.points}`), damage: g.physics.damage.totaledPercent, phase: g.phase };
  }, {
    tune: JSON.parse(opt('tune', '{"crashBounce":1}')), from: Number(opt('from', '905')), lateral: Number(opt('lateral', '0')), kmh: Number(opt('kmh', '165')),
    steer: Number(opt('steer', '1')), steerAt: Number(opt('steer-at', '1.2')), camera: opt('camera', 'far'), after: Number(opt('after', '0.8')), step: Number(opt('step', '0.35')), frames: Number(opt('frames', '12')),
  });
  writeFileSync(out, Buffer.from(result.png.split(',')[1], 'base64'));
  console.log(`${out}: ${result.phase}, ${result.damage.toFixed(0)}% totaled, ${result.stunts.join('; ') || 'no stunts'}`);
} finally {
  await browser.close();
}
