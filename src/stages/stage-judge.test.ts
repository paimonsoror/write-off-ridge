import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DamageState, ImpactEvent, StageLayout, VehicleState } from '../shared/contract.ts';
import { SCORE, StageJudge } from './stage-judge.ts';

const DT = 1 / 60;
const LIP = 100;

/** Dead level, lip at 100 m, ten targets 10 m apart from 110 m. */
const layout = {
  stage: { id: 'test', name: 'Test', brief: '', unit: { one: 'car', many: 'cars' }, count: 10 },
  lipMeters: LIP,
  targetMeters: Array.from({ length: 10 }, (_, i) => 110 + i * 10),
  landingMeters: 205,
  lengthMeters: 300,
  locate: (p: { x: number; y: number; z: number }) => ({ distance: -p.z, lateral: p.x, height: p.y }),
  isOutOfBounds: (p: { y: number }) => p.y < -5,
  groundHeight: () => 0,
} as unknown as StageLayout;

const damage = (totaledPercent = 0): DamageState => ({ totaledPercent, isWrecked: totaledPercent >= 100 }) as unknown as DamageState;

interface Pose {
  s: number;
  y?: number;
  kmh?: number;
  grounded?: boolean;
  /** Turned over onto the roof. */
  flipped?: boolean;
  pitchRate?: number;
}

function car({ s, y = 0.5, kmh = 100, grounded = false, flipped = false, pitchRate = 0 }: Pose): VehicleState {
  return {
    position: { x: 0, y, z: -s },
    rotation: flipped ? { x: 0, y: 0, z: 1, w: 0 } : { x: 0, y: 0, z: 0, w: 1 },
    linearVelocity: { x: 0, y: 0, z: -kmh / 3.6 },
    angularVelocity: { x: pitchRate, y: 0, z: 0 },
    speedKmh: kmh,
    isAirborne: !grounded,
    wheels: [-1.3, -1.3, 1.3, 1.3].map((dz) => ({ isGrounded: grounded, contactPoint: { x: 0, y: 0, z: -s + dz } })),
  } as unknown as VehicleState;
}

const hit = (s: number): ImpactEvent => ({ worldPoint: { x: 0, y: 1, z: -s } }) as unknown as ImpactEvent;

/** Roll to the lip, then fly to `to` with the given pose. */
function flyTo(judge: StageJudge, to: number, pose: Partial<Pose> = {}): void {
  for (let s = 0; s < LIP; s += 2) judge.update(DT, car({ s, grounded: true }), damage());
  for (let s = LIP + 1.5; s < to; s += 1) judge.update(DT, car({ s, y: 5, ...pose }), damage());
}

/** Stand still until it calls time. Returns the seconds that took. */
function settle(judge: StageJudge, pose: Pose, percent = 20): number {
  for (let t = 0; t < 30; t += DT) if (judge.update(DT, car({ kmh: 0, grounded: true, ...pose }), damage(percent))) return t;
  throw new Error('never ended');
}

describe('StageJudge', () => {
  it('counts targets passed in the air up to the first wheel down', () => {
    const judge = new StageJudge(layout);
    flyTo(judge, 154);
    assert.equal(judge.phase, 'flight');
    judge.update(DT, car({ s: 154, grounded: true }), damage());
    assert.equal(judge.phase, 'aftermath');
    settle(judge, { s: 190 });
    const r = judge.result();
    // The front wheels touched at 155.3.
    assert.equal(r.cleared, 5);
    assert.ok(Math.abs(r.jumpMeters - 55.3) < 0.01, `${r.jumpMeters}`);
    assert.equal(r.hasSurvived, true);
    assert.equal(r.isCleanSweep, false);
  });

  it('lets a roller bounce over the end, but not a car', () => {
    const across = (roller?: object): boolean => {
      const judge = new StageJudge(layout);
      flyTo(judge, 250);
      judge.update(DT, car({ s: 250, grounded: true }), damage());
      for (let s = 251; s < 320; s += 1) {
        const isOver = judge.update(DT, { ...car({ s, y: 6, kmh: 230 }), ...(roller && { roller }) } as VehicleState, damage(20));
        if (isOver) return judge.result().hasSurvived && s === 300;
      }
      return false;
    };
    assert.equal(across({ toppled01: 0 }), true, 'home on the metre, in the middle of a bounce');
    assert.equal(across(), false, 'a car that flies on has yet to land');
  });

  it('clipping something in flight ends the count, even with no wheel down', () => {
    const judge = new StageJudge(layout);
    flyTo(judge, 128);
    judge.onImpact(hit(129));
    for (let s = 130; s < 220; s++) judge.update(DT, car({ s, y: 4 }), damage(30));
    assert.equal(judge.result().cleared, 2);
    assert.equal(judge.result().jumpMeters, 29);
  });

  it('the tail touching the lip on the way off is not a landing', () => {
    const judge = new StageJudge(layout);
    for (let s = 0; s < LIP; s += 2) judge.update(DT, car({ s, grounded: true }), damage());
    judge.onImpact(hit(LIP + 0.4));
    judge.update(DT, car({ s: 102, y: 3 }), damage());
    assert.equal(judge.phase, 'flight');
  });

  it('skipping over targets after touching down pays half, sliding past them nothing', () => {
    const bounce = new StageJudge(layout);
    flyTo(bounce, 131);
    bounce.onImpact(hit(131));
    bounce.update(DT, car({ s: 131, y: 2 }), damage());
    bounce.onImpact(hit(152));
    settle(bounce, { s: 152 });
    assert.equal(bounce.result().cleared, 3);
    assert.equal(bounce.result().bounced, 2);
    const line = bounce.result().lines.find((l) => l.label.startsWith('Bounced'));
    assert.equal(line?.points, (SCORE.allTargets * SCORE.bounced * 2) / 10);

    const slide = new StageJudge(layout);
    flyTo(slide, 131);
    for (let s = 131; s < 175; s++) {
      slide.onImpact(hit(s));
      slide.update(DT, car({ s, grounded: true }), damage());
    }
    settle(slide, { s: 175 });
    assert.equal(slide.result().bounced, 0);
  });

  it('surviving means the right way up and not totaled', () => {
    for (const [pose, percent, expected] of [
      [{ s: 230 }, 99, true],
      [{ s: 230 }, 100, false],
      [{ s: 230, flipped: true }, 10, false],
    ] as const) {
      const judge = new StageJudge(layout);
      flyTo(judge, 220);
      judge.update(DT, car({ s: 220, grounded: true }), damage());
      settle(judge, pose, percent);
      assert.equal(judge.result().hasSurvived, expected, JSON.stringify(pose));
      assert.equal(judge.result().isCleanSweep, true);
    }
  });

  it('rolling out past the finish ends it at once', () => {
    const judge = new StageJudge(layout);
    flyTo(judge, 210);
    let s = 210;
    while (!judge.update(DT, car({ s, grounded: true, kmh: 120 }), damage(5))) s += 1;
    assert.ok(s >= 300 && s < 302);
    assert.equal(judge.result().hasSurvived, true);
  });

  it('follows the carnage, but not for more than ten seconds', () => {
    const judge = new StageJudge(layout);
    flyTo(judge, 150);
    judge.onImpact(hit(150));
    let t = 0;
    while (!judge.update(DT, car({ s: 151, y: 1, kmh: 40, pitchRate: 5 }), damage(60))) t += DT;
    assert.ok(t > 9.8 && t < 10.2, `${t}`);
  });

  it('is not home when it has gone over the side and is still falling as time runs out', () => {
    const judge = new StageJudge(layout);
    flyTo(judge, 150);
    judge.onImpact(hit(150));
    for (let t = 0; t < 9.8; t += DT) assert.equal(judge.update(DT, car({ s: 151, kmh: 40, pitchRate: 5 }), damage(10)), false);
    let t = 0;
    while (!judge.update(DT, car({ s: 151, y: -3 - t * 12, kmh: 120, pitchRate: 5 }), damage(10))) t += DT;
    assert.ok(t < 3, `${t}`);
    assert.equal(judge.result().hasSurvived, false);
  });

  it('a car left parked on top of a target is at rest, though no wheel is on the ground', () => {
    const judge = new StageJudge(layout);
    flyTo(judge, 150);
    judge.onImpact(hit(150));
    assert.ok(settle(judge, { s: 150, y: 9, grounded: false }) < 2);
    assert.equal(judge.result().hasSurvived, true);
  });

  it('ends soon after going in the sea, without surviving', () => {
    const judge = new StageJudge(layout);
    flyTo(judge, 260);
    let t = 0;
    while (!judge.update(DT, car({ s: 262, y: -8, kmh: 200 }), damage())) t += DT;
    assert.ok(t > 1 && t < 2);
    const r = judge.result();
    assert.equal(r.hasSurvived, false);
    assert.equal(r.cleared, 10);
    assert.ok(r.points > 0);
  });

  it('gives up on a car that never leaves the start, and scores it nothing', () => {
    const judge = new StageJudge(layout);
    const t = settle(judge, { s: 5 }, 0);
    assert.ok(t > 4 && t < 6);
    assert.equal(judge.result().points, 0);
    assert.equal(judge.result().hasSurvived, false);
  });

  it('counts flips on the way, forgiving the last sixth of a turn, and pays in full only off the wheels', () => {
    const spin = (turns: number, lands: boolean): ReturnType<StageJudge['result']> => {
      const judge = new StageJudge(layout);
      const frames = 109;
      flyTo(judge, LIP + 1.5 + frames, { pitchRate: (turns * 2 * Math.PI) / (frames * DT) });
      judge.onImpact(hit(212));
      settle(judge, { s: 212, flipped: !lands });
      return judge.result();
    };
    assert.equal(spin(0.7, true).turns, 0);
    assert.equal(spin(0.9, true).turns, 1);
    assert.equal(spin(2, true).turns, 2);
    const points = (r: ReturnType<StageJudge['result']>): number | undefined => r.lines.find((l) => l.label.includes('lip'))?.points;
    assert.equal(points(spin(1, true)), SCORE.perTurn);
    assert.equal(points(spin(1, false)), SCORE.perTurn / 2);
  });

  it('falling short still pays, and the lines add up', () => {
    const judge = new StageJudge(layout);
    flyTo(judge, 108);
    judge.onImpact(hit(108));
    settle(judge, { s: 125, flipped: true }, 100);
    const r = judge.result();
    assert.equal(r.cleared, 0);
    assert.ok(r.points >= 300, `${r.points}`);
    assert.equal(r.points, r.lines.reduce((n, l) => n + l.points, 0));
  });

  it('reset starts a clean attempt', () => {
    const judge = new StageJudge(layout);
    flyTo(judge, 180);
    judge.onImpact(hit(180));
    settle(judge, { s: 200 });
    judge.reset();
    assert.equal(judge.phase, 'in_run');
    assert.equal(judge.result().points, 0);
    assert.equal(judge.result().cleared, 0);
  });

  /** A machine lying where it landed while its rider, 11 parts of them, is somewhere further on. */
  const riderless = (s: number, riderS: number, isSettled = false): VehicleState => ({
    ...car({ s, kmh: 0, grounded: true }),
    rider: { isThrown: true, isSettled, parts: Array.from({ length: 11 }, () => ({ position: { x: 0, y: 1, z: -riderS } })) },
  }) as unknown as VehicleState;

  it('waits for a thrown rider, pays for the distance, and does not call it surviving', () => {
    const judge = new StageJudge(layout);
    flyTo(judge, 154);
    judge.update(DT, car({ s: 154, grounded: true }), damage());
    for (let t = 0; t < 5; t += DT) assert.equal(judge.update(DT, riderless(156, 156 + t * 10), damage(4)), false, 'the rider is still going');
    assert.equal(judge.update(DT, riderless(156, 206, true), damage(4)), true);
    const r = judge.result();
    assert.equal(r.hasSurvived, false);
    assert.equal(r.cleared, 5, 'the machine sets the count');
    const line = r.lines.find((l) => l.label.startsWith('Rider went on'))!;
    assert.equal(line.label, 'Rider went on for 51 m');
    assert.ok(Math.abs(line.points - 51 * SCORE.perRiderMeter) <= 5);
  });

  it('starts from nothing again after a reset', () => {
    const judge = new StageJudge(layout);
    judge.update(DT, riderless(120, 180, true), damage());
    judge.reset();
    flyTo(judge, 154);
    judge.update(DT, car({ s: 154, grounded: true }), damage());
    settle(judge, { s: 190 });
    assert.ok(!judge.result().lines.some((l) => l.label.startsWith('Rider')));
  });
});
