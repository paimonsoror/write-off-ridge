// Pre-deploy gate for the production bundle. Start `npm run preview` first, then:
//   node scripts/verify-build.mjs [http://localhost:4173] [play|start|jumps|crash|board|leaks|fps|courses] [a|b|c|d]
// `play` checks assets, console, launch by click and keyboard, survival stages, courses and leaks.
// `jumps` is only the part of `play` with the survival stages and the rides, `leaks` only the one about memory,
// `crash` only the crash tests, `start` only the one about browsers that lack something.
// `fps` measures frame rate and needs a quiet computer, `courses` only that on the courses after the first.
// `all`, or nothing, is everything, one after the other. The letter picks a graphics style, as ?look= does.
import { mkdirSync } from 'node:fs';
import { freemem } from 'node:os';
import { LINEUP } from '../src/shared/vehicle-catalog.ts';
import { CRASH_TESTS } from '../src/crash/plan.ts';
import { COURSES } from '../src/track/courses/index.ts';
import { launchBrowser } from './browser.mjs';

const base = process.argv[2] ?? 'http://localhost:4173';
const part = process.argv[3] ?? 'all';
const look = process.argv[4];
if (!['all', 'play', 'start', 'jumps', 'crash', 'board', 'leaks', 'fps', 'courses'].includes(part)) throw new Error(`Unknown part: ${part}`);
const shots = '.shots/verify';
/** With less memory free than this, checks run one after another. A game with its browser takes about one gigabyte. */
const SPARE_BYTES = 5.5 * 2 ** 30;
mkdirSync(shots, { recursive: true });
const problems = [];
const note = (label, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) problems.push(label);
};

const EXPECTED_TYPE = { js: /javascript/, css: /css/, svg: /svg/, woff2: /font|octet/, woff: /font|octet/, wasm: /wasm/, png: /png/, webp: /webp/, glb: /gltf|octet/, jpg: /jpeg/ };

/** Opens a page and records anything that would be a red line in the console or network tab. */
async function open(browser, path, size, ready = (page) => page.getByRole('button', { name: /^launch/i }).first(), prepare = async () => {}) {
  const page = await browser.newPage({ viewport: size });
  await prepare(page);
  const issues = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) issues.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => issues.push(`exception: ${e.message}`));
  page.on('requestfailed', (r) => issues.push(`request failed: ${r.url()}`));
  let requests = 0;
  page.on('response', (r) => {
    const url = new URL(r.url());
    if (!url.protocol.startsWith('http')) return;
    requests++;
    if (r.status() >= 400) issues.push(`http ${r.status()}: ${url.pathname}`);
    if (url.origin !== new URL(base).origin) issues.push(`external request: ${url.href}`);
    // The SPA rewrite answers missing files with index.html and a 200, so check the type too. A 304 carries none.
    const want = EXPECTED_TYPE[url.pathname.split('.').pop()];
    const type = r.headers()['content-type'] ?? '';
    if (want && r.status() === 200 && !want.test(type)) issues.push(`wrong type for ${url.pathname}: ${type}`);
  });
  await page.goto(look ? `${base}${path}${path.includes('?') ? '&' : '?'}look=${look}` : base + path, { waitUntil: 'load' });
  await ready(page).waitFor({ timeout: 40000 });
  return { page, issues, requests: () => requests };
}

const memory = (page) => page.evaluate(() => {
  const { memory, programs } = window.__game.renderer.info;
  return { geometries: memory.geometries, textures: memory.textures, programs: programs.length };
});
const phase = (page, name, timeout = 30000) => page.waitForFunction((n) => window.__game.phase === n, name, { timeout });

async function checkPlainLoad(browser) {
  const { page, issues, requests } = await open(browser, '/', { width: 1280, height: 720 }, (p) => p.locator('.boot-start'));
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${shots}/title.png` });
  await page.keyboard.press('Enter');
  const launch = page.getByRole('button', { name: /^launch/i }).first();
  await launch.waitFor({ timeout: 5000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${shots}/garage.png` });
  note('Enter leaves the title for the garage', await page.locator('.boot-start').count() === 0);
  const linked = await page.evaluate(async () => {
    const urls = [...document.querySelectorAll('meta[property="og:image"], link[rel="icon"], link[rel="preload"]')].map((e) => e.content ?? e.href);
    const bad = [];
    for (const url of new Set(urls)) {
      const r = await fetch(url);
      if (!r.ok || /html/.test(r.headers.get('content-type') ?? '')) bad.push(url);
    }
    return { count: new Set(urls).size, bad };
  });
  note('icon, preview image and preloads exist', linked.bad.length === 0, linked.bad.join(' ') || `${linked.count} files`);
  note('loads with no console errors, 404s or external requests', issues.length === 0, issues.join(' | ') || `${requests()} requests`);
  note('debug handle is not exposed by default', await page.evaluate(() => !('__game' in window)));
  await page.close();
}

async function checkPlayerInput({ page, issues }) {
  await page.evaluate(() => { window.__autopilot = window.__game.driver; window.__game.driver = null; });
  await page.getByRole('button', { name: /^launch/i }).first().click();
  await phase(page, 'racing');
  // In game time: next to the other checks a second of play can take several.
  const play = async (seconds) => {
    const until = (await page.evaluate(() => window.__game.judge.elapsed)) + seconds;
    await page.waitForFunction((t) => window.__game.judge.elapsed >= t, until, { timeout: 60000 });
  };
  await page.keyboard.down('KeyW');
  const began = Date.now();
  await play(3.5);
  const took = (Date.now() - began) / 1000;
  const fast = await page.evaluate(() => ({ d: window.__game.judge.distance, v: window.__game.physics.vehicle.speedKmh }));
  note('launch click and W key drive the car', fast.d > 15 && fast.v > 30, `${fast.d.toFixed(0)} m, ${fast.v.toFixed(0)} km/h in 3.5 s of play, ${took.toFixed(1)} s on the clock`);
  const lateral = () => page.evaluate(() => window.__game.track.locate(window.__game.physics.vehicle.position, window.__game.judge.cursor).lateral);
  const before = await lateral();
  await page.keyboard.down('KeyD');
  await play(0.7);
  await page.keyboard.up('KeyD');
  const after = await lateral();
  note('D steers right', after > before + 0.2, `${before.toFixed(1)} -> ${after.toFixed(1)} m`);
  await page.screenshot({ path: `${shots}/driving.png` });
  await page.keyboard.up('KeyW');
  const clock = () => page.evaluate(() => window.__game.judge.elapsed);
  await page.keyboard.press('KeyP');
  const stopped = await clock();
  await page.waitForTimeout(600);
  const still = await clock();
  await page.getByRole('button', { name: /^carry on/i }).click();
  await play(0.3);
  note('P stops the clock, and Carry on starts it again', still === stopped, `${stopped.toFixed(2)} -> ${still.toFixed(2)} -> ${(await clock()).toFixed(2)} s`);
  await page.keyboard.press('Escape');
  await phase(page, 'summary');
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${shots}/summary.png` });
  await page.getByRole('button', { name: /tweak/i }).first().click();
  await phase(page, 'garage');
  note('finish, summary, then Tweak & Retry returns to the garage', true);
  await page.evaluate(() => { window.__game.driver = window.__autopilot; });
  note('no console errors while playing', issues.length === 0, issues.join(' | '));
}

/** Runs the game forward without drawing, so a whole course takes seconds. */
const fastForward = (page, frames, until) => page.evaluate(([n, stop]) => {
  const g = window.__game;
  for (let i = 0; i < n && g.phase !== 'summary' && !(stop && g.phase === stop); i++) g.simulate(1 / 60);
  return g.phase;
}, [frames, until ?? null]);

async function checkCamerasAndReplay({ page, issues }) {
  await page.keyboard.press('Enter');
  await phase(page, 'racing');
  await fastForward(page, 900);
  const seen = [];
  for (let i = 0; i < 5; i++) {
    const mode = await page.evaluate(() => window.__game.cameraMode);
    seen.push(mode);
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${shots}/camera-${mode}.png` });
    await page.keyboard.press('KeyC');
  }
  note('C cycles through five cameras', new Set(seen).size === 5, seen.join(', '));

  // Throw the car sideways at speed to force a wreck, then watch it back.
  await page.evaluate(() => { window.__game.driver = () => ({ throttle: 1, brake: 0, steer: 1, handbrake: false }); });
  const ended = await fastForward(page, 60 * 90);
  note('a reckless run ends by itself', ended === 'summary', ended);
  const summary = await page.evaluate(() => {
    const s = window.__game.summary;
    return s && { outcome: s.outcome, canReplay: s.canReplay, stunts: s.stunts.map((x) => `${x.label} (${x.points})`) };
  });
  note('the run has a moment worth replaying', summary?.canReplay === true, JSON.stringify(summary));
  await page.keyboard.press('KeyV');
  await phase(page, 'replay');
  await page.waitForTimeout(1800);
  await page.screenshot({ path: `${shots}/replay.png` });
  await page.keyboard.press('KeyC');
  await page.keyboard.press('Escape');
  await phase(page, 'summary');
  note('replay plays and returns to the results', true);
  note('no console errors in cameras or replay', issues.length === 0, issues.join(' | '));
}

/** Picks a place on the wall by clicking. `kind` is the page it hangs on. */
/** Three goes by hand: signed with a click, signed by typing, not signed. The board has to survive a reload. */
async function checkBoard({ page, issues }) {
  await page.evaluate(() => { window.__autopilot = window.__game.driver; window.__game.driver = null; });
  const crash = async () => {
    await phase(page, 'racing');
    await page.keyboard.down('KeyW');
    await fastForward(page, 60 * 150);
    await page.keyboard.up('KeyW');
    await phase(page, 'summary');
    return page.evaluate(() => { const { score, board } = window.__game.summary; return { points: score.points, sum: score.lines.reduce((n, l) => n + l.points, 0), rank: board.rank, bill: document.querySelector('.sign-in')?.textContent ?? '' }; });
  };
  const board = page.getByRole('region', { name: 'The ten best' });
  await page.getByRole('button', { name: /^launch/i }).first().click();
  const first = await crash();
  note('a run by hand gets points, and the bill adds up', first.points > 0 && first.sum === first.points && first.rank === 1, `${first.points} points, lines come to ${first.sum}, No. ${first.rank}`);
  const silly = board.getByRole('group').getByRole('button').first();
  const name = await silly.textContent();
  await silly.click();
  note('one click on a name signs the board', (await board.textContent()).includes(name) && (await board.getByRole('textbox').count()) === 0, name);
  await page.keyboard.press('Enter');
  const second = await crash();
  const typed = '<b>Rrr</b>';
  await board.getByRole('textbox').click();
  await page.keyboard.type(typed);
  const isWaiting = (await page.evaluate(() => window.__game.phase)) === 'summary';
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  const isPlain = (await board.textContent()).includes(typed) && (await board.locator('b', { hasText: /^Rrr$/ }).count()) === 0;
  note('a typed name stays plain text, and typing an R is no restart', isWaiting && isPlain && (await page.evaluate(() => window.__game.phase)) === 'summary', `No. ${second.rank}`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${shots}/board.png` });
  await page.keyboard.press('Enter');
  await phase(page, 'racing');
  note('Enter is for another go, signed or not', true);
  // Anything still loading would count as a failed request.
  await page.waitForLoadState('networkidle');
  await page.reload();
  await page.getByRole('button', { name: /^launch/i }).first().waitFor({ timeout: 40000 });
  const leader = await page.getByText(/ leads, [\d,]+$/).first().textContent({ timeout: 5000 }).catch(() => 'nobody leads');
  note('the board is still there after a reload', leader.includes(Math.max(first.points, second.points).toLocaleString('en-US')), leader);
  note('no console errors around the board', issues.length === 0, issues.join(' | '));
}

async function goTo(page, name, kind = 'Downhill') {
  await page.getByRole('button', { name: /^where to/i }).click();
  await page.getByRole('radio', { name: new RegExp(`^${kind}`) }).click();
  await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
}

/** Two stages, picked by clicking: jump, get marked, watch it again, and home to the mountain. */
async function checkSurvival({ page, issues }) {
  for (const name of ['Fourteen Buses', 'Low Tide']) {
    await goTo(page, name, 'Jumps');
    await page.getByRole('button', { name: /^launch/i }).click();
    await phase(page, 'racing');
    await fastForward(page, 60 * 60);
    const report = await page.evaluate(() => {
      const { summary } = window.__game;
      const r = summary?.stage?.report;
      return r && { name: r.stage.name, cleared: r.cleared, meters: Math.round(r.jumpMeters), points: r.points, canReplay: summary.canReplay };
    });
    note(`${name}: a jump is flown and marked`, report?.name === name && report.meters > 20 && report.points > 0 && report.canReplay, JSON.stringify(report));
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${shots}/survival-${name.replace(/ /g, '-').toLowerCase()}.png` });
    await page.keyboard.press('KeyV');
    await phase(page, 'replay');
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await phase(page, 'summary');
    await page.getByRole('button', { name: /tweak/i }).first().click();
    await phase(page, 'garage');
  }
  note('the garage is back on the mountain', await page.evaluate(() => window.__game.stageRun === null));
  note('no console errors in survival', issues.length === 0, issues.join(' | '));
}

/** Three rounds of driving into things on purpose, in what is standing in the garage: the forms, the airbag, the sums, and the way back. */
async function checkCrashTest({ page, issues }) {
  for (const { id, name } of CRASH_TESTS) {
    await goTo(page, name, 'Crash tests');
    await page.getByRole('button', { name: /^launch/i }).click();
    await phase(page, 'racing');
    const seen = await page.evaluate(() => {
      const g = window.__game;
      const airbag = document.querySelector('.airbag');
      const seen = { times: 1, flown: 0, shown: 0, early: getComputedStyle(airbag).display !== 'none', bags: 0 };
      let had = true;
      for (let i = 0; i < 60 * 150 && g.phase !== 'summary'; i++) {
        g.simulate(1 / 60);
        const { judge } = g.crashRun;
        seen.times = Math.max(seen.times, judge.times);
        seen.flown = Math.max(seen.flown, g.physics.vehicle.airTimeSeconds);
        if (judge.canBlow && airbag.dataset.state === 'ready') seen.shown++;
        if (had && !judge.hasAirbag) seen.bags++;
        had = judge.hasAirbag;
      }
      return seen;
    });
    note(`${name}: forms, a crash and an airbag, every round`, seen.times === 5 && seen.flown > 0.3 && seen.shown > 30 && seen.bags === 3 && !seen.early, JSON.stringify(seen));
    const run = await page.evaluate((id) => {
      const { summary } = window.__game;
      const rounds = summary?.crash?.report.rounds;
      return rounds && { at: summary.crash.report.spec.id, rounds: rounds.map(({ accidents, times, points }) => [accidents, times, points]), total: summary.score.points, kept: JSON.parse(localStorage.getItem('write-off-ridge:v1')).crashRecords?.[id]?.points, canReplay: summary.canReplay };
    }, id);
    const isRight = run?.at === id && run.rounds.length === 3 && run.rounds.every(([a, t, p]) => a > 0 && a * t === p) && run.rounds.reduce((sum, [, , p]) => sum + p, 0) === run.total && run.kept === run.total && run.canReplay;
    note(`${name}: three rounds add up and are remembered`, isRight, JSON.stringify(run));
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${shots}/crash-${id}-claim.png` });
    const shown = await page.locator('.slip .total strong').textContent();
    note(`${name}: the claim says so`, shown.includes(run.total.toLocaleString('en-US')), shown);
    await page.keyboard.press('KeyV');
    await phase(page, 'replay');
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await phase(page, 'summary');

    // By hand: the airbag waits for a crash, giving up in the middle counts what there is, and Restart begins with the first round.
    await page.evaluate(() => { window.__game.testDriver = window.__game.driver; window.__game.driver = null; });
    await page.keyboard.press('Enter');
    await phase(page, 'racing');
    await page.keyboard.press('Space');
    await page.waitForTimeout(150);
    const early = await page.evaluate(() => ({ hasAirbag: window.__game.crashRun.judge.hasAirbag, flash: document.querySelector('.flash').textContent, kmh: window.__game.physics.vehicle.speedKmh }));
    note('no airbag before the crash, and no gas to find', early.hasAirbag && early.flash === 'Crash first' && early.kmh > 70, JSON.stringify(early));
    await page.keyboard.down('KeyA');
    await page.waitForFunction(() => window.__game.crashRun.judge.phase !== 'drive', null, { timeout: 15000 });
    await page.keyboard.up('KeyA');
    await page.waitForTimeout(400);
    await page.locator('.airbag').click({ force: true });
    note('a click sets it off', await page.evaluate(() => !window.__game.crashRun.judge.hasAirbag));
    // The next round, with the shortest tap on a key there can be.
    await page.waitForFunction(() => window.__game.crashRun.rounds.length === 1 && window.__game.phase === 'racing' && window.__game.crashRun.judge.phase === 'drive', null, { timeout: 45000 });
    await page.keyboard.down('KeyD');
    await page.waitForFunction(() => window.__game.crashRun.judge.canBlow, null, { timeout: 15000 });
    await page.keyboard.press('Space');
    await page.waitForTimeout(150);
    note('so does the quickest tap on Space', await page.evaluate(() => !window.__game.crashRun.judge.hasAirbag));
    await page.keyboard.up('KeyD');
    await page.keyboard.press('Escape');
    await phase(page, 'summary');
    const given = await page.evaluate(() => window.__game.summary.crash.report.rounds.length);
    await page.keyboard.press('KeyR');
    await phase(page, 'racing');
    const again = await page.evaluate(() => ({ ...window.__game.crashRun.progress }));
    note('giving up files the rounds there were, and Restart begins at the first', given === 2 && again.round === 1 && again.banked === 0 && again.times === 1, `${given}, ${JSON.stringify(again)}`);
    await page.evaluate(() => { window.__game.driver = window.__game.testDriver; });
    await page.keyboard.press('Escape');
    await phase(page, 'summary');
    await page.getByRole('button', { name: /tweak/i }).first().click();
    await phase(page, 'garage');
  }
  note('no console errors in a crash test', issues.length === 0, issues.join(' | '));
}

/** The tricycle, picked by clicking and ridden into the bumps far too fast: somebody has to come off. */
async function checkRides({ page, issues }) {
  await goTo(page, 'Write-Off Ridge');
  await page.getByRole('radio', { name: /tricycle/i }).click();
  await page.getByRole('button', { name: /^launch/i }).click();
  await phase(page, 'racing');
  await page.evaluate(() => {
    const g = window.__game;
    g.resetRun(undefined, { distanceMeters: 900, lateral: 0, speedKmh: 130 });
    g.driver = () => ({ throttle: 1, brake: 0, steer: 0.6, handbrake: false });
  });
  await fastForward(page, 60 * 60);
  const claim = await page.evaluate(() => {
    const { summary } = window.__game;
    return summary && { ride: summary.config.modelId, outcome: summary.outcome, stunts: summary.stunts.map((s) => s.label) };
  });
  note('a rider comes off and gets a claim of their own',
    claim?.ride === 'tricycle' && ['thrown', 'wrecked', 'overboard'].includes(claim.outcome) && claim.stunts.includes('Human cannonball'), JSON.stringify(claim));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${shots}/ride-claim.png` });
  await page.keyboard.press('KeyV');
  await phase(page, 'replay');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${shots}/ride-replay.png` });
  await page.keyboard.press('Escape');
  await phase(page, 'summary');
  note('no console errors on a ride', issues.length === 0, issues.join(' | '));
  await page.getByRole('button', { name: /tweak/i }).first().click();
  await phase(page, 'garage');
}

/** Every other way down, picked by clicking: driven to some end, and remembered. */
async function checkCourses({ page, issues }) {
  for (const { id, name } of COURSES.slice(1)) {
    await goTo(page, name);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${shots}/course-${id}-garage.png` });
    await page.getByRole('button', { name: /^launch/i }).click();
    await phase(page, 'racing');
    await page.screenshot({ path: `${shots}/course-${id}-start.png` });
    await fastForward(page, 60 * 240);
    const run = await page.evaluate(() => {
      const { summary } = window.__game;
      const { courseRecords } = JSON.parse(localStorage.getItem('write-off-ridge:v1'));
      const best = courseRecords?.[summary?.courseId]?.[window.__game.config.modelId]?.bestMeters;
      return summary && { course: summary.courseId, meters: Math.round(summary.telemetry.distanceMeters), outcome: summary.outcome, saved: best && Math.round(best) };
    });
    note(`${name} is driven and remembered`, run?.course === id && run.meters > 100 && run.saved === run.meters, JSON.stringify(run));
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${shots}/course-${id}-claim.png` });
    await page.getByRole('button', { name: /tweak/i }).first().click();
    await phase(page, 'garage');
  }
  note('no console errors on the other courses', issues.length === 0, issues.join(' | '));
}

/** Visits every place in turn, three times: whatever is left behind has to take its scenery with it. */
async function checkCourseLeaks({ page, issues }) {
  const trips = await page.evaluate(async (places) => {
    const g = window.__game;
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    const seen = [];
    for (let i = 0; i < 3; i++) {
      for (const id of places) {
        await g.travel(id);
        g.launch();
        for (let k = 0; k < 20; k++) await frame();
        g.enterGarage();
      }
      seen.push({ ...g.renderer.info.memory });
    }
    return seen;
  }, ['low_tide', ...CRASH_TESTS.map(({ id }) => id), ...COURSES.slice(1).map(({ id }) => id)]);
  const [, second, last] = trips;
  note('changing course leaves GPU memory flat', last.geometries <= second.geometries + 2 && last.textures <= second.textures + 1,
    trips.map((m) => `${m.geometries}/${m.textures}`).join(' -> '));
  note('no console errors while travelling', issues.length === 0, issues.join(' | '));
}

/** Browsers that lack something: the game starts without what it can do without, and otherwise says what is missing. */
async function checkOtherBrowsers(browser) {
  const size = { width: 1280, height: 720 };
  // Safari has never had it.
  const { page, issues } = await open(browser, '/?debug', size, undefined, (p) => p.addInitScript(() => {
    delete window.requestIdleCallback;
    delete window.cancelIdleCallback;
  }));
  await phase(page, 'garage');
  note('starts without requestIdleCallback, as in Safari', issues.length === 0, issues.join(' | '));
  await page.close();

  const notice = (p) => p.getByRole('alert').filter({ hasText: "It won't start" });
  const noWebGl = await open(browser, '/', size, notice, (p) => p.addInitScript(() => {
    const own = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : own.call(this, kind, ...rest); };
  }));
  note('without WebGL 2 the player is told so', /needs WebGL 2/.test(await notice(noWebGl.page).innerText()));
  await noWebGl.page.close();

  const noDownload = await open(browser, '/', size, notice, (p) => p.route(/\/assets\/game-[^/]*\.js$/, (route) => route.abort()));
  const text = await notice(noDownload.page).innerText();
  note('a broken download is not blamed on the graphics', /check your connection/i.test(text) && !/WebGL/.test(text), text.replace(/\s+/g, ' ').slice(0, 120));
  await noDownload.page.screenshot({ path: `${shots}/broken-download.png` });
  await noDownload.page.close();
}

/** A graphics driver that restarts takes the picture with it. The player is told, and can go on. */
async function checkLostPicture({ page, issues }) {
  if (await page.evaluate(() => window.__game.phase) !== 'garage') await page.getByRole('button', { name: /tweak/i }).click();
  await phase(page, 'garage');
  await page.getByRole('button', { name: /^launch/i }).click();
  await phase(page, 'racing');
  await page.waitForTimeout(1500);
  issues.length = 0;
  await page.evaluate(() => window.__game.renderer.getContext().getExtension('WEBGL_lose_context').loseContext());
  const notice = page.getByRole('alert').filter({ hasText: 'We lost the picture' });
  await notice.waitFor({ timeout: 5000 });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${shots}/lost-picture.png` });
  const quiet = issues.filter((issue) => !/context lost/i.test(issue));
  note('a restarted graphics driver is explained', quiet.length === 0, quiet.join(' | '));
  await notice.getByRole('button', { name: /try again/i }).click();
  await page.getByRole('button', { name: /^launch/i }).first().waitFor({ timeout: 90_000 });
  await phase(page, 'garage');
  note('and Try again brings the game back', true);
}

/** A trailer nothing has touched arrives on the claim with all its walls. */
async function checkTrailer({ page }) {
  await page.getByRole('radio', { name: /big dolores/i }).click();
  await page.getByRole('button', { name: /^launch/i }).click();
  await phase(page, 'racing');
  await page.waitForTimeout(1200);
  await page.keyboard.press('Escape');
  await phase(page, 'summary');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${shots}/trailer-claim.png` });
  const walls = await page.evaluate(() => window.__game.view.trailer.panels.map((p) => p.mesh.visible));
  note('an untouched trailer keeps its walls on the claim', walls.length > 0 && walls.every(Boolean), `${walls.filter(Boolean).length} of ${walls.length}`);
}

async function checkLeaks(browser) {
  const { page, issues } = await open(browser, '/?debug=autopilot', { width: 640, height: 400 });
  await page.keyboard.press('Enter');
  await phase(page, 'racing');
  await page.waitForTimeout(2500);
  const first = await memory(page);
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('KeyR');
    // Skip the countdown, then let the new run draw for a while.
    await fastForward(page, 600, 'racing');
    await phase(page, 'racing');
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(2000);
  const restarted = await memory(page);
  note('12 restarts leave GPU memory flat', restarted.geometries <= first.geometries + 2 && restarted.textures <= first.textures + 1,
    `geometries ${first.geometries}->${restarted.geometries}, textures ${first.textures}->${restarted.textures}`);

  // Cycle everything in the garage six times. Scenery drifting in and out of view moves the count a little, so
  // compare the most either half needed: a real leak grows with every lap. Some of a car is only drawn after a
  // few frames, so count once the picture has settled.
  // Hold the camera still first: scenery turning into view loads its geometry and looks like a leak.
  await page.evaluate(() => { window.__game.enterGarage(); window.__game.rig.frameOrbit({ spin: 0 }); });
  await page.waitForTimeout(1500);
  const lap = () => page.evaluate(async (ids) => {
    const g = window.__game;
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    for (const modelId of ids) { g.preview({ ...g.config, modelId }); await frame(); await frame(); }
    g.preview({ ...g.config, modelId: ids[0] });
    for (let i = 0; i < 20; i++) await frame();
    return { geometries: g.renderer.info.memory.geometries, textures: g.renderer.info.memory.textures };
  }, LINEUP);
  const most = async () => {
    const laps = [await lap(), await lap(), await lap()];
    return { geometries: Math.max(...laps.map((l) => l.geometries)), textures: Math.max(...laps.map((l) => l.textures)) };
  };
  await lap();
  const lap1 = await most();
  const lap2 = await most();
  note('switching cars leaves GPU memory flat', lap2.geometries <= lap1.geometries && lap2.textures <= lap1.textures,
    `geometries ${lap1.geometries}->${lap2.geometries}, textures ${lap1.textures}->${lap2.textures}`);
  note('no console errors during restarts', issues.length === 0, issues.join(' | '));
  await page.close();
}

/** How fast an empty page ticks right now. No game can beat that, and a busy computer drags it below 60. */
async function browserBeat(browser, size) {
  const page = await browser.newPage({ viewport: size });
  await page.setContent('<body style="background:#234"></body>');
  await page.waitForTimeout(500);
  const beat = await page.evaluate(() => new Promise((resolve) => {
    const times = [];
    let last = performance.now();
    const tick = (now) => {
      times.push(now - last);
      last = now;
      if (times.length < 240) return requestAnimationFrame(tick);
      times.splice(0, 5);
      const sorted = [...times].sort((a, b) => a - b);
      resolve({ fps: 1000 / (times.reduce((a, b) => a + b) / times.length), p95: sorted[Math.floor(sorted.length * 0.95)] });
    };
    requestAnimationFrame(tick);
  }));
  await page.close();
  return beat;
}

async function checkFrameRate(browser, size, seconds, camera = 'chase', ride = null, course = null) {
  const beat = await browserBeat(browser, size);
  const { page, issues } = await open(browser, '/?debug=autopilot', size);
  await page.evaluate(([mode, modelId, course]) => {
    window.__game.cameraMode = mode;
    if (modelId) window.__game.preview({ ...window.__game.config, modelId });
    // Launching goes wherever the garage says.
    window.__game.stageId = course;
  }, [camera, ride, course]);
  await page.keyboard.press('Enter');
  await phase(page, 'racing');
  const stats = await page.evaluate((ms) => new Promise((resolve) => {
    const g = window.__game;
    const times = [];
    let maxCalls = 0, maxTris = 0, last = performance.now();
    const end = last + ms;
    const tick = (now) => {
      times.push(now - last);
      last = now;
      maxCalls = Math.max(maxCalls, g.renderer.info.render.calls);
      maxTris = Math.max(maxTris, g.renderer.info.render.triangles);
      if (g.phase === 'summary') g.launch();
      if (now < end) return requestAnimationFrame(tick);
      times.shift();
      const sorted = [...times].sort((a, b) => a - b);
      resolve({
        fps: 1000 / (times.reduce((a, b) => a + b) / times.length),
        p95: sorted[Math.floor(sorted.length * 0.95)],
        worst: sorted.at(-1),
        maxCalls, maxTris, pixelRatio: g.renderer.getPixelRatio(), distance: g.judge.distance, course: g.course.id,
      });
    };
    requestAnimationFrame(tick);
  }), seconds * 1000);
  await page.screenshot({ path: `${shots}/fps-${size.width}${ride ? `-${ride}` : ''}${course ? `-${course}` : ''}.png` });
  const steady = beat.fps > 50 && stats.fps > Math.min(57, beat.fps - 1.5) && stats.p95 < Math.max(20, beat.p95 + 2);
  note(`keeps up with the browser at ${size.width}x${size.height}, ${camera} camera${ride ? `, ${ride}` : ''}${course ? `, ${course}` : ''}`, steady && stats.course === course,
    `${stats.fps.toFixed(1)} fps, empty page ${beat.fps.toFixed(1)}${beat.fps > 50 ? '' : ' (computer too busy to measure)'}, p95 ${stats.p95.toFixed(1)} ms, worst ${stats.worst.toFixed(0)} ms, ${stats.maxCalls} calls, ${(stats.maxTris / 1000).toFixed(0)}k tris, pixel ratio ${stats.pixelRatio}, reached ${stats.distance.toFixed(0)} m`);
  if (issues.length) note('no console errors during frame-rate run', false, issues.join(' | '));
  await page.close();
}

const browser = await launchBrowser();
const guard = (name, job) => {
  const began = Date.now();
  return job.catch((e) => note(name, false, e.message.split('\n')[0])).finally(() => console.log(`      ${name} took ${((Date.now() - began) / 1000).toFixed(0)} s`));
};
/** Runs jobs side by side, but starts another only while the computer has memory to spare. There is always one running. */
async function asMemoryAllows(jobs) {
  const running = new Set();
  for (const job of jobs) {
    while (running.size > 0 && freemem() < SPARE_BYTES) await Promise.race([...running, new Promise((r) => setTimeout(r, 2000))]);
    const run = job().finally(() => running.delete(run));
    running.add(run);
    // A game takes a while to grow to its full size. Until then the next one would think there is room.
    await Promise.race([run, new Promise((r) => setTimeout(r, 12000))]);
  }
  await Promise.all(running);
}
/** Runs checks one after another in the same game. After a failure the next one gets a fresh page. */
async function onOnePage(checks) {
  let opened = null;
  for (const [name, check] of Object.entries(checks)) {
    const failed = problems.length;
    await guard(name, (async () => {
      opened ??= await open(browser, '/?debug=autopilot', { width: 1280, height: 720 });
      await check(opened);
    })());
    if (problems.length === failed) continue;
    await opened?.page.close();
    opened = null;
  }
  await opened?.page.close();
}

try {
  if (part === 'all' || part === 'play') {
    // Loading the game is most of the work, so checks that can share a page do.
    await asMemoryAllows([
      () => onOnePage({ survival: checkSurvival, rides: checkRides, trailer: checkTrailer, travelling: checkCourseLeaks }),
      () => onOnePage({ 'player input': checkPlayerInput, 'cameras and replay': checkCamerasAndReplay, 'lost picture': checkLostPicture }),
      () => onOnePage({ courses: checkCourses }),
      () => onOnePage({ 'crash test': checkCrashTest }),
      () => onOnePage({ board: checkBoard }),
      () => guard('leak check', checkLeaks(browser)),
      () => guard('plain load', checkPlainLoad(browser)),
      () => guard('other browsers', checkOtherBrowsers(browser)),
    ]);
  }
  if (part === 'start') {
    await guard('plain load', checkPlainLoad(browser));
    await guard('other browsers', checkOtherBrowsers(browser));
  }
  if (part === 'board') await onOnePage({ board: checkBoard });
  if (part === 'crash') await onOnePage({ 'crash test': checkCrashTest });
  if (part === 'jumps') await onOnePage({ survival: checkSurvival, rides: checkRides });
  if (part === 'leaks') await guard('leak check', checkLeaks(browser));
  // Alone on the GPU, otherwise the numbers mean nothing.
  if (['all', 'fps', 'courses'].includes(part)) {
    for (const { id, name } of [...COURSES.slice(1), ...CRASH_TESTS]) await guard(`frame rate at ${name}`, checkFrameRate(browser, { width: 1920, height: 1080 }, 12, 'chase', null, id));
  }
  if (part === 'all' || part === 'fps') {
    await guard('frame rate 720p', checkFrameRate(browser, { width: 1280, height: 720 }, 14, 'cockpit'));
    await guard('frame rate 1080p', checkFrameRate(browser, { width: 1920, height: 1080 }, 18));
    await guard('frame rate on a ride', checkFrameRate(browser, { width: 1920, height: 1080 }, 12, 'chase', 'tricycle'));
    await guard('frame rate in the ball', checkFrameRate(browser, { width: 1920, height: 1080 }, 12, 'chase', 'hamster_ball'));
  }
} finally {
  await browser.close();
}
console.log(problems.length ? `\n${problems.length} check(s) failed` : '\nAll checks passed');
process.exitCode = problems.length ? 1 : 0;
