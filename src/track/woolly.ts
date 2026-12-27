import * as THREE from 'three';
import type { DynamicPropSpec, PropState, Vec3 } from '../shared/contract.ts';
import { FogLights } from '../weather/fog-lights.ts';
import { TRACTOR } from './hazard-shapes.ts';
import type { Course } from './layout.ts';
import { Flock } from './models/sheep.ts';
import type { SheepName } from './models/sheep.ts';

/** Whose eyes pass for headlamps, and how many of them: the winker has one open. */
const LAMPS: Readonly<Record<SheepName, 0 | 1 | 2>> = { ewe: 2, boss: 2, winker: 1, lamb: 0, shorn: 0 };

/** Every sheep of a course, and the lamps that they and the one real driver are taken for. */
export class Woolly {
  readonly root = new THREE.Group();
  readonly flock: Flock;
  private readonly lights: FogLights;
  /** Lamps of each sheep, and the first of them. */
  private readonly lamps: { count: 0 | 1 | 2; first: number }[] = [];
  private readonly slots = new Map<number, number>();
  private readonly specs: readonly DynamicPropSpec[];
  private readonly eyes = [new THREE.Vector3(), new THREE.Vector3()] as const;
  private readonly toward = new THREE.Vector3();

  constructor(specs: readonly DynamicPropSpec[], course: Course) {
    const { plan, line, spec } = course;
    const plans = plan.props.filter((p) => p.kind === 'sheep');
    this.specs = specs.filter((_, i) => plan.props[i]!.kind === 'sheep');
    this.specs.forEach((s, i) => this.slots.set(s.id, i));
    const isTractor = (s: number, lateral: number): boolean => plan.parked.some((p) => p.kind === 'tractor' && Math.abs(p.s - s) < 2 && Math.abs(p.lateral - lateral) < 1);
    this.flock = new Flock(plans.map(({ who = 'ewe', ledge, lift = 0, s, lateral }) => ({ who, isLeaper: ledge !== undefined, isOnTop: lift > 0 && !isTractor(s, lateral), isDriving: isTractor(s, lateral) })));
    let total = 0;
    for (const { who = 'ewe', ledge } of plans) {
      // Nobody drives along a cliff.
      const count = ledge === undefined ? LAMPS[who] : 0;
      this.lamps.push({ count, first: total });
      total += count;
    }
    const tractors = plan.parked.filter((p) => p.kind === 'tractor');
    this.lights = new FogLights(spec, total + tractors.length * TRACTOR.lights.length);
    for (const { s, lateral } of tractors) {
      const { tangent } = line.frame(s);
      this.toward.set(-tangent.x, -tangent.y, -tangent.z);
      for (const [x, y, z] of TRACTOR.lights) this.lights.place(total++, this.eyes[0].copy(line.point(s - z, lateral + x, y)), this.toward, 1, true);
    }
    this.root.add(this.flock.root, this.lights.mesh);
    this.reset();
  }

  sync(moved: readonly PropState[]): void {
    for (const { id, position, rotation } of moved) {
      const i = this.slots.get(id);
      if (i !== undefined) this.flock.sync(i, position, rotation);
    }
  }

  /** `seconds` since the last reset; may jump. */
  update(seconds: number, car: Vec3): void {
    this.flock.update(seconds, car);
    const [left, right] = this.eyes;
    for (let i = 0; i < this.lamps.length; i++) {
      const { count, first } = this.lamps[i]!;
      if (count === 0) continue;
      const open = this.flock.eyes(i, left, right);
      // A line through both eyes, and up: the rest is where they look. Heads turn a long way round.
      this.toward.set(car.x - left.x, 0, car.z - left.z).normalize();
      const facing = count === 1 ? 1 : Math.abs((right.x - left.x) * this.toward.z - (right.z - left.z) * this.toward.x) / Math.max(0.01, left.distanceTo(right));
      for (let k = 0; k < count; k++) this.lights.place(first + k, k ? right : left, this.toward, open * Math.min(1, Math.max(0, facing * 2.5 - 1)));
    }
  }

  reset(): void {
    this.flock.reset();
    this.sync(this.specs);
  }

  dispose(): void {
    this.flock.dispose();
    this.lights.dispose();
  }
}
