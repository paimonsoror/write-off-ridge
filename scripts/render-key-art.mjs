// Re-renders the key art in public/assets from the game's own cars and course.
//   node scripts/render-key-art.mjs [name ...] [--url http://localhost:5173] [--out public/assets]
// Needs the dev server. Names are the files below without their extension; none means all of them.
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser } from './browser.mjs';

const FULL = { width: 2560, height: 1440 };
const FILES = {
  'key-jump-road.webp': { shot: 'jump', layer: 'plate', quality: 0.4, ...FULL },
  'key-jump-car.webp': { shot: 'jump', layer: 'cars', quality: 0.5, ...FULL },
  'key-roll.webp': { shot: 'roll', quality: 0.35, ...FULL },
  'key-wreck.webp': { shot: 'wreck', quality: 0.35, ...FULL },
  'key-lineup.webp': { shot: 'lineup', quality: 0.35, ...FULL },
  'social-card.jpg': { card: true, shot: 'card', type: 'image/jpeg', quality: 0.8, width: 1200, height: 630 },
};

const args = process.argv.slice(2);
const options = { url: 'http://localhost:5173', out: 'public/assets' };
const names = [];
while (args.length) {
  const arg = args.shift();
  if (arg.startsWith('--')) options[arg.slice(2)] = args.shift();
  else names.push(arg);
}
const wanted = Object.entries(FILES).filter(([file]) => !names.length || names.some((n) => file.startsWith(`${n}.`)));
if (!wanted.length) {
  console.error(`Unknown name. Choose from: ${Object.keys(FILES).map((f) => f.replace(/\..*/, '')).join(', ')}`);
  process.exit(2);
}

/** Picture data only: drops colour profiles and anything else the browser writes into the file. */
function bare(file) {
  const kept = [];
  if (file.toString('latin1', 0, 4) === 'RIFF') {
    for (let at = 12; at < file.length; ) {
      const end = at + 8 + file.readUInt32LE(at + 4) + (file.readUInt32LE(at + 4) & 1);
      const name = file.toString('latin1', at, at + 4);
      const chunk = file.subarray(at, end);
      // The header says which extras follow; only transparency stays.
      if (name === 'VP8X') chunk[8] &= 0x10;
      if (['VP8X', 'ALPH', 'VP8 ', 'VP8L'].includes(name)) kept.push(chunk);
      at = end;
    }
    const head = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1');
    head.writeUInt32LE(4 + kept.reduce((sum, chunk) => sum + chunk.length, 0), 4);
    return Buffer.concat([head, ...kept]);
  }
  let at = 2;
  for (; file[at + 1] !== 0xda; at += 2 + file.readUInt16BE(at + 2)) {
    const isExtra = (file[at + 1] > 0xe0 && file[at + 1] <= 0xef) || file[at + 1] === 0xfe;
    if (!isExtra) kept.push(file.subarray(at, at + 2 + file.readUInt16BE(at + 2)));
  }
  return Buffer.concat([file.subarray(0, 2), ...kept, file.subarray(at)]);
}

mkdirSync(options.out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  // Somebody saving a source file must not reload the page halfway through.
  await page.routeWebSocket(/.*/, () => {});
  page.on('pageerror', (e) => console.error(String(e.stack ?? e)));
  await page.goto(`${options.url}/dev/key-art.html`, { waitUntil: 'load' });
  await page.waitForFunction('window.__ready', null, { timeout: 60000 });
  for (const [file, request] of wanted) {
    const started = Date.now();
    const base64 = await page.evaluate((r) => window.__renderFile(r), request);
    const bytes = bare(Buffer.from(base64, 'base64'));
    writeFileSync(`${options.out}/${file}`, bytes);
    console.log(`${file}  ${Math.round(bytes.length / 1024)} KB  ${((Date.now() - started) / 1000).toFixed(1)} s`);
  }
} finally {
  await browser.close();
}
