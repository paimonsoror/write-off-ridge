import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DamageState, DynamicPropSpec, ImpactEvent, PropState, StageReport, TrackLayout, TrailerState, Vec3, VehicleState } from '../shared/contract.ts';
import { ACCIDENTS, type AccidentId, type AccidentSpec } from './score-accidents.ts';
import { accidentLines, CHAIN_LONGEST_S, TIMES_MOST, type Accident } from './score-chain.ts';
import { DRIVE, JUMP } from './score-drive.ts';
import { RunScore, type AccidentWatcher, type ScorePlace, type ScoreReport } from './score.ts';
import { createReplayState } from './replay.ts';
import { StuntTracker } from './stunt-tracker.ts';

const DT = 1 / 60;
const TURN = Math.PI * 2;
const LENGTH = 1000;
const EDGE = 20;
const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });

const props = [
  ...Array.from({ length: 12 }, (_, id) => ({ id, kind: 'cone', position: v3(id, 0.3, -500) })),
  ...Array.from({ length: 4 }, (_, i) => ({ id: 20 + i, kind: 'sheep', position: v3(i, 0.5, -520) })),
] as unknown as DynamicPropSpec[];

/** A straight, level road down -Z. More than `EDGE` metres to the side there is nothing. */
const track = {
  lengthMeters: LENGTH,
  props,
  locate: ({ x, y, z }: Vec3) => ({ distance: -z, lateral: x, height: y }),
  groundHeight: ({ x }: Vec3) => (Math.abs(x) > EDGE ? -40 : 0),
  isOutOfBounds: ({ x, y }: Vec3) => Math.abs(x) > EDGE && y < -2,
} as unknown as TrackLayout;

const CAR: ScorePlace = { track, hasRoof: true, hasRightWayUp: true };

interface Going {
  /** km/h down the road; negative is backwards. */
  kmh?: number;
  /** m/s, up. */
  rise?: number;
  axis?: 'x' | 'y' | 'z';
  /** rad/s about it. */
  rate?: number;
  air?: boolean;
  moved?: PropState[];
}

/** Puts a machine through the motions, one frame after another. */
class Scene {
  readonly stunts = new StuntTracker();
  readonly score = new RunScore(this.stunts);
  readonly car = createReplayState().vehicle as { -readonly [K in keyof VehicleState]: VehicleState[K] };
  readonly damage: { -readonly [K in keyof DamageState]: DamageState[K] };
  now = 0;
  private angle = 0;

  constructor(place: ScorePlace = CAR, own: AccidentWatcher[] = []) {
    this.damage = { totaledPercent: 0, zones: { front: 0, rear: 0, left: 0, right: 0, roof: 0, wheels: 0 }, isWrecked: false, steeringPull: 0, enginePowerFactor: 1 };
    this.score.reset(place, own);
    this.car.position = v3(0, 0.6, 0);
    this.go(0.5, { kmh: 0 });
  }

  go(seconds: number, { kmh = 100, rise = 0, axis = 'z', rate = 0, air = false, moved = [] }: Going): this {
    const { car } = this;
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      this.now += DT;
      this.angle += rate * DT;
      const q = { x: 0, y: 0, z: 0, w: Math.cos(this.angle / 2) };
      q[axis] = Math.sin(this.angle / 2);
      car.rotation = q;
      car.angularVelocity = { ...v3(), [axis]: rate };
      car.linearVelocity = v3(0, rise, -kmh / 3.6);
      car.position = v3(car.position.x, car.position.y + rise * DT, car.position.z - (kmh / 3.6) * DT);
      car.speedKmh = Math.hypot(kmh, rise * 3.6);
      car.forwardSpeed = kmh / 3.6;
      car.isAirborne = air;
      car.airTimeSeconds = air ? car.airTimeSeconds + DT : 0;
      car.isUpsideDown = axis !== 'y' && Math.cos(this.angle) < 0;
      for (const w of car.wheels) w.isGrounded = !air && Math.cos(axis === 'y' ? 0 : this.angle) > 0.7;
      this.stunts.update(DT, car, this.damage, this.now, -car.position.z);
      this.score.update(DT, this.now, { vehicle: car, damage: this.damage, movedProps: moved, seen: car, distanceMeters: Math.min(LENGTH, -car.position.z) });
    }
    return this;
  }

  hit(over: Partial<ImpactEvent> = {}): this {
    const hit: ImpactEvent = {
      kind: 'crash', zone: 'front', wheelIndex: null, severity: 0.5, damagePoints: 5, surface: 'concrete',
      worldPoint: { ...this.car.position }, worldNormal: v3(0, 0, 1), localPoint: v3(), ...over,
    };
    this.stunts.onImpact(hit, this.now, 0);
    this.score.onImpact(hit);
    return this;
  }

  /** Bodywork on the ground. */
  thump(over: Partial<ImpactEvent> = {}): this {
    return this.hit({ zone: 'roof', worldNormal: v3(0, 1, 0), surface: 'asphalt', damagePoints: 2, severity: 0.3, ...over });
  }

  /** Over and over along the road, touching it as it goes. */
  tumble(turns: number, axis: 'x' | 'z' = 'z'): this {
    for (let i = 0; i < turns * 4; i++) this.go(0.25, { kmh: 80, air: true, axis, rate: TURN }).thump();
    return this;
  }

  end(over: Partial<{ isFinished: boolean; totaledPercent: number; isBackwards: boolean }> = {}): ScoreReport {
    const { isFinished = false, totaledPercent = this.damage.totaledPercent, isBackwards = false } = over;
    this.score.end({ course: { isFinished, distanceMeters: isFinished ? LENGTH : -this.car.position.z, lengthMeters: LENGTH, elapsedSeconds: 40, totaledPercent }, isBackwards });
    return this.score.report();
  }

  get kinds(): string[] {
    return this.score.accidentsSoFar.map((a) => a.spec.id);
  }
}

const sum = (report: ScoreReport): number => report.lines.reduce((n, line) => n + line.points, 0);

describe('getting there', () => {
  it('is worth nothing for standing still and most for a clean, quick run', () => {
    assert.equal(new Scene().end().points, 0);
    const clean = new Scene().go(4, {}).end({ isFinished: true });
    // 90 km/h on average.
    assert.equal(clean.points, DRIVE.distance + DRIVE.arrived + DRIVE.condition + DRIVE.noClaims + Math.round((DRIVE.pace * 55) / 600) * 10);
    assert.deepEqual(clean.remembered, { id: 'spotless', name: 'Not a scratch' });
    const dented = new Scene().go(4, {}).end({ isFinished: true, totaledPercent: 50 });
    assert.equal(clean.points - dented.points, DRIVE.condition - Math.round(DRIVE.condition / 40) * 10 + DRIVE.noClaims);
  });

  it('pays by the metre for those who do not make it', () => {
    const half = new Scene().go(LENGTH / 2 / (100 / 3.6), {}).end();
    assert.ok(Math.abs(half.points - DRIVE.distance / 2) <= 20, `${half.points}`);
    assert.equal(half.lines.length, 1);
  });

  it('counts a jump by its report, and never the way the ramp was driven', () => {
    const stage = { id: 's', name: 'S', brief: '', unit: { one: 'car', many: 'cars' }, count: 40 };
    const scene = new Scene({ ...CAR, track: { ...track, stage } as TrackLayout });
    const jump: StageReport = {
      stage, cleared: 40, jumpMeters: 130, hasSurvived: true, points: 1, lines: [], isCleanSweep: true, lipKmh: 150, hasLandedOnWheels: true, turns: 0, bounced: 0, propsHit: 0,
    };
    scene.score.end({ jump, isDown: true, spanMeters: 120, totaledPercent: 10 });
    const report = scene.score.report();
    assert.equal(report.points, JUMP.allTargets + JUMP.cleanSweep + JUMP.distance + 20 + JUMP.onWheels + JUMP.survived + JUMP.condition * 0.81 + JUMP.softLanding);
    assert.equal(report.points, sum(report));
    assert.equal(report.remembered.name, 'Drove away');

    const quitter = new Scene({ ...CAR, track: { ...track, stage } as TrackLayout });
    quitter.score.end({ jump, isDown: false, spanMeters: 120, totaledPercent: 0 });
    assert.equal(quitter.score.report().points, 0, 'giving up over the last car does not clear it');
  });
});

describe('showing off', () => {
  const roll = (scene: Scene): Scene => scene.go(1, { air: true, rate: TURN }).go(1, {});

  it('pays for tricks, and half for the same one again', () => {
    const report = roll(roll(new Scene())).end();
    assert.deepEqual(report.lines.filter((l) => l.kind === 'trick').map((l) => [l.what, l.points]), [['Barrel roll', 500], ['Barrel roll', 250]]);
    assert.equal(report.remembered.name, 'Barrel roll');
    assert.equal(report.points, sum(report));
  });

  it('does not take a landed trick for an accident', () => {
    assert.deepEqual(roll(new Scene()).kinds, []);
  });

  it('pays more for every turn, but never more than a clean jump is worth', () => {
    const turns = (n: number): number => new Scene().go(n, { air: true, rate: TURN }).go(1, {}).end().ways.tricks;
    assert.deepEqual([1, 2, 4, 12].map(turns), [500, 1100, 2300, 3000]);
  });

  it('runs out of things to pay for', () => {
    const scene = new Scene();
    for (let i = 0; i < 12; i++) roll(scene);
    assert.equal(scene.end().ways.tricks, 500 + 250 + 130);
  });
});

describe('accidents', () => {
  const happens = (id: AccidentId, make: (scene: Scene) => unknown, place?: ScorePlace): void => {
    it(`${ACCIDENTS[id].name}`, () => {
      const scene = new Scene(place);
      make(scene);
      assert.ok(scene.kinds.includes(id), `only had ${scene.kinds.join(', ') || 'nothing'}`);
    });
  };

  happens('roly_poly', (s) => s.tumble(1.2));
  happens('tumble_dryer', (s) => s.tumble(4));
  happens('cartwheel', (s) => s.tumble(1.2, 'x'));
  happens('merry_go_round', (s) => s.go(3, { kmh: 40, axis: 'y', rate: 3 }));
  happens('penguin', (s) => {
    s.go(0.5, { air: true, rate: TURN });
    for (let i = 0; i < 10; i++) s.thump({ kind: 'scrape' }).go(0.2, { kmh: 60 });
  });
  happens('turtle', (s) => s.go(0.5, { air: true, rate: TURN }).thump().go(2.5, { kmh: 0 }));
  happens('nothing_to_see', (s) => s.tumble(1).go(3, {}));
  happens('lawn_dart', (s) => s.go(0.25, { air: true, axis: 'x', rate: -TURN, rise: -15 }).thump({ zone: 'front' }).go(0.1, { axis: 'x', kmh: 0 }));
  happens('pancake', (s) => s.go(1, { air: true, rise: -14 }).thump({ kind: 'landing', zone: 'wheels', damagePoints: 20 }).go(0.2, {}));
  happens('skipping_stone', (s) => {
    s.go(0.3, { air: true, rate: 1 });
    for (let i = 0; i < 6; i++) s.thump().go(0.5, { air: true, rate: 1 });
  });
  happens('air_mail', (s) => {
    s.car.position.x = EDGE + 5;
    s.go(5, { air: true, rise: -15 });
    assert.match(s.end().lines.find((l) => l.id === 'air_mail')!.why, / 41 m down/, 'and no deeper than the ground');
  });
  happens('top_shelf', (s) => {
    s.car.position.y = 3.5;
    s.go(1.5, { kmh: 0, air: true });
  });
  happens('pinball', (s) => {
    for (let i = 0; i < 3; i++) s.hit({ severity: 0.3 }).go(0.4, { kmh: 90 - i * 10 });
  });
  happens('strike', (s) => {
    s.car.position.z = -495;
    s.hit({ surface: 'prop' }).go(0.1, { moved: moved('cone') });
  });
  happens('woolly_bumper', (s) => {
    s.car.position.z = -515;
    s.hit({ surface: 'prop' }).go(0.1, { moved: moved('sheep') });
  });
  happens('full_stop', (s) => s.go(1, { kmh: 110 }).hit().go(0.2, { kmh: 5 }));
  happens('reverse_parking', (s) => s.go(1, { kmh: -60 }).hit({ zone: 'rear', worldNormal: v3(0, 0, -1) }).go(0.2, { kmh: 0 }));
  happens('convertible', (s) => {
    s.damage.zones = { ...s.damage.zones, roof: 30 };
    s.go(0.1, {});
  });
  happens('wheel_of_fortune', (s) => {
    s.car.wheels[1].isDetached = true;
    s.go(0.1, {});
  });
  happens('yard_sale', (s) => {
    for (const partId of ['wing', 'splitter', 'hood']) s.score.onLostPart({ partId, worldPoint: v3(), velocity: v3() });
    s.go(0.1, {});
  });
  happens('party_popper', (s) => {
    s.score.onLostPart({ partId: 'bottle', worldPoint: v3(), velocity: v3(), blast01: 0.8 });
    s.go(0.1, {});
  });
  happens('rubber_duck', (s) => {
    s.car.isAfloat = true;
    s.go(1.5, { kmh: 10 });
  });
  happens('write_off', (s) => {
    s.damage.isWrecked = true;
    s.go(0.1, {});
  });
  happens('pocket_knife', (s) => {
    s.car.trailer = trailer(true, Math.PI / 2);
    s.go(0.6, { kmh: 70 });
  });
  happens('separate_ways', (s) => {
    s.car.trailer = trailer(false, 0);
    for (let i = 0; i < 20; i++) {
      s.car.trailer.position.z -= 1;
      s.go(0.05, { kmh: 70 });
    }
  });
  happens('cannonball', (s) => throwRider(s, 12, 0.3));
  happens('room_for_one_more', (s) => throwRider(s, 12, 2.2));
  happens('return_to_sender', (s) => s.go(1, { kmh: -40 }).end({ isFinished: true, isBackwards: true }));

  it('all have a name, a line and a price', () => {
    assert.ok(Object.keys(ACCIDENTS).length >= 20);
    for (const [id, spec] of Object.entries(ACCIDENTS) as [AccidentId, AccidentSpec][]) {
      assert.equal(spec.id, id);
      assert.ok(spec.points >= 100 && (spec.most ?? spec.points) <= 800, id);
      assert.ok(spec.name.length <= 20, spec.name);
      for (const n of [1, 2, 7]) assert.match(spec.why(n), /^.{12,90}[.!]$/, id);
    }
  });

  it('do not happen to anybody driving normally', () => {
    const scene = new Scene().go(3, {}).go(0.6, { air: true, rate: 0.2 }).thump({ kind: 'landing', zone: 'wheels', damagePoints: 0.5 }).go(3, { kmh: 120 });
    scene.hit({ severity: 0.05, damagePoints: 0.2, zone: 'left', worldNormal: v3(1, 0, 0) }).go(1, {});
    assert.deepEqual(scene.kinds, []);
  });

  it('are not blamed on the driver when it was the weather', () => {
    const scene = new Scene();
    scene.car.position.z = -495;
    assert.deepEqual(scene.go(0.2, { moved: moved('cone') }).kinds, []);
  });
});

describe('one long disaster', () => {
  const happened = (...list: [AccidentId, number, number?][]): Accident[] =>
    list.map(([id, amount, chain = 0]) => ({ spec: ACCIDENTS[id], amount, chain, startS: 0, endS: 0, distanceMeters: 0 }));
  const points = (accidents: Accident[]): number => accidentLines(accidents).reduce((n, l) => n + l.points, 0);

  it('is worth more for every new kind of thing', () => {
    assert.equal(points(happened(['turtle', 1])), 100);
    assert.equal(points(happened(['turtle', 1], ['convertible', 1])), 350 * 1.2);
    assert.equal(points(happened(['turtle', 1], ['convertible', 1], ['write_off', 1])), 550 * 1.4);
  });

  it('and less every time for the same thing', () => {
    const lines = accidentLines(happened(['pinball', 3], ['pinball', 3], ['pinball', 3], ['pinball', 3], ['pinball', 3]));
    assert.deepEqual(lines.map((l) => l.points), [250, 130, 60]);
    assert.match(lines[1]!.why, /so half\.$/);
  });

  it('counts the same thing as the same in a later disaster too', () => {
    assert.equal(points(happened(['turtle', 1, 0], ['turtle', 1, 1])), 150);
  });

  it('never multiplies by more than the most', () => {
    const all = (Object.keys(ACCIDENTS) as AccidentId[]).map((id): [AccidentId, number] => [id, 1]);
    assert.match(accidentLines(happened(...all)).at(-1)!.what, new RegExp(`\u00d7${TIMES_MOST}$`));
  });

  it('ends once the driver has it under control', () => {
    const scene = new Scene().tumble(1).go(5, {}).tumble(1).go(1, {});
    assert.deepEqual([...new Set(scene.score.accidentsSoFar.map((a) => a.chain))], [0, 1]);
  });

  it('pays nothing for rolling on and on, or for rocking against a wall', () => {
    const rolling = new Scene().tumble(12);
    const before = rolling.end().ways.disaster;
    rolling.tumble(80);
    assert.ok(rolling.score.report().ways.disaster - before <= 500, `${before} became ${rolling.score.report().ways.disaster}`);

    const rocking = new Scene().go(2, {}).hit().go(0.3, { kmh: 0 });
    const once = rocking.score.points;
    for (let i = 0; i < 200; i++) rocking.go(0.4, { kmh: 30 }).hit({ severity: 0.3 }).go(0.4, { kmh: -30 });
    assert.equal(rocking.score.points, sum(rocking.score.report()));
    assert.ok(rocking.score.points - once < 400, `${once} became ${rocking.score.points}`);
    assert.equal(rocking.score.isGoingNowhere, true, 'and the game may call it a day');
  });

  it('is over after half a minute whatever happens', () => {
    const scene = new Scene().tumble(CHAIN_LONGEST_S + 3);
    scene.car.wheels[1].isDetached = true;
    scene.go(0.1, {});
    assert.equal(scene.score.accidentsSoFar.at(-1)!.chain, 1);
  });
});

describe('the end of a run', () => {
  it('adds up to exactly what it shows', () => {
    const scene = new Scene().go(6, {}).tumble(4).hit().go(0.3, { kmh: 0 });
    scene.damage.isWrecked = true;
    scene.go(3, { kmh: 0 });
    const report = scene.end();
    assert.equal(report.points, sum(report));
    assert.equal(report.points, report.ways.drive + report.ways.tricks + report.ways.disaster);
    assert.ok(report.lines.every((l) => l.points > 0 && l.points % 10 === 0 && l.what && l.why));
    assert.equal(report.remembered.name, 'Tumble dryer');
  });

  it('counts nothing that happens after a clean finish', () => {
    const scene = new Scene().go(4, {});
    const { points } = scene.end({ isFinished: true });
    scene.hit().go(0.3, { kmh: 0 }).tumble(4);
    assert.equal(scene.score.report().points, points);
  });

  it('but lets a disaster that crosses the line come to its end', () => {
    const scene = new Scene().tumble(2);
    const { points } = scene.end({ isFinished: true });
    scene.tumble(3);
    assert.ok(scene.score.report().points > points);
    scene.damage.isWrecked = true;
    scene.tumble(1);
    assert.ok(!scene.kinds.includes('write_off'), 'what it breaks past the line is free');
  });

  it('counts nothing after a jump that was survived', () => {
    const stage = { id: 's', name: 'S', brief: '', unit: { one: 'car', many: 'cars' }, count: 40 };
    const scene = new Scene({ ...CAR, track: { ...track, stage } as TrackLayout }).go(1, {}).hit().go(0.3, { kmh: 10 });
    const jump: StageReport = { stage, cleared: 3, jumpMeters: 30, hasSurvived: true, points: 1, lines: [], isCleanSweep: false, lipKmh: 90, hasLandedOnWheels: true, turns: 0, bounced: 0, propsHit: 0 };
    scene.score.end({ jump, isDown: true, spanMeters: 100, totaledPercent: 13 });
    const { points } = scene.score.report();
    scene.damage.isWrecked = true;
    scene.tumble(3);
    assert.equal(scene.score.report().points, points, '"Drove away" and "Write-off" on one page make no sense');
  });

  it('keeps counting a wreck until the dust has settled', () => {
    const scene = new Scene().go(4, {});
    const { points } = scene.end();
    scene.tumble(3);
    assert.ok(scene.score.report().points > points);
  });

  it('announces nothing that the total leaves out', () => {
    const stage = { id: 's', name: 'S', brief: '', unit: { one: 'car', many: 'cars' }, count: 40 };
    const jump = new Scene({ ...CAR, track: { ...track, stage } as TrackLayout }).go(1, {}).go(4, { air: true }).go(1, {});
    assert.deepEqual([jump.score.last, jump.score.points, jump.score.moments()], [null, 0, []], 'the flight has a line of its own');
    const course = new Scene().go(1, {}).go(4, { air: true }).go(1, {});
    assert.equal(course.score.last?.points, course.score.points);

    const again = new Scene().go(1, {});
    let last = again.score.last;
    for (let i = 0; i < 5; i++) {
      again.hit().go(0.2, { kmh: 0 }).go(4, {});
      if (i < 3) assert.notEqual(again.score.last, last, `number ${i + 1} is news`);
      else assert.equal(again.score.last, last, `number ${i + 1} is not`);
      last = again.score.last;
    }
  });

  it('shows the best moments first', () => {
    const scene = new Scene().go(1, { air: true, rate: TURN }).go(4, {}).tumble(9).hit().go(0.3, { kmh: 0 });
    const moments = scene.score.moments();
    assert.deepEqual(moments.map((m) => m.points), moments.map((m) => m.points).toSorted((a, b) => b - a));
    assert.ok(moments.some((m) => m.kind === 'trick') && moments.some((m) => m.kind === 'crash'));
    assert.ok(moments.every((m) => m.endS > m.startS));
    assert.equal(scene.score.highlight()!.label, moments[0]!.label);

    const crash = new Scene().go(2, {}).hit({ zone: 'left' }).go(0.3, { kmh: 10 }).tumble(8).score.highlight()!;
    assert.equal(crash.label, 'Tumble dryer');
    assert.ok(crash.startS < 3 && crash.endS > 9, 'all of the disaster, not only its best bit');
  });
});

describe('what to watch again', () => {
  const LONGEST = 11;
  const lasting = ({ startS, endS }: { startS: number; endS: number }): number => endS - startS;
  /** Bumping into one thing after another, without any of it amounting to much. */
  const trouble = (scene: Scene, seconds: number): Scene => {
    for (let t = 0; t < seconds; t += 2) scene.hit({ worldPoint: { ...scene.car.position }, severity: 0.2 }).go(0.2, { kmh: 0 }).go(1.8, { kmh: 70, axis: 'z', rate: 0, air: true });
    return scene;
  };
  const thrown = (scene: Scene): { fromS: number; toS: number } => {
    const fromS = scene.now;
    flyOff(scene, 60, 4);
    const toS = scene.now;
    scene.car.rider = undefined;
    return { fromS, toS };
  };

  it('is all of a short disaster', () => {
    const scene = new Scene().go(2, {}).hit({ zone: 'left' }).go(0.3, { kmh: 10 }).tumble(5);
    const clip = scene.score.highlight(LONGEST)!;
    assert.equal(clip.label, 'Tumble dryer');
    assert.ok(clip.startS < 2.6 && clip.endS > 7.5, `${clip.startS} to ${clip.endS}`);
  });

  for (const [where, before, after] of [['start', 0, 20], ['middle', 12, 10], ['end', 20, 0]] as const) {
    it(`has all of the best moment when that comes at the ${where} of a long disaster`, () => {
      const scene = trouble(new Scene().go(2, {}), before);
      const { fromS, toS } = thrown(scene);
      trouble(scene, after);
      const all = scene.score.accidentsSoFar;
      assert.ok(all.every((a) => a.chain === 0) && Math.max(...all.map((a) => a.endS)) - all[0]!.startS > LONGEST + 3, 'one disaster, longer than that');
      const clip = scene.score.highlight(LONGEST)!;
      assert.equal(clip.label, 'Human cannonball');
      assert.ok(clip.startS <= fromS + 0.05 && clip.endS >= toS - 0.4, `${clip.startS} to ${clip.endS}, thrown ${fromS} to ${toS}`);
      assert.ok(Math.abs(lasting(clip) - LONGEST) < 0.01, `${lasting(clip)}`);
      if (before > 0) assert.ok(clip.endS < toS + 0.1, 'rather what led up to it than what came after');
    });
  }

  it('keeps the beginning of something longer than that', () => {
    const scene = new Scene().go(2, {}).tumble(16);
    const clip = scene.score.highlight(LONGEST)!;
    assert.equal(clip.label, 'Tumble dryer');
    assert.ok(clip.startS < 3 && Math.abs(lasting(clip) - LONGEST) < 1e-6);
    assert.ok(Math.abs(lasting(scene.score.highlight(4)!) - 4) < 1e-6);
  });

  it('is the trick alone, for a trick', () => {
    const scene = new Scene().go(1, { air: true, rate: TURN }).go(5, {});
    const clip = scene.score.highlight(LONGEST)!;
    assert.deepEqual([clip.label, clip.endS < 2.5], ['Barrel roll', true]);
    assert.ok(Math.abs(lasting(scene.score.highlight(0.5)!) - 0.5) < 1e-6);
  });

  it('knows when it really began, for the photographs too', () => {
    const scene = new Scene().go(3, {});
    const { fromS, toS } = thrown(scene);
    const { startS, endS } = scene.score.moments().find((m) => m.label === 'Human cannonball')!;
    assert.ok(Math.abs(startS - fromS) < 0.05, `from the throw at ${fromS}, not from ${startS}`);
    assert.ok(endS > toS - 0.4 && endS <= toS + 0.01, `until they lie still at ${toS}, not ${endS}`);
    // As in src/look/evidence.ts.
    const photoS = startS + Math.min(0.9, (endS - startS) * 0.4);
    assert.ok(photoS > fromS + 0.5 && photoS < toS - 1, 'in full flight');
  });
});

describe('machines without a right way up', () => {
  const BALL: ScorePlace = { track, hasRoof: false, hasRightWayUp: false };

  it('get nothing for rolling along', () => {
    const scene = new Scene(BALL).go(4, { axis: 'x', rate: -20 });
    for (let i = 0; i < 20; i++) scene.thump({ zone: 'roof' }).go(0.5, { air: i % 2 === 0, axis: 'x', rate: -20 });
    assert.deepEqual([scene.kinds, scene.stunts.stunts], [[], []]);
  });

  it('still run into things', () => {
    assert.ok(new Scene(BALL).go(1, { axis: 'x', rate: -20, kmh: 110 }).hit().go(0.2, { kmh: 0 }).kinds.includes('full_stop'));
  });

  it('bring accidents of their own', () => {
    const spec: AccidentSpec = { id: 'coin_toss', name: 'Coin toss', why: () => 'Fell over like a dropped coin. Heads!', points: 300 };
    let isDown = false;
    const own: AccidentWatcher = {
      reset: () => { isDown = false; },
      update: (_dt, nowS, frame, chain) => {
        if (isDown || frame.vehicle.speedKmh > 5 || nowS < 1) return;
        isDown = true;
        chain.report(spec, 1, nowS, frame.distanceMeters);
      },
    };
    const scene = new Scene(BALL, [own]).go(1, { kmh: 110 }).hit().go(0.5, { kmh: 0 });
    const report = scene.end();
    assert.ok(report.lines.some((l) => l.what === 'Coin toss' && l.points === 300));
    assert.ok(report.lines.some((l) => l.kind === 'chain'));
  });
});

function moved(kind: string): PropState[] {
  return props.filter((p) => p.kind === kind).map((p) => ({ id: p.id, position: { ...p.position, y: p.position.y + 1 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }));
}

function trailer(isHitched: boolean, heading: number): TrailerState {
  const state = createReplayState().vehicle;
  return { position: v3(0, 1, 5), rotation: { x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) }, linearVelocity: v3(), angularVelocity: v3(), isHitched, wheels: [state.wheels[0], state.wheels[1]] };
}

/** Somebody comes off, flies on for some seconds and lies there. */
function flyOff(scene: Scene, meters: number, seconds: number): void {
  const at = v3(0, 1.5, scene.car.position.z);
  const pose = { position: at, rotation: { x: 0, y: 0, z: 0, w: 1 } };
  scene.car.rider = { isThrown: true, isSettled: false, parts: [pose, pose, pose] };
  const from = at.z;
  const steps = Math.round(seconds / DT);
  for (let i = 1; i <= steps; i++) {
    at.z = from - (meters * i) / steps;
    scene.go(DT, { kmh: 0, air: true });
  }
}

/** Somebody comes off, and ends up this far on and this high. */
function throwRider(scene: Scene, meters: number, height: number): void {
  const at = v3(0, 1.5, scene.car.position.z);
  const pose = { position: at, rotation: { x: 0, y: 0, z: 0, w: 1 } };
  scene.car.rider = { isThrown: true, isSettled: false, parts: [pose, pose, pose] };
  const from = at.z;
  for (let i = 1; i <= 10; i++) {
    at.z = from - (meters * i) / 10;
    scene.go(0.05, { kmh: 0 });
  }
  at.y = height;
  scene.go(1.2, { kmh: 0 });
}
