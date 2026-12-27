// Pre-deploy gate for the phone version. Start `npm run preview` first, then:
//   node scripts/verify-phone.mjs [http://localhost:4173] [folded|opened|start|changes|lost|machines|places|leaks]
// Plays with touches only, on a page the size of a folding phone. Nothing here says how fast a real phone is.
// `folded` and `opened` play from the first screen to the yard and back, on the small screen and the large one.
// `start` is about what gets loaded and what a browser may lack, `changes` about turning, folding and leaving the
// page in the middle of a run, `lost` about the graphics being taken away. `machines` takes all of them for a drive,
// `places` goes everywhere, `leaks` watches memory. `all`, or nothing, is everything, one after the other.
import { mkdirSync } from 'node:fs';
import { LINEUP, specOf } from '../src/shared/vehicle-catalog.ts';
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
const uncovered = (page) => page.waitForFunction(() => !document.querySelector('#ui > .cover:not([hidden])'), null, { timeout: 40_000 });
const pauseCard = (page) => page.getByRole('dialog', { name: 'Paused' });
const isStill = (page) => page.evaluate(async () => {
  const { judge } = window.__game;
  const before = judge.elapsed;
  await new Promise((r) => setTimeout(r, 400));
  return judge.elapsed === before;
});

/** From the first screen to a rolling car. */
async function setOff(page) {
  await page.locator('.lobby .loud').tap({ timeout: 60_000 });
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
async function checkReach(page, label) {
  const bad = await page.evaluate((least) => {
    const seen = [...document.querySelectorAll('#ui button, #ui input, .photos canvas')].filter((e) => {
      if (!e.getClientRects().length) return false;
      const cover = [...document.querySelectorAll('.cover:not([hidden])')].at(-1);
      return !cover || cover.contains(e);
    });
    const name = (e) => (e.getAttribute('aria-label') || e.textContent || e.className || e.tagName).slice(0, 24);
    const found = [];
    for (const [i, e] of seen.entries()) {
      const r = e.getBoundingClientRect();
      if (e.tagName !== 'CANVAS' && Math.min(r.width, r.height) < least) found.push(`${name(e)} is ${Math.round(r.width)}x${Math.round(r.height)}`);
      const scrolls = e.closest('.row, .posters');
      if (!scrolls && (r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5)) found.push(`${name(e)} is off the screen`);
      for (const other of seen.slice(i + 1)) {
        const o = other.getBoundingClientRect();
        if (r.left < o.right - 1 && o.left < r.right - 1 && r.top < o.bottom - 1 && o.top < r.bottom - 1) found.push(`${name(e)} overlaps ${name(other)}`);
      }
    }
    return { count: seen.length, found };
  }, FINGER_PX);
  note(`${label}: every control can be hit with a thumb`, bad.count > 0 && bad.found.length === 0, bad.found.join('; ') || `${bad.count} of them`);
}

/** The whole way round, with nothing but touches. */
async function checkPlay(browser, size, tag) {
  const phone = await newPhone(browser, size);
  const { page, issues } = await open(phone);
  const shot = (name) => page.screenshot({ path: `${shots}/${tag}-${name}.png` });
  await page.locator('.lobby .choice').first().waitFor();
  note('the first screen says where the other machines are', /other 17 machines wait in the Yard/.test(await page.locator('.lobby').innerText()));
  await page.locator('.lobby .loud').waitFor({ timeout: 60_000 });
  await checkReach(page, 'first screen');
  await page.getByRole('radio', { name: 'Breadbox' }).tap();
  await shot('lobby');
  await setOff(page);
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
    const watch = () => {
      if (g.stageRun.judge.phase !== 'flight' || !g.physics.vehicle.isAirborne) return;
      window.__turned = g.stunts.pitch / (Math.PI * 2);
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
    const { stunts, stage } = window.__game.summary;
    return { stunts: stunts.map((s) => s.label), cleared: stage.report.cleared, turned: window.__turned };
  });
  note('one short flick down turns the car over backwards', run.turned > 0.75, `${run.turned.toFixed(2)} turns before it touched anything, ${run.stunts.join(', ')}`);
  note('nothing is shouted over the claim', await page.locator('.shout').innerText() === '');
  await page.waitForTimeout(900);
  await shot('claim');
  await checkReach(page, 'claim');
  note('the claim says what was cleared', (await page.locator('.verdict').innerText()).includes(`${run.cleared} of 40`));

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

  await button(page, 'Yard').tap();
  await phase(page, 'garage');
  await uncovered(page);
  note('nor over the yard', await page.locator('.shout').innerText() === '');
  await page.waitForTimeout(1200);
  await shot('yard');
  await checkReach(page, 'yard');
  await button(page, 'Next machine').tap();
  note('the arrows change the machine', await page.evaluate(() => window.__game.config.modelId) === LINEUP[LINEUP.indexOf('micro_van') + 1]);
  await button(page, 'Change something').tap();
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

/** What gets loaded, and what a browser may lack. */
async function checkStart(browser) {
  const phone = await newPhone(browser, FOLDED);
  const { page, issues, files } = await open(phone, '/', (p) => p.addInitScript(() => {
    // An iPhone: no way to ask for either.
    delete Element.prototype.requestFullscreen;
    delete ScreenOrientation.prototype.lock;
    delete window.requestIdleCallback;
  }));
  await page.locator('.lobby .loud').tap({ timeout: 60_000 });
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
  await forced.page.locator('.lobby').waitFor();
  note('?ui=phone shows a computer the phone version', true);
  await computer.close();
}

/** Turned, folded, and out of sight, all in the middle of a run. */
async function checkChanges(browser) {
  const phone = await newPhone(browser, UPRIGHT);
  const { page, issues } = await open(phone);
  await page.locator('.turn-me').waitFor();
  await page.screenshot({ path: `${shots}/upright.png` });
  note('a phone held upright is asked to turn', await page.locator('.turn-me').isVisible());
  await page.setViewportSize(FOLDED);
  await page.locator('.turn-me').waitFor({ state: 'hidden' });
  await setOff(page);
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
  await button(page, 'Yard').tap();
  await phase(page, 'garage');
  await uncovered(page);
  await button(page, 'Next machine').tap();
  const chosen = await page.evaluate(() => window.__game.config.modelId);
  await lose();
  await wayBack.waitFor({ timeout: 5000 });
  await button(page, 'Carry on').tap({ timeout: 60_000 });
  await phase(page, 'garage');
  await uncovered(page);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${shots}/back-in-the-yard.png` });
  note('graphics lost in the yard come back with the machine that stood there', await page.evaluate(() => window.__game.config.modelId) === chosen, chosen);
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

/** Somebody who has been here before goes straight to the yard. */
async function openYard(browser) {
  const phone = await newPhone(browser, FOLDED);
  const { page, issues } = await open(phone);
  await setOff(page);
  await page.reload();
  await page.locator('.lobby').getByRole('button', { name: 'Yard' }).tap({ timeout: 60_000 });
  await phase(page, 'garage');
  await uncovered(page);
  return { phone, page, issues };
}

async function backToYard(page) {
  await button(page, 'Yard').tap();
  await phase(page, 'garage');
  await uncovered(page);
}

/** Every machine, picked with a finger and launched. */
async function checkMachines(browser) {
  const { phone, page, issues } = await openYard(browser);
  const failed = [];
  for (const id of LINEUP) {
    await button(page, 'Change something').tap();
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
  const all = [...STAGES.map(({ id, name }) => ({ id, name, tab: /^Jumps/ })), ...COURSES.map(({ id, name }, i) => ({ id: i === 0 ? null : id, name, tab: /^The long way/ }))];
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
      const kept = summary?.stage ? save.stageRecords[stage]?.points : (stage ? save.courseRecords[stage] : save.records)?.[config.modelId]?.bestMeters;
      return { at: summary?.stage?.report.stage.id ?? summary?.courseId ?? null, kept };
    }, id);
    if (ended !== 'summary' || (id !== null && run.at !== id) || !Number.isFinite(run.kept)) failed.push(`${name}: ${ended}, ${JSON.stringify(run)}`);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${shots}/place-${id ?? 'downhill'}-claim.png` });
    await backToYard(page);
  }
  note(`all ${all.length} places are driven and remembered`, failed.length === 0, failed.join('; '));
  note('no console errors anywhere', issues.length === 0, issues.join(' | '));
  await phone.close();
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
  start: checkStart,
  changes: checkChanges,
  lost: checkLost,
  machines: checkMachines,
  places: checkPlaces,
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
