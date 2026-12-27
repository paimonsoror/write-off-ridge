// Headless survival-stage simulation: every stage at full throttle with stock cars and contrasting tunes.
//   node scripts/stage-playtest.ts [--stages a,b] [--cars a,b | rides | fleet] [--tunes stock,floaty] [--set key=value,...]
//                                  [--lane 0] [--burn 60] [--trace] [--budget 50]
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { createPhysics } from '../src/physics/index.ts';
import { type DriverInput, type VehicleConfig, type VehicleModelId } from '../src/shared/contract.ts';
import { FLEET_CATALOG } from '../src/shared/fleet-catalog.ts';
import { clampConfig, isRide, isRoller, LINEUP, stockConfig, VEHICLE_ORDER } from '../src/shared/vehicle-catalog.ts';
import { flatOut } from '../src/stages/flat-out.ts';
import { createStageLayout, type StageCourse } from '../src/stages/layout.ts';
import { STAGES } from '../src/stages/plans.ts';
import { StageJudge } from '../src/stages/stage-judge.ts';

const BOOSTED: Partial<VehicleConfig> = { massKg: 900, downforce: 20, tireGrip: 3, chassisDurability: 1.2, rideHeight: 0.6, suspensionStiffness: 40, suspensionDamping: 10 };

/** Changes to the stock car. Each is good at something and bad at something else. */
const TUNES: Record<string, Partial<VehicleConfig>> = {
  stock: {},
  /** Light, no wing: goes furthest, lands hardest. */
  floaty: { massKg: 800, downforce: 0, tireGrip: 2, chassisDurability: 0.7 },
  /** Built to come down. */
  lander: { rideHeight: 0.8, suspensionStiffness: 34, suspensionDamping: 12, chassisDurability: 2, downforce: 60 },
  /** Short jumps, big brakes. */
  planted: { downforce: 420, tireGrip: 3, massKg: 1000, chassisDurability: 1.3 },
  /** Rubber ball. */
  bouncy: { crashBounce: 1, suspensionDamping: 2, suspensionStiffness: 60, rideHeight: 0.5, downforce: 0 },
  /** Light and strong enough to land, with each size of bottle. */
  pocket: { ...BOOSTED, mods: { nitrous: 'pocket_shot' } },
  double: { ...BOOSTED, mods: { nitrous: 'double_shot' } },
  bad_idea: { ...BOOSTED, mods: { nitrous: 'bad_idea' } },
};

interface Job {
  stage: string;
  car: VehicleModelId;
  tune: string;
  overrides: Partial<VehicleConfig>;
  lane: number;
  /** Nitrous goes on this many metres before the lip, until it lands or runs dry. */
  burn: number;
  trace: boolean;
}

interface Result extends Job {
  cleared: number;
  count: number;
  jump: number;
  damage: number;
  hasSurvived: boolean;
  points: number;
  lipKmh: number;
  lipSeconds: number;
  /** Speed into whatever it first touched, and how it landed. */
  touchKmh: number;
  onWheels: boolean;
  seconds: number;
  restM: number;
  log: string[];
}

const STEP = 1 / 60;
const TIME_LIMIT_S = 45;

const courses = new Map<string, Promise<(job: Job) => Result>>();

async function createRunner(stage: string): Promise<(job: Job) => Result> {
  const layout: StageCourse = createStageLayout(stage);
  const physics = await createPhysics(layout);
  const judge = new StageJudge(layout);
  return (job) => {
    const stock = stockConfig(job.car);
    physics.reset(clampConfig({ ...stock, ...TUNES[job.tune], ...job.overrides }));
    physics.drainImpacts();
    judge.reset();
    const input: DriverInput = { throttle: 1, brake: 0, steer: 0, handbrake: false };
    const log: string[] = [];
    let lipKmh = 0;
    let lipSeconds = 0;
    let touchKmh = 0;
    let nextLog = 0;
    let isOver = false;
    while (!isOver && judge.elapsed < TIME_LIMIT_S) {
      const before = judge.phase;
      physics.step(STEP, flatOut(physics.vehicle, judge, input, { lane: job.lane, nitrousFrom: layout.lipMeters - job.burn }));
      const v = physics.vehicle;
      for (const hit of physics.drainImpacts()) {
        judge.onImpact(hit);
        if (job.trace && hit.damagePoints > 0.4) {
          log.push(`      ${judge.elapsed.toFixed(1)}s ${layout.locate(hit.worldPoint).distance.toFixed(0)}m ${hit.kind} ${hit.zone} on ${hit.surface} +${hit.damagePoints.toFixed(1)}`);
        }
      }
      isOver = judge.update(STEP, v, physics.damage, physics.movedProps);
      if (before === 'in_run' && judge.phase !== 'in_run') {
        lipKmh = v.speedKmh;
        lipSeconds = judge.elapsed;
      }
      if (touchKmh === 0 && judge.phase === 'aftermath') touchKmh = v.speedKmh;
      if (job.trace && judge.elapsed >= nextLog) {
        nextLog += 0.5;
        const at = layout.locate(v.position);
        log.push(
          `    t=${judge.elapsed.toFixed(1)} d=${at.distance.toFixed(0)} x=${at.lateral.toFixed(1)} h=${at.height.toFixed(1)} ${v.speedKmh.toFixed(0)}km/h` +
            ` path ${((Math.atan2(v.linearVelocity.y, -v.linearVelocity.z) * 180) / Math.PI).toFixed(0)} dmg=${physics.damage.totaledPercent.toFixed(1)} ${judge.phase}${v.isUpsideDown ? ' ROOF' : ''}`,
        );
      }
    }
    const r = judge.result();
    return {
      ...job, cleared: r.cleared, count: r.stage.count, jump: r.jumpMeters, damage: physics.damage.totaledPercent, hasSurvived: r.hasSurvived,
      points: r.points, lipKmh, lipSeconds, touchKmh, onWheels: r.hasLandedOnWheels, seconds: judge.elapsed, restM: judge.cursor - layout.lipMeters, log,
    };
  };
}

if (!isMainThread) {
  parentPort!.on('message', async (job: Job) => {
    let runner = courses.get(job.stage);
    if (!runner) courses.set(job.stage, (runner = createRunner(job.stage)));
    parentPort!.postMessage((await runner)(job));
  });
  parentPort!.postMessage(null);
} else {
  const args = process.argv.slice(2);
  const opt = (name: string): string | undefined => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const stages = opt('stages')?.split(',') ?? STAGES.map((s) => s.id);
  const wanted = opt('cars');
  const groups: Record<string, readonly string[]> = { rides: LINEUP.filter(isRide), rollers: LINEUP.filter(isRoller), fleet: Object.keys(FLEET_CATALOG) };
  const cars = (groups[wanted ?? ''] ?? wanted?.split(',') ?? VEHICLE_ORDER) as VehicleModelId[];
  const tunes = opt('tunes')?.split(',') ?? Object.keys(TUNES);
  const overrides = Object.fromEntries(
    (opt('set') ?? '').split(',').filter(Boolean).map((kv) => {
      const [k, v] = kv.split('=');
      return [k, Number(v)];
    }),
  ) as Partial<VehicleConfig>;
  const trace = args.includes('--trace');
  const lane = Number(opt('lane') ?? 0);
  const burn = Number(opt('burn') ?? 60);

  // Grouped by stage, so a thread rarely has to build a second world.
  const queues = stages.map((stage) => tunes.flatMap((tune) => cars.map((car): Job => ({ stage, car, tune, overrides, lane, burn, trace }))));
  const total = queues.reduce((n, q) => n + q.length, 0);
  // Somebody is probably playing the game on this machine.
  const threads = Math.max(1, Math.min(total, 3, availableParallelism() - 3));
  const started = performance.now();
  const budgetMs = Number(opt('budget') ?? 50) * 1000;
  const results: Result[] = [];
  await Promise.all(
    Array.from({ length: threads }, (_, t) => new Promise<void>((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url));
      let own = t % queues.length;
      worker.on('error', reject);
      worker.on('message', (result: Result | null) => {
        if (result) results.push(result);
        if (!queues[own]!.length) own = queues.reduce((best, q, i) => (q.length > queues[best]!.length ? i : best), 0);
        const next = performance.now() - started < budgetMs ? queues[own]!.shift() : undefined;
        if (next) worker.postMessage(next);
        else void worker.terminate().then(() => resolve());
      });
    })),
  );

  const survivalByTune = new Map<string, number[]>();
  for (const stage of stages) {
    const spec = STAGES.find((s) => s.id === stage)!;
    console.log(`\n${spec.name} (${spec.count} ${spec.unit.many})`);
    for (const tune of tunes) {
      const rs = cars.map((car) => results.find((r) => r.stage === stage && r.tune === tune && r.car === car));
      const cells = rs.map((r) => {
        if (!r) return '-'.padEnd(23);
        const list = survivalByTune.get(tune) ?? [];
        survivalByTune.set(tune, list);
        list.push(r.hasSurvived ? 1 : 0);
        const mark = r.hasSurvived ? 'ok' : r.damage >= 100 ? 'XX' : 'no';
        return `${`${r.cleared}`.padStart(2)} ${r.jump.toFixed(0).padStart(3)}m ${r.damage.toFixed(0).padStart(3)}% ${mark} ${r.lipKmh.toFixed(0)}`.padEnd(23);
      });
      if (tune === tunes[0]) console.log(`  ${''.padEnd(8)} ${cars.map((c) => c.padEnd(23)).join('')}`);
      console.log(`  ${tune.padEnd(8)} ${cells.join('')}`);
      if (trace) for (const r of rs) if (r) console.log(`  -- ${r.car}: ${r.points} points, lip ${r.lipSeconds.toFixed(1)}s, touch ${r.touchKmh.toFixed(0)} km/h ${r.onWheels ? 'on wheels' : ''}, rest at +${r.restM.toFixed(0)} m, ${r.seconds.toFixed(1)}s\n${r.log.join('\n')}`);
    }
  }
  if (tunes.length > 1) {
    console.log('\nPer stage: stock cars that survived; cars with a clean sweep on some tune; average points per tune; best attempt');
    for (const stage of stages) {
      const rs = results.filter((r) => r.stage === stage);
      if (!rs.length) continue;
      const stock = rs.filter((r) => r.tune === 'stock');
      const sweepers = new Set(rs.filter((r) => r.cleared === r.count).map((r) => r.car));
      const averages = tunes.map((tune) => {
        const list = rs.filter((r) => r.tune === tune);
        return `${tune} ${Math.round(list.reduce((n, r) => n + r.points, 0) / Math.max(1, list.length))}`;
      });
      const best = rs.reduce((a, b) => (b.points > a.points ? b : a));
      console.log(`  ${stage.padEnd(18)} ${stock.filter((r) => r.hasSurvived).length}/${stock.length}  sweeps ${sweepers.size}  ${averages.join('  ')}  | ${best.car} ${best.tune} ${best.points}`);
    }
  }
  console.log('\nCells: cleared, jump, damage, ok = survived / no = didn\'t / XX = totaled, km/h at the lip');
  for (const [tune, list] of survivalByTune) console.log(`  ${tune}: survived ${list.filter(Boolean).length} of ${list.length}`);
  if (results.length < total) console.log(`Time budget reached: ${total - results.length} runs skipped`);
  console.log(`${results.length} runs in ${((performance.now() - started) / 1000).toFixed(1)}s on ${threads} threads`);
}
