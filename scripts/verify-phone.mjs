// Pre-deploy gate for the phone version. Start `npm run preview` first, then:
//   node scripts/verify-phone.mjs [http://localhost:4173] [folded|opened|board|start|changes|lost|machines|rollers|places|crash|leaks]
// Plays with touches only, on a page the size of a folding phone. Nothing here says how fast a real phone is.
// `folded` and `opened` play from the first screen to the yard and back, on the small screen and the large one.
// `board` puts names on it, on both screens. `start` is about what gets loaded and what a browser may lack, `changes` about turning, folding and leaving the
// page in the middle of a run, `lost` about the graphics being taken away. `machines` takes all of them for a drive, `rollers` looks at the ones that are nothing but a wheel,
// `places` goes everywhere, `crash` has a few accidents with a real thumb, `leaks` watches memory. `all`, or nothing, is everything, one after the other.
import { mkdirSync } from 'node:fs';
import { ROLLER_CATALOG, ROLLER_SLIDERS } from '../src/shared/roller-catalog.ts';
import { LINEUP, specOf } from '../src/shared/vehicle-catalog.ts';
import { CRASH_TESTS } from '../src/crash/plan.ts';
import { STAGES } from '../src/stages/plans.ts';
import { COURSES } from '../src/track/courses/index.ts';
import { launchBrowser } from './browser.mjs';

const base = process.argv[2] ?? 'http://localhost:4173';
const part = process.argv[3] ?? 'all';
const shots = '.shots/verify-phone';
mkdirSync(shots, { recursive: true });

const FOLDED = { width: 892, height: 379 };
const OPENED = { width: 692, height: 717 };
const UPRIGHT = { width: 379, height: 892 };
const FINGER_PX = 44;
const problems = [];
const note = (label, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) problems.push(label);
};

/** A phone of its own, with nothing saved on it. */
const newPhone = (browser, size) => browser.newContext({
  viewport: size,
  deviceScaleFactor: 2.625,
  hasTouch: true,
  isMobile: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
});

async function open(phone, path = '/?debug', prepare = async () => {}) {
  const page = await phone.newPage();
  await prepare(page);
  const issues = [];
  const files = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) issues.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => issues.push(`exception: ${e.message}`));
  page.on('requestfailed', (r) => issues.push(`request failed: ${r.url()}`));
  page.on('response', (r) => {
    const url = new URL(r.url());
    if (!url.protocol.startsWith('http')) return;
    files.push(url.pathname);
    if (r.status() >= 400) issues.push(`http ${r.status()}: ${url.pathname}`);
    if (url.origin !== new URL(base).origin) issues.push(`external request: ${url.href}`);
  });
  await page.goto(base + path, { waitUntil: 'load' });
  return { page, issues, files };
}

const loud = (page) => page.locator('.loud:visible').first();
const button = (page, name) => page.getByRole('button', { name, exact: true });
const phase = (page, name, timeout = 40_000) => page.waitForFunction((n) => window.__game?.phase === n, name, { timeout });
/** Nothing stands in front of the game any more. */
const uncovered = (page) => page.waitForFunction(() => !document.querySelector('#ui > .cover:not([hidden]), #boot:not([hidden]), .boot-wipe'), null, { timeout: 40_000 });
const pauseCard = (page) => page.getByRole('dialog', { name: 'Paused' });
const isStill = (page) => page.evaluate(async () => {
  const { judge } = window.__game;
  const before = judge.elapsed;
  await new Promise((r) => setTimeout(r, 400));
  return judge.elapsed === before;
});

/** From the opening to the garage. */
async function enter(page) {
  await page.locator('.boot-title .boot-start').tap({ timeout: 60_000 });
  await phase(page, 'garage');
  await uncovered(page);
}

/** From the opening to a rolling car. */
async function setOff(page) {
  await enter(page);
  await button(page, 'Launch').tap();
  await phase(page, 'racing');
  await uncovered(page);
}

/** Runs the game forward without drawing. */
const fastForward = (page, seconds) => page.evaluate((n) => {
  const g = window.__game;
  for (let i = 0; i < n && g.phase !== 'summary'; i++) g.simulate(1 / 60);
  return g.phase;
}, seconds * 60);

/** Fingers, as many as needed at once. */
async function fingersOn(page) {
  const session = await page.context().newCDPSession(page);
  const down = new Map();
  const send = (type) => session.send('Input.dispatchTouchEvent', { type, touchPoints: [...down].map(([id, [x, y]]) => ({ id, x, y })) });
  return {
    async press(id, x, y) { down.set(id, [x, y]); await send('touchStart'); },
    async drag(id, x, y) { down.set(id, [x, y]); await send('touchMove'); },
    async lift(id) { down.delete(id); await send('touchEnd'); },
  };
}

/** Everything there is to touch: big enough, on the screen, and not on top of something else. */
const whatIsInTheWay = (page) =>
  page.evaluate((least) => {
    const seen = [...document.querySelectorAll('#ui button, #ui input, .photos canvas')].filter((e) => {
      if (!e.getClientRects().length) return false;
      const cover = [...document.querySelectorAll('.cover:not([hidden])')].at(-1);
      if (cover) return cover.contains(e);
      // The sheet lies on top of the claim, but not on the buttons it leaves free.
      const sheet = document.querySelector('.sheet');
      return getComputedStyle(e).visibility !== 'hidden' && (!sheet || sheet.contains(e) || !!e.closest('.acts'));
    });
    const name = (e) => (e.getAttribute('aria-label') || e.textContent || e.className || e.tagName).slice(0, 24);
    /** As much of it as its row lets through. */
    const shown = (e) => {
      const [r, row] = [e, e.closest('.row, .posters')].map((x) => x?.getBoundingClientRect());
      return { left: Math.max(r.left, row?.left ?? r.left), right: Math.min(r.right, row?.right ?? r.right), top: r.top, bottom: r.bottom };
    };
    const found = [];
    for (const [i, e] of seen.entries()) {
      const r = e.getBoundingClientRect();
      const mine = shown(e);
      if (e.tagName !== 'CANVAS' && Math.min(r.width, r.height) < least) found.push(`${name(e)} is ${Math.round(r.width)}x${Math.round(r.height)}`);
      const scrolls = e.closest('.row, .posters');
      if (!scrolls && (r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5)) found.push(`${name(e)} is off the screen`);
      for (const other of seen.slice(i + 1)) {
        const o = shown(other);
        if (mine.left < o.right - 1 && o.left < mine.right - 1 && r.top < o.bottom - 1 && o.top < r.bottom - 1) found.push(`${name(e)} overlaps ${name(other)}`);
      }
    }
    return { count: seen.length, found };
  }, FINGER_PX);

async function checkReach(page, label) {
  const bad = await whatIsInTheWay(page);
  note(`${label}: every control can be hit with a thumb`, bad.count > 0 && bad.found.length === 0, bad.found.join('; ') || `${bad.count} of them`);
}

/** The whole way round, with nothing but touches. */
async function checkPlay(browser, size, tag) {
  const phone = await newPhone(browser, size);
  const { page, issues } = await open(phone);
  const shot = (name) => page.screenshot({ path: `${shots}/${tag}-${name}.png` });
  await page.waitForTimeout(400);
  await shot('loading');
  const start = page.locator('.boot-title .boot-start');
  await start.waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1600);
  const opening = await page.evaluate(() => {
    const [b, w] = ['.boot-start', '.boot-wreck'].map((s) => document.querySelector(s).getBoundingClientRect());
    const pictures = [...document.querySelectorAll('.boot-photo img')];
    const isIn = (r) => r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    return { hasPicture: pictures.length === 2 && pictures.every((i) => i.naturalWidth > 500), isIn: isIn(b) && isIn(w), height: Math.round(b.height) };
  });
  note('the opening has its picture, the name and one button', opening.hasPicture && opening.isIn && opening.height >= FINGER_PX && (await start.innerText()).trim() === 'Tap to start', JSON.stringify(opening));
  await shot('title');
  await enter(page);
  await page.waitForTimeout(900);
  await shot('first-garage');
  const drawn = await page.evaluate(async () => {
    const { info } = window.__game.renderer;
    const before = info.render.frame;
    await new Promise((r) => setTimeout(r, 600));
    return { frames: info.render.frame - before, isVisible: window.__game.view.root.visible };
  });
  note('and behind it stands a machine, being drawn', drawn.frames > 5 && drawn.isVisible, JSON.stringify(drawn));
  await checkReach(page, 'first garage');
  await button(page, 'Vehicle & parts').tap();
  await page.getByRole('radio', { name: 'Breadbox' }).tap();
  await button(page, 'Done').tap();
  await button(page, 'Launch').tap();
  await phase(page, 'racing');
  await uncovered(page);
  note('Launch takes the picked machine to the first jump', await page.evaluate(() => window.__game.config.modelId === 'micro_van' && window.__game.stageRun?.layout.stage.id === 'forty_cars'));

  const fingers = await fingersOn(page);
  const { width, height } = size;
  const car = () => page.evaluate(() => {
    const { physics, track, judge, stageRun } = window.__game;
    return { speed: physics.vehicle.speedKmh, steer: physics.vehicle.steer, brake: physics.vehicle.brake, lateral: track.locate(physics.vehicle.position, judge.cursor).lateral, phase: stageRun?.judge.phase };
  });
  await page.waitForFunction(() => window.__game.physics.vehicle.speedKmh > 25, null, { timeout: 15_000 });
  note('it drives off by itself', true, `${(await car()).speed.toFixed(0)} km/h`);
  await shot('driving');
  await checkReach(page, 'driving');
  const before = await car();
  await fingers.press(1, 200, height - 110);
  await fingers.drag(1, 236, height - 110);
  await page.waitForTimeout(350);
  const right = await car();
  await fingers.drag(1, 200 - 40, height - 110);
  await page.waitForTimeout(450);
  const left = await car();
  note('the left thumb steers both ways', right.steer > 0.1 && right.lateral > before.lateral && left.steer < -0.1, `${right.steer.toFixed(2)} and ${left.steer.toFixed(2)}`);
  await fingers.press(2, width - 120, height - 120);
  await page.waitForTimeout(250);
  const both = await car();
  note('and the right one brakes at the same time', both.brake > 0.5 && both.steer < -0.1, `brake ${both.brake.toFixed(2)}, steering ${both.steer.toFixed(2)}`);
  await fingers.lift(1);
  await fingers.lift(2);

  await button(page, 'Pause').tap();
  await pauseCard(page).waitFor();
  note('pause stops the run', await isStill(page));
  await page.waitForTimeout(200);
  await shot('pause');
  await checkReach(page, 'pause');
  await button(page, 'Start over').tap();
  await phase(page, 'racing');
  note('Start over does', await page.evaluate(() => window.__game.judge.elapsed < 1));

  // A fresh run-in, left alone, and a flick in the air.
  await page.waitForFunction(() => window.__game.stageRun.judge.phase === 'flight', null, { timeout: 40_000 });
  await page.waitForFunction(() => window.__game.physics.vehicle.airTimeSeconds > 0.4, null, { timeout: 10_000 });
  // The claim only calls it a flip if the wheels land first, so watch it turn. In turns, until something is touched.
  await page.evaluate(() => {
    const g = window.__game;
    window.__turned = 0;
    let before = g.physics.vehicle.airTimeSeconds;
    const watch = () => {
      const { rotation: q, angularVelocity: w, airTimeSeconds, isAirborne } = g.physics.vehicle;
      if (g.stageRun.judge.phase !== 'flight' || !isAirborne) return;
      // How fast it goes round the line from one door to the other.
      const rate = w.x * (1 - 2 * (q.y * q.y + q.z * q.z)) + w.y * 2 * (q.x * q.y + q.w * q.z) + w.z * 2 * (q.x * q.z - q.w * q.y);
      window.__turned += (Math.abs(rate) * Math.max(0, airTimeSeconds - before)) / (Math.PI * 2);
      before = airTimeSeconds;
      requestAnimationFrame(watch);
    };
    watch();
  });
  await fingers.press(3, width - 120, height - 200);
  for (const down of [30, 60, 90]) await fingers.drag(3, width - 120, height - 200 + down);
  await page.waitForTimeout(60);
  await fingers.lift(3);
  await page.waitForTimeout(350);
  await shot('flick');
  await phase(page, 'summary');
  const run = await page.evaluate(() => {
    const { stunts, stage, score } = window.__game.summary;
    return { points: score.points, stunts: stunts.map((s) => s.label), cleared: stage.report.cleared, turned: window.__turned };
  });
  note('one short flick down turns the car over backwards', run.turned > 0.75, `${run.turned.toFixed(2)} turns before it touched anything, ${run.stunts.join(', ')}`);
  note('nothing is shouted over the claim', await page.locator('.shout').innerText() === '');
  await page.waitForTimeout(900);
  await shot('claim');
  await checkReach(page, 'claim');
  const said = await page.locator('.verdict').innerText();
  note('the claim says how many points, and what was cleared', said.replace(/\D/g, '').startsWith(String(run.points)) && said.includes(`${run.cleared} of 40`), `${run.points} points`);

  await button(page, 'Watch it').tap();
  await phase(page, 'replay');
  await page.waitForTimeout(700);
  await button(page, 'Skip').tap();
  await phase(page, 'summary');
  const asked = Date.now();
  await loud(page).tap();
  await phase(page, 'racing');
  const waited = Date.now() - asked;
  note('Again is rolling at once', waited < 600, `${waited} ms`);
  await button(page, 'Pause').tap();
  await button(page, 'Give up').tap();
  await phase(page, 'summary');

  await button(page, 'Garage').tap();
  await phase(page, 'garage');
  await uncovered(page);
  note('nor over the yard', await page.locator('.shout').innerText() === '');
  await page.waitForTimeout(1200);
  await shot('yard');
  await checkReach(page, 'yard');
  await button(page, 'Next machine').tap();
  note('the arrows change the machine', await page.evaluate(() => window.__game.config.modelId) === LINEUP[LINEUP.indexOf('micro_van') + 1]);
  await button(page, 'Vehicle & parts').tap();
  await page.getByRole('radio', { name: 'Bulwark' }).tap();
  await page.waitForTimeout(700);
  await shot('machines');
  await checkReach(page, 'machines');
  await button(page, 'Setup').tap();
  await page.getByRole('radio', { name: /^Bouncy Baja/ }).tap();
  await checkReach(page, 'setup');
  await page.getByRole('radio', { name: /^By hand/ }).tap();
  const slider = page.getByRole('slider');
  const box = await slider.boundingBox();
  await fingers.press(4, box.x + box.width * 0.3, box.y + box.height / 2);
  await fingers.drag(4, box.x + box.width * 0.6, box.y + box.height / 2);
  await fingers.drag(4, box.x + box.width * 0.9, box.y + box.height / 2);
  await fingers.lift(4);
  const slid = await slider.evaluate((e) => (e.value - e.min) / (e.max - e.min));
  note('a slider follows the finger', slid > 0.75, slid.toFixed(2));
  await checkReach(page, 'by hand');
  await shot('by-hand');
  await button(page, 'Parts').tap();
  await page.getByRole('radio', { name: 'Track Day' }).tap();
  await page.waitForTimeout(500);
  await shot('parts');
  await button(page, 'Done').tap();
  await page.getByRole('button', { name: /^Where to/ }).tap();
  await page.waitForTimeout(400);
  await shot('places');
  await checkReach(page, 'places');
  await page.locator('.poster', { hasText: 'Low Tide' }).tap();
  const outfit = await page.evaluate(() => window.__game.config);
  await loud(page).tap();
  await phase(page, 'racing');
  await uncovered(page);
  const there = await page.evaluate(() => ({ place: window.__game.stageRun?.layout.stage.id, config: window.__game.config }));
  note('Launch from the yard goes to the picked place with everything fitted', there.place === 'low_tide' && there.config.modelId === 'muscle_gt' && Object.keys(there.config.mods).length > 0 && JSON.stringify(there.config) === JSON.stringify(outfit), JSON.stringify(there.config.mods));

  // The same phone, asking for the version for a computer: one save for both.
  const pc = await open(phone, '/?debug&ui=pc');
  await phase(pc.page, 'garage');
  await page.waitForTimeout(300);
  const shared = await pc.page.evaluate(() => ({ cleared: window.__game.save.stageRecords.forty_cars?.cleared, model: window.__game.config.modelId }));
  note('the version for a computer knows the record and the machine', shared.cleared >= run.cleared && shared.model === 'muscle_gt', JSON.stringify(shared));
  note('no console errors on the way round', issues.length + pc.issues.length === 0, [...issues, ...pc.issues].join(' | '));
  await phone.close();
}

const BOARD_KEY = 'write-off-ridge:leaderboard:v1';
/** Nine names at the first jump, too good for most. */
const NAMES = ['Mia', 'Leo', 'Dad', 'Nana', 'Captain Dent'];
const seedBoard = (points) => ({
  names: NAMES,
  boards: { forty_cars: points.map((n, i) => ({ name: NAMES[i % NAMES.length], modelId: LINEUP[(i * 3) % LINEUP.length], points: n, remembered: 'Room for one more', totaledPercent: 50, at: Date.UTC(2026, 11, 1) + i })) },
});

/** Points, a name for them, and who else has been there. For somebody in a hurry, too. */
async function checkBoard(browser, size, tag) {
  const phone = await newPhone(browser, size);
  await phone.addInitScript(([key, board]) => { if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(board)); }, [BOARD_KEY, seedBoard([90_000, 80_000, 70_000, 60_000, 50_000, 40_000, 30_000, 20_000, 10])]);
  const { page, issues } = await open(phone);
  const shot = (name) => page.screenshot({ path: `${shots}/${tag}-${name}.png` });
  const board = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)).boards.forty_cars, BOARD_KEY);
  const mine = () => page.locator('.verdict .is-mine span').textContent();
  const toClaim = async () => {
    await fastForward(page, 60);
    await page.locator('.claim').waitFor();
    await page.waitForTimeout(700);
  };
  const names = page.getByRole('group', { name: 'Who was driving?' });
  await setOff(page);
  await toClaim();
  note(`${tag}: a run that is good enough is asked for a name`, await names.isVisible() && /No\. 9 at Forty Cars/.test(await page.locator('.verdict').innerText()));
  await checkReach(page, `${tag}: names`);
  const place = await loud(page).boundingBox();
  const asked = Date.now();
  await loud(page).tap();
  await phase(page, 'racing');
  const waited = Date.now() - asked;
  note(`${tag}: Again doesn't wait for a name`, waited < 600 && (await board()).length === 9, `${waited} ms`);
  await page.waitForTimeout(500);
  note(`${tag}: the second run comes with a hint as well`, await page.locator('.hint').isVisible());

  await toClaim();
  await button(page, 'Somebody else').tap();
  const input = page.getByRole('textbox');
  note(`${tag}: only asking for the keyboard brings it up`, await input.evaluate((e) => e === document.activeElement));
  await page.setViewportSize({ width: size.width, height: Math.round(size.height * 0.42) });
  await page.waitForTimeout(400);
  await shot('typing');
  // R, P, M, C and V are keys of the game on a computer.
  await page.keyboard.type('<b>RPmcv</b>xyz');
  const box = await input.boundingBox();
  note(`${tag}: with a keyboard in the way the name stays in view and nothing else happens`,
    box.y >= 0 && box.y + box.height < size.height * 0.42 && await page.evaluate(() => window.__game.phase) === 'summary' && await page.locator('.turn-me').isHidden() && await pauseCard(page).count() === 0);
  await page.keyboard.press('Enter');
  await page.setViewportSize(size);
  await page.waitForTimeout(400);
  note(`${tag}: what was typed is on the board, and is only text`, await mine() === '<b>RPmcv</b>' && (await board())[8].name === '<b>RPmcv</b>' && await page.locator('.verdict .is-mine span *').count() === 0, await mine());
  await shot('signed');
  await checkReach(page, `${tag}: signed`);
  const after = await loud(page).boundingBox();
  note(`${tag}: Again stays where it is`, Math.hypot(after.x - place.x, after.y - place.y) < 1);

  await button(page, 'Wrong name?').tap();
  await page.waitForTimeout(600);
  await button(page, 'Nana').tap();
  const now = await board();
  note(`${tag}: a wrong name is put right with one tap`, await mine() === 'Nana' && now.length === 10 && now[8].name === 'Nana' && !now.some(({ name }) => name.includes('RP')));

  await button(page, 'The bill ›').tap();
  await page.waitForTimeout(200);
  await shot('bill');
  await checkReach(page, `${tag}: the bill`);
  const bill = await page.evaluate(() => {
    const figure = (e) => Number(e.textContent.replace(/\D/g, ''));
    return { lines: [...document.querySelectorAll('.bill li b')].map(figure), sum: figure(document.querySelector('.sum b')), points: window.__game.summary.score.points, ten: document.querySelectorAll('.sheet .ten li').length };
  });
  note(`${tag}: the bill adds up, next to the ten best`, bill.lines.reduce((a, b) => a + b, 0) === bill.points && bill.sum === bill.points && bill.ten === 10, `${bill.lines.join(' + ')} = ${bill.sum}`);
  await button(page, 'Watch it').tap();
  await phase(page, 'replay');
  await page.waitForTimeout(500);
  await button(page, 'Skip').tap();
  await phase(page, 'summary');
  note(`${tag}: nobody is asked twice after a replay`, await mine() === 'Nana' && await names.count() === 0);

  await loud(page).tap();
  await phase(page, 'racing');
  await button(page, 'Pause').tap();
  await button(page, 'Give up').tap();
  await phase(page, 'summary');
  note(`${tag}: nobody is asked for a name to nothing`, await names.count() === 0 && await page.locator('.verdict strong').innerText().then((t) => /^0\s*points/.test(t)));
  await backToYard(page);
  note(`${tag}: the yard says who has to be beaten`, /Mia leads, 90,000/.test(await page.getByRole('button', { name: /^Where to/ }).innerText()));
  await page.getByRole('button', { name: /^Where to/ }).tap();
  await page.locator('.poster', { hasText: 'Forty Cars' }).getByRole('button', { name: /leads/ }).tap();
  await page.waitForTimeout(300);
  await shot('ten-best');
  await checkReach(page, `${tag}: ten best`);
  const all = await page.evaluate(() => [...document.querySelectorAll('.ten li')].map((e) => e.getBoundingClientRect()).every((r) => r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && r.height > 20));
  note(`${tag}: all ten fit on one screen`, all && await page.locator('.ten li').count() === 10);
  await button(page, 'Go there').tap();
  await loud(page).tap();
  await phase(page, 'racing');
  note(`${tag}: and go there goes there`, await page.evaluate(() => window.__game.stageRun?.layout.stage.id === 'forty_cars'));
  note(`${tag}: no console errors around the board`, issues.length === 0, issues.join(' | '));
  await phone.close();
}

/** The three that are nothing but a wheel: what there is to set, and what the thumbs do. */
async function checkRollers(browser) {
  const { phone, page, issues } = await openYard(browser);
  const fingers = await fingersOn(page);
  const { width, height } = FOLDED;
  for (const [i, id] of Object.keys(ROLLER_CATALOG).entries()) {
    const { name } = specOf(id);
    await button(page, 'Vehicle & parts').tap();
    await page.locator('.drawer .choice').nth(LINEUP.indexOf(id)).tap();
    note(`${name}: has a picture`, await page.locator('.drawer .choice[aria-checked="true"] img').evaluate(async (e) => { await e.decode().catch(() => {}); return e.src.includes('/vehicles/') && e.naturalWidth >= 100; }));
    await button(page, 'Parts').tap();
    note(`${name}: nothing to fit, and it says why`, await page.locator('.drawer .contents dd').count() === 6 && await page.getByRole('radio').count() === 0);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${shots}/roller-${i}-parts.png` });
    await button(page, 'Setup').tap();
    await checkReach(page, `${name}: setup`);
    await page.getByRole('radio', { name: /^By hand/ }).tap();
    const seen = [];
    for (let n = 0; n <= ROLLER_SLIDERS.length; n++) {
      seen.push(await page.getByRole('slider').getAttribute('aria-label'));
      await page.locator('.by-hand button').tap();
    }
    note(`${name}: only what does something can be set`, new Set(seen).size === ROLLER_SLIDERS.length && seen[0] === seen.at(-1), seen.slice(1).join(', '));
    await button(page, 'Done').tap();
    await loud(page).tap();
    await phase(page, 'racing');
    await uncovered(page);
    const car = () => page.evaluate(() => {
      const { physics: { vehicle }, track, judge } = window.__game;
      return { speed: vehicle.speedKmh, steer: vehicle.steer, lateral: track.locate(vehicle.position, judge.cursor).lateral, windups: vehicle.roller.counts?.windups ?? 0 };
    });
    await page.waitForFunction(() => window.__game.physics.vehicle.speedKmh > 25, null, { timeout: 15_000 });
    const before = await car();
    await fingers.press(1, 200, height - 110);
    await fingers.drag(1, 250, height - 110);
    await page.waitForTimeout(500);
    const right = await car();
    await fingers.drag(1, 150, height - 110);
    await page.waitForTimeout(700);
    const left = await car();
    await fingers.lift(1);
    note(`${name}: rolls off by itself and steers both ways`, right.steer > 0.1 && right.lateral > before.lateral && left.steer < -0.1, `${before.speed.toFixed(0)} km/h, ${right.steer.toFixed(2)} and ${left.steer.toFixed(2)}`);
    await page.waitForTimeout(600);
    await button(page, 'Pause').tap();
    await button(page, 'Start over').tap();
    await phase(page, 'racing');
    await page.waitForFunction(() => window.__game.stageRun.judge.phase === 'flight' && window.__game.physics.vehicle.airTimeSeconds > 0.4, null, { timeout: 40_000 });
    const low = await car();
    await fingers.press(2, width - 120, height - 130);
    for (const up of [30, 60, 80]) await fingers.drag(2, width - 120, height - 130 - up);
    await page.waitForTimeout(900);
    const high = await car();
    await page.screenshot({ path: `${shots}/roller-${i}-flight.png` });
    if (i === 0) note('the hint says what a wheel does in the air', /push up to bounce further/.test(await page.locator('.hint').innerText()));
    await fingers.lift(2);
    note(`${name}: pushing up in the air winds it up`, high.windups > low.windups + 0.4, `${(high.windups - low.windups).toFixed(1)} turns more`);
    await fastForward(page, 60);
    await page.locator('.claim').waitFor();
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${shots}/roller-${i}-claim.png` });
    await checkReach(page, `${name}: claim`);
    await backToYard(page);
  }
  // Nothing fits on a bike either, and that comes with a letter.
  await button(page, 'Vehicle & parts').tap();
  await page.getByRole('radio', { name: 'Trundle' }).tap();
  await button(page, 'Parts').tap();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${shots}/tricycle-parts.png` });
  note('asking for parts for a tricycle gets a letter', await page.locator('.drawer .refusal').isVisible() && await page.getByRole('radio').count() === 0);
  note('no console errors with rollers', issues.length === 0, issues.join(' | '));
  await phone.close();
}

/** What gets loaded, and what a browser may lack. */
async function checkStart(browser) {
  const phone = await newPhone(browser, FOLDED);
  const { page, issues, files } = await open(phone, '/', (p) => p.addInitScript(() => {
    // An iPhone: no way to ask for either.
    delete Element.prototype.requestFullscreen;
    delete ScreenOrientation.prototype.lock;
    delete window.requestIdleCallback;
  }));
  await page.locator('.boot-title .boot-start').tap({ timeout: 60_000 });
  await button(page, 'Launch').tap({ timeout: 40_000 });
  await button(page, 'Pause').tap({ timeout: 40_000 });
  await pauseCard(page).waitFor();
  note('plays without a whole screen, a lock or idle callbacks, as on an iPhone', issues.length === 0, issues.join(' | '));
  note('nothing meant for testing shows', await page.evaluate(() => !('__game' in window)) && await button(page, 'Numbers').count() === 0);
  await button(page, 'Give up').tap();
  await page.locator('.claim').waitFor();
  const own = files.filter((f) => /\/(desktop|ui)-|key-art/.test(f));
  note('a phone loads nothing meant for a computer', own.length === 0, own.join(' ') || `${files.length} files`);
  await page.close();

  const sulky = await open(phone, '/?debug', (p) => p.addInitScript(() => {
    Element.prototype.requestFullscreen = () => new Promise(() => {});
  }));
  await setOff(sulky.page);
  note('a browser that never answers about the whole screen holds nothing up', sulky.issues.length === 0, sulky.issues.join(' | '));
  await sulky.page.close();
  await phone.close();

  // Round corners and a camera hole, as the browser reports them.
  const notched = await newPhone(browser, FOLDED);
  const holed = await notched.newPage();
  const session = await notched.newCDPSession(holed);
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 48, leftMax: 48, right: 36, rightMax: 36, bottom: 21, bottomMax: 21 } });
  await holed.goto(`${base}/?debug`);
  await setOff(holed);
  const clear = await holed.evaluate(() => {
    const stop = document.querySelector('.stop').getBoundingClientRect();
    return { left: document.querySelector('.toll').getBoundingClientRect().left, right: innerWidth - stop.right };
  });
  note('keeps clear of the camera hole and round corners', clear.left >= 48 && clear.right >= 36, JSON.stringify(clear));
  await notched.close();

  const poor = await newPhone(browser, FOLDED);
  const noWebGl = await open(poor, '/', (p) => p.addInitScript(() => {
    const own = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : own.call(this, kind, ...rest); };
  }));
  await noWebGl.page.getByRole('alert').waitFor({ timeout: 60_000 });
  note('without WebGL 2 the player is told so', /WebGL 2/.test(await noWebGl.page.getByRole('alert').innerText()));
  await noWebGl.page.close();
  const cut = await open(poor, '/', (p) => p.route(/\/assets\/game-[^/]*\.js$/, (route) => route.abort()));
  await cut.page.getByRole('alert').waitFor({ timeout: 60_000 });
  note('a broken download is explained', /check your connection/i.test(await cut.page.getByRole('alert').innerText()));
  await cut.page.screenshot({ path: `${shots}/broken-download.png` });
  await poor.close();

  const computer = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const pc = await open(computer, '/?debug');
  await phase(pc.page, 'garage');
  const foreign = pc.files.filter((f) => /\/phone-/.test(f));
  note('a computer loads nothing meant for a phone', foreign.length === 0, foreign.join(' ') || `${pc.files.length} files`);
  await pc.page.close();
  const forced = await open(computer, '/?debug&ui=phone');
  await forced.page.getByText('Tap to start').waitFor({ timeout: 60_000 });
  note('?ui=phone shows a computer the phone version', true);
  await computer.close();
}

/** Turned, folded, and out of sight, all in the middle of a run. */
async function checkChanges(browser) {
  const phone = await newPhone(browser, UPRIGHT);
  const { page, issues } = await open(phone);
  await page.locator('.boot-title .boot-start').waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1600);
  await page.screenshot({ path: `${shots}/upright-title.png` });
  await page.locator('.boot-title .boot-start').tap();
  await phase(page, 'garage');
  await page.locator('#boot').waitFor({ state: 'hidden' });
  await page.locator('.boot-wipe').waitFor({ state: 'detached' });
  await page.screenshot({ path: `${shots}/upright.png` });
  note('a phone held upright gets the opening, then is asked to turn', await page.evaluate(() => { const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return e?.closest('.turn-me') != null; }));
  await page.setViewportSize(FOLDED);
  await page.locator('.turn-me').waitFor({ state: 'hidden' });
  await button(page, 'Launch').tap();
  await phase(page, 'racing');
  await uncovered(page);
  await page.waitForTimeout(700);

  const carryOn = async (label) => {
    const spot = await page.evaluate(() => window.__game.judge.elapsed);
    await button(page, 'Carry on').tap();
    await page.waitForFunction((t) => window.__game.judge.elapsed > t + 0.3, spot, { timeout: 15_000 });
    note(`${label}, and Carry on goes on from there`, await pauseCard(page).count() === 0);
  };
  await page.setViewportSize(UPRIGHT);
  await pauseCard(page).waitFor();
  note('turning it upright stops the run and asks again', await isStill(page) && await page.locator('.turn-me').isVisible());
  await page.setViewportSize(FOLDED);
  await page.locator('.turn-me').waitFor({ state: 'hidden' });
  await carryOn('turned back');

  await page.setViewportSize(OPENED);
  await pauseCard(page).waitFor();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${shots}/unfolded-mid-run.png` });
  const picture = await page.evaluate(() => {
    const { clientWidth, clientHeight } = window.__game.renderer.domElement;
    return [clientWidth, clientHeight].join('x');
  });
  note('unfolding stops the run and says why', /New screen/.test(await pauseCard(page).innerText()) && picture === '692x717', picture);
  await carryOn('unfolded');
  await page.setViewportSize(FOLDED);
  await pauseCard(page).waitFor();
  await carryOn('folded');

  await page.setViewportSize({ width: 892, height: 300 });
  await page.waitForTimeout(400);
  note('an address bar does not stop the run', await pauseCard(page).count() === 0 && !(await isStill(page)));
  await page.setViewportSize(FOLDED);

  const hide = (isHidden) => page.evaluate((h) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    document.dispatchEvent(new Event('visibilitychange'));
  }, isHidden);
  await hide(true);
  note('another app in front stops the run', await isStill(page));
  await hide(false);
  note('and it waits for the player', /Welcome back/.test(await pauseCard(page).innerText()));
  await carryOn('back from another app');

  await button(page, 'Pause').tap();
  await button(page, 'Two sides').tap();
  await button(page, 'Carry on').tap();
  await page.waitForFunction(() => window.__game.resumeIn <= 0);
  const fingers = await fingersOn(page);
  await fingers.press(1, 780, 250);
  await page.waitForTimeout(300);
  const steer = await page.evaluate(() => window.__game.physics.vehicle.steer);
  await fingers.lift(1);
  note('Two sides steers to the side that is held', steer > 0.1, steer.toFixed(2));
  await button(page, 'Pause').tap();
  await button(page, 'Give up').tap();
  await phase(page, 'summary');
  const aim = () => page.evaluate(() => { const { screenShift, screenLift } = window.__game.rig.orbit; return [screenShift, screenLift].map((n) => n.toFixed(2)).join(' '); });
  const beside = await aim();
  await page.setViewportSize(OPENED);
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${shots}/unfolded-claim.png` });
  const below = await aim();
  await page.setViewportSize(FOLDED);
  await page.waitForTimeout(400);
  note('the wreck moves clear of the claim when the phone is opened, and back', below !== beside && (await aim()) === beside, `${beside} -> ${below}`);
  // Pictures are still being fetched ahead, one by one, and a reload would cut one off.
  await page.evaluate(async () => {
    const loaded = () => performance.getEntriesByType('resource').length;
    for (let seen = -1; seen !== loaded();) {
      seen = loaded();
      await new Promise((r) => setTimeout(r, 800));
    }
  });
  await page.reload();
  note('and the steering is remembered', await page.evaluate(() => JSON.parse(localStorage.getItem('write-off-ridge:phone')).scheme) === 'sides');
  note('no console errors while it changed', issues.length === 0, issues.join(' | '));
  await phone.close();
}

/** Phones take the graphics away from games in the background. */
async function checkLost(browser) {
  const phone = await newPhone(browser, FOLDED);
  const { page, issues } = await open(phone);
  await setOff(page);
  await page.waitForTimeout(500);
  const lose = () => page.evaluate(() => window.__game.renderer.getContext().getExtension('WEBGL_lose_context').loseContext());
  const wayBack = page.getByText('The picture fell off the wall');
  await lose();
  await wayBack.waitFor({ timeout: 5000 });
  await button(page, 'Carry on').waitFor({ timeout: 60_000 });
  await page.screenshot({ path: `${shots}/way-back.png` });
  await button(page, 'Carry on').tap();
  await phase(page, 'racing');
  await uncovered(page);
  note('graphics lost in a run come back at the same place', await page.evaluate(() => window.__game.stageRun?.layout.stage.id === 'forty_cars'));
  await button(page, 'Pause').tap();
  await button(page, 'Give up').tap();
  await button(page, 'Garage').tap();
  await phase(page, 'garage');
  await uncovered(page);
  await button(page, 'Next machine').tap();
  const chosen = await page.evaluate(() => window.__game.config.modelId);
  const next = await page.getByRole('button', { name: /^Where to/ }).getAttribute('aria-label');
  await lose();
  await wayBack.waitFor({ timeout: 5000 });
  await button(page, 'Carry on').tap({ timeout: 60_000 });
  await phase(page, 'garage');
  await uncovered(page);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${shots}/back-in-the-yard.png` });
  note('graphics lost in the yard come back with the machine that stood there', await page.evaluate(() => window.__game.config.modelId) === chosen, chosen);
  note('and with the same place to go to', /Forty Cars/.test(next) && await page.getByRole('button', { name: /^Where to/ }).getAttribute('aria-label') === next, next);
  note('only one picture and one set of screens is left', await page.evaluate(() => document.querySelectorAll('#stage canvas').length === 1 && document.querySelectorAll('.phone-ui').length === 1));
  await lose();
  await button(page, 'Carry on').waitFor({ timeout: 60_000 });
  await lose();
  await page.getByRole('alert').waitFor({ timeout: 5000 });
  note('a phone that keeps doing it gets a way out', /We lost the picture/.test(await page.getByRole('alert').innerText()));
  const quiet = issues.filter((issue) => !/context lost/i.test(issue));
  note('no other console errors', quiet.length === 0, quiet.join(' | '));
  await phone.close();
}

/** In the garage, by way of the opening. */
async function openYard(browser, size = FOLDED) {
  const phone = await newPhone(browser, size);
  const { page, issues } = await open(phone);
  await enter(page);
  return { phone, page, issues };
}

async function backToYard(page) {
  await button(page, 'Garage').tap();
  await phase(page, 'garage');
  await uncovered(page);
}

/** Every machine, picked with a finger and launched. */
async function checkMachines(browser) {
  const { phone, page, issues } = await openYard(browser);
  const failed = [];
  for (const id of LINEUP) {
    await button(page, 'Vehicle & parts').tap();
    await page.locator('.drawer .choice').nth(LINEUP.indexOf(id)).tap();
    await button(page, 'Done').tap();
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${shots}/machine-${id}.png` });
    await loud(page).tap();
    await phase(page, 'racing');
    await uncovered(page);
    const ended = await fastForward(page, 60);
    await page.locator('.claim').waitFor();
    const run = await page.evaluate(() => ({ id: window.__game.summary?.config.modelId, meters: window.__game.summary?.telemetry.distanceMeters }));
    if (ended !== 'summary' || run.id !== id || !(run.meters > 50)) failed.push(`${specOf(id).name}: ${ended}, ${JSON.stringify(run)}`);
    await backToYard(page);
  }
  note(`all ${LINEUP.length} machines drive a jump to its claim`, failed.length === 0, failed.join('; '));
  note('no console errors with any of them', issues.length === 0, issues.join(' | '));
  await phone.close();
}

/** Every place, picked with a finger, driven to some end and remembered. */
async function checkPlaces(browser) {
  const { phone, page, issues } = await openYard(browser);
  const failed = [];
  const all = [...STAGES.map(({ id, name }) => ({ id, name, tab: /^Jumps/ })), ...COURSES.map(({ id, name }, i) => ({ id: i === 0 ? null : id, name, tab: /^The long way/ })), ...CRASH_TESTS.map(({ id, name }) => ({ id, name, tab: /^Crash tests/ }))];
  for (const { id, name, tab } of all) {
    await page.getByRole('button', { name: /^Where to/ }).tap();
    await page.getByRole('button', { name: tab }).tap();
    await page.locator('.poster', { has: page.locator('b', { hasText: name }) }).tap();
    await loud(page).tap();
    await phase(page, 'racing');
    await uncovered(page);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${shots}/place-${id ?? 'downhill'}.png` });
    const ended = await fastForward(page, 240);
    await page.locator('.claim').waitFor();
    const run = await page.evaluate((stage) => {
      const { summary, config } = window.__game;
      const save = JSON.parse(localStorage.getItem('write-off-ridge:v1'));
      const kept = summary?.crash ? save.crashRecords[stage]?.points : summary?.stage ? save.stageRecords[stage]?.points : (stage ? save.courseRecords[stage] : save.records)?.[config.modelId]?.bestMeters;
      return { at: summary?.crash?.report.spec.id ?? summary?.stage?.report.stage.id ?? summary?.courseId ?? null, kept };
    }, id);
    if (ended !== 'summary' || (id !== null && run.at !== id) || !Number.isFinite(run.kept)) failed.push(`${name}: ${ended}, ${JSON.stringify(run)}`);
    await page.waitForTimeout(250);
    for (const thing of (await whatIsInTheWay(page)).found) failed.push(`claim at ${name}: ${thing}`);
    await page.screenshot({ path: `${shots}/place-${id ?? 'downhill'}-claim.png` });
    await backToYard(page);
  }
  note(`all ${all.length} places are driven and remembered`, failed.length === 0, failed.join('; '));
  note('no console errors anywhere', issues.length === 0, issues.join(' | '));
  await phone.close();
}

/** A crash test with a thumb on the glass, and the one button there is. */
async function checkCrash(browser) {
  for (const [size, label] of [[FOLDED, 'folded'], [OPENED, 'opened']]) {
    const { phone, page, issues } = await openYard(browser, size);
    await page.getByRole('button', { name: /^Where to/ }).tap();
    await page.getByRole('button', { name: /^Crash tests/ }).tap();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${shots}/crash-${label}-places.png` });
    for (const thing of (await whatIsInTheWay(page)).found) note(`${label}, where to: ${thing}`, false);
    await page.locator('.poster').first().tap();
    await page.evaluate(() => { window.__game.driver = null; });
    await loud(page).tap();
    await phase(page, 'racing');
    await uncovered(page);
    const airbag = page.locator('.airbag');
    await page.waitForTimeout(300);
    const before = await page.evaluate(() => ({ kmh: Math.round(window.__game.physics.vehicle.speedKmh), x: window.__game.physics.vehicle.position.x }));
    // A thumb on the left half, slid to the left.
    const y = size.height - 90;
    const fingers = await fingersOn(page);
    await fingers.press(1, 130, y);
    for (let x = 121; x >= 76; x -= 9) await fingers.drag(1, x, y);
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => window.__game.physics.vehicle.position.x);
    note(`${label}: it goes by itself and a thumb steers it`, before.kmh > 70 && after < before.x - 0.3, `${before.kmh} km/h, ${before.x.toFixed(1)} to ${after.toFixed(1)} m`);
    await page.screenshot({ path: `${shots}/crash-${label}-drive.png` });
    await page.waitForFunction(() => window.__game.crashRun.judge.phase !== 'drive', null, { timeout: 15000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${shots}/crash-${label}-crash.png` });
    const button = await airbag.boundingBox();
    await fingers.press(2, button.x + button.width / 2, button.y + button.height / 2);
    note(`${label}: the airbag is a big button that works with the other thumb still steering`, button.width > 110 && button.x + button.width <= size.width && await page.evaluate(() => !window.__game.crashRun.judge.hasAirbag), JSON.stringify(button));
    await fingers.lift(2);
    await fingers.lift(1);
    await fastForward(page, 150);
    await page.locator('.claim').waitFor();
    await page.waitForTimeout(400);
    const rounds = await page.evaluate(() => window.__game.summary.crash.report.rounds.length);
    note(`${label}: three rounds, one claim`, rounds === 3, String(rounds));
    await page.screenshot({ path: `${shots}/crash-${label}-claim.png` });
    await loud(page).tap();
    await phase(page, 'racing');
    note(`${label}: Again starts over`, await page.evaluate(() => window.__game.crashRun.rounds.length === 0));
    note(`${label}: no console errors in a crash test`, issues.length === 0, issues.join(' | '));
    await phone.close();
  }
}

async function checkLeaks(browser) {
  const phone = await newPhone(browser, FOLDED);
  const { page, issues } = await open(phone);
  await setOff(page);
  const memory = () => page.evaluate(() => ({ ...window.__game.renderer.info.memory }));
  const again = async () => {
    await fastForward(page, 60);
    await page.locator('.claim').waitFor();
    await page.waitForTimeout(300);
    await loud(page).tap();
    await phase(page, 'racing');
    await page.waitForTimeout(300);
  };
  for (let i = 0; i < 3; i++) await again();
  const first = await memory();
  for (let i = 0; i < 12; i++) await again();
  const last = await memory();
  note('Again, twelve times over, leaves GPU memory flat', last.geometries <= first.geometries + 2 && last.textures <= first.textures + 1,
    `geometries ${first.geometries}->${last.geometries}, textures ${first.textures}->${last.textures}`);

  const trips = [];
  for (let i = 0; i < 4; i++) {
    await fastForward(page, 60);
    await page.locator('.claim').waitFor();
    await backToYard(page);
    await page.getByRole('button', { name: /^Where to/ }).tap();
    await page.locator('.poster', { hasText: i % 2 ? 'Forty Cars' : 'Low Tide' }).tap();
    await loud(page).tap();
    await phase(page, 'racing');
    await uncovered(page);
    await page.waitForTimeout(300);
    trips.push(await memory());
  }
  note('going back and forth does too', trips[3].geometries <= trips[1].geometries + 2 && trips[3].textures <= trips[1].textures + 1, trips.map((m) => `${m.geometries}/${m.textures}`).join(' -> '));
  note('no console errors over all that', issues.length === 0, issues.join(' | '));
  await phone.close();
}

const PARTS = {
  folded: (browser) => checkPlay(browser, FOLDED, 'folded'),
  opened: (browser) => checkPlay(browser, OPENED, 'opened'),
  board: async (browser) => {
    await checkBoard(browser, FOLDED, 'folded');
    await checkBoard(browser, OPENED, 'opened');
  },
  start: checkStart,
  changes: checkChanges,
  lost: checkLost,
  machines: checkMachines,
  rollers: checkRollers,
  places: checkPlaces,
  crash: checkCrash,
  leaks: checkLeaks,
};
if (part !== 'all' && !(part in PARTS)) throw new Error(`Unknown part: ${part}`);
const browser = await launchBrowser();
try {
  for (const [name, check] of Object.entries(PARTS)) {
    if (part !== 'all' && part !== name) continue;
    console.log(`\n${name}`);
    // One that gets stuck must not keep the rest from being looked at.
    await check(browser).catch((error) => note(`${name} runs to the end`, false, error.message.split('\n').slice(0, 2).join(' ')));
  }
} finally {
  await browser.close();
}
console.log(problems.length ? `\n${problems.length} problem(s)` : '\nAll good');
process.exitCode = problems.length ? 1 : 0;
