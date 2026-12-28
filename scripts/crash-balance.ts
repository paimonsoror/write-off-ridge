/**
 * Crash tests without a screen: does skill beat luck, and can every machine take part?
 *   node scripts/crash-balance.ts [--cars a,b|all] [--players child,soso,good] [--runs 20] [--seed 21]
 * Same physics, referee and score as the game.
 */
import { CrashJudge, createCrashLayout, scoreRound } from '../src/crash/index.ts';
import { CRASH_CONFIG } from '../src/crash/plan.ts';
import { rollerWatchers } from '../src/core/score-rollers.ts';
import { RunScore } from '../src/core/score.ts';
import { StuntTracker } from '../src/core/stunt-tracker.ts';
import { Subject } from '../src/core/subject.ts';
import { createPhysics } from '../src/physics/index.ts';
import type { DriverInput, VehicleModelId } from '../src/shared/contract.ts';
import { LINEUP, isRide, isRoller, stockConfig } from '../src/shared/vehicle-catalog.ts';

const arg = (name: string, other: string): string => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1]! : other; };
const FRAME = 1 / 60;
/** Metres each is off its line, and whether it has a plan at all. */
const SLACK = { child: null, soso: 0.75, good: 0.25 } as const;
type Player = keyof typeof SLACK;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const course = createCrashLayout('fair_wear');
const { plan, slope } = course;
const physics = await createPhysics(course);
const finale = plan.things.filter((t) => t.d === plan.finaleM);

function play(modelId: VehicleModelId, player: Player, random: () => number, n: number) {
  const slack = SLACK[player], gauss = (): number => (random() + random() + random() + random() - 2) * 1.73;
  const [phase, side, bagAfter, whim] = [random() * 6, (random() * 2 - 1) * 5, 0.4 + random() * 4, random() * 2 - 1];
  const goals = [{ d: 0, x: 0 }, ...plan.forms.map(({ d, x }) => ({ d, x: x + gauss() * (slack ?? 0) })), { d: plan.finaleM, x: finale[n % finale.length]!.x + gauss() * (slack ?? 0) }];
  const lineAt = (d: number): number => {
    if (slack === null) return side * Math.min(1, Math.max(0, d / 40)) + Math.sin(d * 0.05 + phase) * 1.4;
    const i = Math.max(0, goals.findLastIndex((g) => g.d <= d)), a = goals[i]!, b = goals[i + 1] ?? a;
    const k = b === a ? 0 : (d - a.d) / (b.d - a.d);
    return a.x + (b.x - a.x) * k * k * (3 - 2 * k);
  };
  const judge = new CrashJudge(course), stunts = new StuntTracker(), score = new RunScore(stunts), subject = new Subject();
  physics.reset({ ...stockConfig(modelId), ...CRASH_CONFIG }, { distanceMeters: 0, lateral: 0, speedKmh: 85 });
  physics.drainImpacts();
  physics.drainLostParts();
  stunts.reset();
  score.reset({ track: course, hasRoof: !isRide(modelId) && !isRoller(modelId), hasRightWayUp: !isRoller(modelId) }, rollerWatchers(modelId));
  const v = physics.vehicle, input: DriverInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  let t = 0, turns = 0, apex = 0, firstM = 0, bagS: number | null = null;
  while (t < 45) {
    const at = slope.locate(v.position), q = v.rotation, nose = -2 * (q.x * q.z + q.w * q.y), reach = 6 + v.speedKmh * 0.06;
    let steer = Math.max(-1, Math.min(1, (Math.max(-0.5, Math.min(0.5, (lineAt(at.distance + reach) - at.lateral) / reach)) - nose) * 5));
    if (judge.crashS !== null) {
      const next = plan.things.filter((o) => o.d > at.distance + 4 && o.d < at.distance + 48).toSorted((a, b) => Math.abs(a.x - at.lateral) * 1.5 + a.d * 0.6 - Math.abs(b.x - at.lateral) * 1.5 - b.d * 0.6)[0];
      steer = slack === null || !next ? whim : Math.max(-1, Math.min(1, (next.x - at.lateral) / 3));
      const since = judge.elapsed - judge.crashS;
      if (judge.canBlow && (slack === null ? since > bagAfter : since > (player === 'good' ? 0.8 : 1.2) && v.speedKmh < 36 && at.height < 2.6)) { judge.blow(); physics.airbag(steer); bagS = since; }
    }
    physics.step(FRAME, judge.drive(v, steer, input));
    t += FRAME;
    for (const hit of physics.drainImpacts()) { stunts.onImpact(hit, t, at.distance); score.onImpact(hit); judge.onImpact(hit); }
    for (const part of physics.drainLostParts()) score.onLostPart(part);
    const seen = subject.follow(FRAME, v), d = course.locate(seen.position).distance;
    stunts.update(FRAME, v, physics.damage, t, d);
    score.update(FRAME, t, { vehicle: v, damage: physics.damage, movedProps: physics.movedProps, seen, distanceMeters: d });
    if (judge.crashS === null) firstM = at.distance;
    else { const w = v.angularVelocity; turns += (Math.hypot(w.x, w.y, w.z) * FRAME) / (2 * Math.PI); apex = Math.max(apex, at.height); }
    if (judge.update(FRAME, v, physics.damage, physics.movedProps, seen)) break;
  }
  stunts.flush(t, physics.damage);
  const report = score.report();
  return { ...scoreRound(report, judge), t, turns, apex, firstM, bagS, forms: judge.times - 1, damage: physics.damage.totaledPercent, names: report.lines.filter((l) => l.kind !== 'chain').map((l) => l.what) };
}

const cars = arg('cars', '86_coupe') === 'all' ? LINEUP : (arg('cars', '86_coupe').split(',') as VehicleModelId[]);
const mean = (a: readonly number[]): number => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
const pct = (a: readonly number[], q: number): number => a.toSorted((x, y) => x - y)[Math.min(a.length - 1, Math.floor(q * a.length))]!;
console.log('                                 round points: mean [10% 50% 90%]   crash alone  forms  first crash  ends   turns  high  things  dull');
for (const car of cars) for (const player of arg('players', 'child,soso,good').split(',') as Player[]) {
  const random = rng(Number(arg('seed', '21')));
  const all = Array.from({ length: Number(arg('runs', '20')) }, (_, n) => play(car, player, random, n));
  const of = (pick: (r: (typeof all)[number]) => number): number => mean(all.map(pick)), points = all.map((r) => r.points);
  console.log(`${`${car} ${player}`.padEnd(32)} ${of((r) => r.points).toFixed(0).padStart(6)} [${[0.1, 0.5, 0.9].map((k) => pct(points, k).toFixed(0)).join(' ')}]`.padEnd(68) + `${of((r) => r.accidents).toFixed(0).padStart(6)}   ${of((r) => r.forms).toFixed(1)}   ${of((r) => r.firstM).toFixed(0).padStart(4)} m   ${of((r) => r.t).toFixed(1)} s  ${of((r) => r.turns).toFixed(1).padStart(4)}  ${of((r) => r.apex).toFixed(1).padStart(4)}  ${of((r) => r.things).toFixed(1)}     ${all.filter((r) => r.accidents < 350).length}/${all.length}`);
  if (process.argv.includes('--names')) for (const r of all.slice(0, 6)) console.log(`      ${r.points} (x${r.times}, bag ${r.bagS?.toFixed(1) ?? '-'}): ${r.names.join(', ')}`);
}
physics.dispose();
