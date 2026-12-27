// Headless balance simulation: drives the real course with the real physics and prints results.
//   node scripts/playtest.ts [--cars a,b | rides | fleet] [--drivers expert,good,rookie] [--seeds 4] [--trace] [--set key=value,...] [--budget 50]
//     [--course cold_shoulder] [--threads 3]
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { createAutopilot, type AutopilotOptions } from '../src/core/autopilot.ts';
import { RunJudge } from '../src/core/run-judge.ts';
import { Subject } from '../src/core/subject.ts';
import { StuntTracker } from '../src/core/stunt-tracker.ts';
import { createPhysics } from '../src/physics/index.ts';
import { type RunOutcome, type VehicleConfig, type VehicleModelId } from '../src/shared/contract.ts';
import { FLEET_CATALOG } from '../src/shared/fleet-catalog.ts';
import { createRollerAutopilot } from '../src/physics/rollers/autopilot.ts';
import type { RollerState } from '../src/physics/rollers/index.ts';
import { clampConfig, isRide, isRoller, LINEUP, specOf, stockConfig, VEHICLE_ORDER } from '../src/shared/vehicle-catalog.ts';
import { LOOKS } from '../dev/track-looks.ts';
import { courseById } from '../src/track/courses/index.ts';
import { createTrackLayout } from '../src/track/layout.ts';

const DRIVERS: Record<string, AutopilotOptions> = {
  expert: { cruiseKmh: 100, rampKmh: 100, wander: 0, clearance: 0.7 },
  /** Slows down for the pillars but not for the ramps. */
  steady: { cruiseKmh: 78, rampKmh: 98, wander: 0, clearance: 0.7 },
  good: { cruiseKmh: 105, rampKmh: 105, wander: 0.45, clearance: 0.5 },
  /** Someone who has seen snow before. */
  careful: { cruiseKmh: 78, rampKmh: 82, wander: 0.3, clearance: 0.6 },
  rookie: { cruiseKmh: 135, rampKmh: 135, wander: 1.1, clearance: 0.3 },
  crawler: { cruiseKmh: 28, rampKmh: 28, wander: 0, clearance: 0.7 },
  flatout: { cruiseKmh: 400, rampKmh: 400, wander: 0.3, clearance: 0.5 },
};

interface Job {
  car: VehicleModelId;
  driver: string;
  seed: number;
  overrides: Partial<VehicleConfig>;
  trace: boolean;
}

interface Result extends Job {
  outcome: RunOutcome;
  distance: number;
  totaled: number;
  seconds: number;
  topKmh: number;
  air: number;
  zones: Record<string, number>;
  /** Damage taken per course zone. */
  byCourseZone: Record<string, number>;
  stunts: string[];
  log: string[];
}

const STEP = 1 / 60;
const TIME_LIMIT_S = 420;
/** Give up on a car that is alive but going nowhere, e.g. shuttling between two pillars. */
const NO_PROGRESS_S = 20;

/** Unfinished courses too. */
const findCourse = (id: string) => LOOKS.find((look) => look.id === id) ?? courseById(id);

async function createRunner(course: string): Promise<(job: Job) => Result> {
  const track = createTrackLayout(1, findCourse(course));
  const physics = await createPhysics(track);
  const judge = new RunJudge(track);
  const stunts = new StuntTracker();
  const subject = new Subject();
  return (job) => {
    physics.reset(clampConfig({ ...stockConfig(job.car), ...job.overrides }));
    physics.drainImpacts();
    judge.reset();
    subject.reset();
    stunts.reset();
    // Never less than the driver's own idea of a car, so tables for ordinary cars stay comparable.
    const halfWidth = Math.max(1, specOf(job.car).halfExtents.x);
    const driver = DRIVERS[job.driver];
    const pilot = isRoller(job.car) ? null : createAutopilot(track, { ...driver, halfWidth, seed: job.seed });
    const roller = isRoller(job.car) ? createRollerAutopilot(track, job.car, { cruiseKmh: driver?.cruiseKmh, wander: driver?.wander, seed: job.seed }) : null;
    const byCourseZone: Record<string, number> = {};
    const log: string[] = [];
    let outcome: RunOutcome | null = null;
    let nextLog = 0;
    let bestDistance = 0;
    let bestAt = 0;
    while (!outcome && judge.elapsed < TIME_LIMIT_S) {
      physics.step(STEP, roller ? roller.drive(physics.vehicle as RollerState) : pilot!.drive(physics.vehicle));
      outcome = judge.update(STEP, physics.vehicle, physics.damage, subject.follow(STEP, physics.vehicle));
      if (judge.distance > bestDistance + 1) {
        bestDistance = judge.distance;
        bestAt = judge.elapsed;
      } else if (judge.elapsed - bestAt > NO_PROGRESS_S) outcome ??= 'stranded';
      const zone = track.zoneAt(judge.cursor).name;
      for (const hit of physics.drainImpacts()) {
        stunts.onImpact(hit, judge.elapsed, judge.distance);
        byCourseZone[zone] = (byCourseZone[zone] ?? 0) + hit.damagePoints;
        if (job.trace && hit.damagePoints > 0.4) {
          log.push(`    ${judge.cursor.toFixed(0)}m ${hit.kind} ${hit.zone} on ${hit.surface} +${hit.damagePoints.toFixed(1)}`);
        }
      }
      stunts.update(STEP, physics.vehicle, physics.damage, judge.elapsed, judge.distance);
      if (job.trace && judge.elapsed >= nextLog) {
        nextLog += 2;
        const v = physics.vehicle;
        const at = track.locate(v.position, judge.cursor);
        log.push(
          `  t=${judge.elapsed.toFixed(0)} d=${at.distance.toFixed(0)} lat=${at.lateral.toFixed(1)}/${pilot?.lineAt(at.distance).toFixed(1) ?? '-'}` +
            ` h=${at.height.toFixed(1)} ${v.speedKmh.toFixed(0)}km/h g${v.gear} heat=${v.brakeHeat01.toFixed(2)} dmg=${physics.damage.totaledPercent.toFixed(1)} ${zone}`,
        );
      }
    }
    const totaled = physics.damage.totaledPercent;
    // Let a wreck tumble to a stop, as the game does.
    for (let i = 0; outcome === 'wrecked' && i < 600; i++) {
      physics.step(STEP, { throttle: 0, brake: 0, steer: 0, handbrake: false });
      for (const hit of physics.drainImpacts()) stunts.onImpact(hit, judge.elapsed + i * STEP, judge.distance);
      stunts.update(STEP, physics.vehicle, physics.damage, judge.elapsed + i * STEP, judge.distance);
    }
    stunts.flush(judge.elapsed, physics.damage);
    return {
      ...job,
      outcome: outcome ?? 'retired',
      distance: judge.distance,
      totaled,
      seconds: judge.elapsed,
      topKmh: judge.topSpeedKmh,
      air: judge.longestAirSeconds,
      zones: { ...physics.damage.zones },
      byCourseZone,
      stunts: stunts.ranked().map((s) => s.label),
      log,
    };
  };
}

if (!isMainThread) {
  const run = await createRunner(workerData as string);
  parentPort!.on('message', (job: Job) => parentPort!.postMessage(run(job)));
  parentPort!.postMessage(null);
} else {
  const args = process.argv.slice(2);
  const opt = (name: string) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const wanted = opt('cars');
  const groups: Record<string, readonly string[]> = { rides: LINEUP.filter(isRide), rollers: LINEUP.filter(isRoller), fleet: Object.keys(FLEET_CATALOG) };
  const cars = (groups[wanted ?? ''] ?? wanted?.split(',') ?? VEHICLE_ORDER) as VehicleModelId[];
  const drivers = opt('drivers')?.split(',') ?? ['expert', 'good', 'rookie'];
  const seeds = Number(opt('seeds') ?? 4);
  const overrides = Object.fromEntries(
    (opt('set') ?? '').split(',').filter(Boolean).map((kv) => {
      const [k, v] = kv.split('=');
      return [k, Number(v)];
    }),
  ) as Partial<VehicleConfig>;
  const trace = args.includes('--trace');

  const jobs: Job[] = cars.flatMap((car) =>
    drivers.flatMap((driver) =>
      Array.from({ length: DRIVERS[driver]!.wander ? seeds : 1 }, (_, i) => ({ car, driver, seed: i + 1, overrides, trace })),
    ),
  );
  // Somebody is probably playing the game on this machine.
  const threads = Math.max(1, Math.min(jobs.length, Number(opt('threads') ?? Math.min(3, availableParallelism() - 2))));
  const course = findCourse(opt('course') ?? 'coast').id;
  const started = performance.now();
  // Shared queue, slowest drivers first, so no thread idles while another works through a backlog.
  const queue = jobs.toSorted((a, b) => DRIVERS[a.driver]!.cruiseKmh! - DRIVERS[b.driver]!.cruiseKmh!);
  // Stop handing out work after this long, so a slow machine still gets partial results.
  const budgetMs = Number(opt('budget') ?? 50) * 1000;
  const results: Result[] = [];
  await Promise.all(
    Array.from(
      { length: threads },
      () =>
        new Promise<void>((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url), { workerData: course });
          worker.on('error', reject);
          worker.on('message', (result: Result | null) => {
            if (result) results.push(result);
            const next = performance.now() - started < budgetMs ? queue.shift() : undefined;
            if (next) worker.postMessage(next);
            else void worker.terminate().then(() => resolve());
          });
        }),
    ),
  );

  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  for (const driver of drivers) {
    console.log(`\n${driver}`);
    for (const car of cars) {
      const rs = results.filter((r) => r.car === car && r.driver === driver);
      if (rs.length === 0) continue;
      const finished = rs.filter((r) => r.outcome === 'finished');
      const zones: Record<string, number> = {};
      for (const r of rs) for (const [z, v] of Object.entries(r.byCourseZone)) zones[z] = (zones[z] ?? 0) + v / rs.length;
      console.log(
        `  ${car.padEnd(12)} finish ${finished.length}/${rs.length}  dist ${mean(rs.map((r) => r.distance)).toFixed(0).padStart(4)}m` +
          `  totaled ${rs.map((r) => r.totaled.toFixed(0)).join('/')}  ${mean(rs.map((r) => r.seconds)).toFixed(0)}s` +
          `  top ${mean(rs.map((r) => r.topKmh)).toFixed(0)}km/h  air ${mean(rs.map((r) => r.air)).toFixed(1)}s  ` +
          Object.entries(zones).map(([z, v]) => `${z}:${v.toFixed(0)}`).join(' ') +
          (rs.some((r) => r.stunts.length) ? `\n                 best: ${rs.map((r) => r.stunts[0] ?? '-').join(' | ')}` : ''),
      );
      if (trace) for (const r of rs) console.log(`  -- ${r.outcome} ${JSON.stringify(r.zones)}\n${r.log.join('\n')}`);
    }
  }
  if (results.length < jobs.length) console.log(`\nTime budget reached: ${jobs.length - results.length} runs skipped`);
  console.log(`\n${results.length} runs in ${((performance.now() - started) / 1000).toFixed(1)}s on ${threads} threads`);
}
