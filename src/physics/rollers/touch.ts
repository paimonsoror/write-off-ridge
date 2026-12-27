import type RAPIER from '@dimforge/rapier3d-compat';
import type { SurfaceKind, Vec3 } from '../../shared/contract.ts';
import { FIXED_DT } from '../tuning.ts';
import type { Prop } from '../world.ts';
import type { RollerBody } from './body.ts';
import { add, copy, cross, dot, set, vec } from './vectors.ts';

/** One surface the shell touched during a fixed step. Reused. */
export interface Touch {
  /** Pointing at the shell. */
  normal: Vec3;
  /** Speed lost along it, m/s. */
  dv: number;
  surface: SurfaceKind;
  /** The loose thing it was, or null for the scenery. */
  prop: Prop | null;
  weight: number;
}

const MOST = 8;
/** Contacts this much apart after the step's motion aren't touching, m. */
const SLOP = 0.012;
/** Normals closer together than this (cosine) are one surface: a road is many triangles. */
const SAME = 0.96;

/**
 * What the solver did to the shell in one step, read from its change of speed and shared out over
 * the surfaces it touched. Rapier's impulses per contact can't be trusted against meshes (0.21).
 */
export class Touches {
  readonly list: Touch[] = Array.from({ length: MOST }, () => ({ normal: vec(), dv: 0, surface: 'asphalt' as const, prop: null, weight: 0 }));
  count = 0;
  private readonly surfaces: ReadonlyMap<number, SurfaceKind>;
  private readonly props: ReadonlyMap<number, Prop>;
  private world!: RAPIER.World;
  private collider!: RAPIER.Collider;
  private body!: RollerBody;
  private before!: Vec3;
  private other!: RAPIER.Collider;
  private readonly normal = vec();
  private readonly arm = vec();
  private readonly speed = vec();
  private readonly rest = vec();

  constructor(surfaces: ReadonlyMap<number, SurfaceKind>, props: ReadonlyMap<number, Prop>) {
    this.surfaces = surfaces;
    this.props = props;
  }

  /** `before` is the velocity that went into the step; `body.velocity` the one that came out. */
  read(world: RAPIER.World, collider: RAPIER.Collider, body: RollerBody, before: Vec3): void {
    this.world = world;
    this.collider = collider;
    this.body = body;
    this.before = before;
    this.count = 0;
    const { rest, list } = this;
    copy(body.velocity, rest);
    add(rest, before, -1);
    if (dot(rest, rest) < 1e-7) return;
    world.contactPairsWith(collider, this.onPair);
    // The most violent one takes its part first.
    for (let done = 0; done < this.count; done++) {
      let most = done;
      for (let i = done + 1; i < this.count; i++) if (list[i]!.weight > list[most]!.weight) most = i;
      const touch = list[most]!;
      list[most] = list[done]!;
      list[done] = touch;
      touch.dv = Math.max(0, dot(rest, touch.normal));
      add(rest, touch.normal, -touch.dv);
    }
  }

  private readonly onPair = (other: RAPIER.Collider): void => {
    this.other = other;
    this.world.contactPair(this.collider, other, this.onManifold);
  };

  private readonly onManifold = (manifold: RAPIER.TempContactManifold, flipped: boolean): void => {
    const points = manifold.numContacts();
    if (points === 0) return;
    const { normal: n, arm, speed, body, before } = this;
    manifold.normal(n);
    // From the first shape to the second; wanted is from the other thing to the shell.
    if (!flipped) set(n, -n.x, -n.y, -n.z);
    let gap = Infinity;
    for (let i = 0; i < points; i++) gap = Math.min(gap, manifold.contactDist(i));
    const prop = this.props.get(this.other.handle) ?? null;
    body.armTo(n, arm);
    cross(body.turning, arm, speed);
    add(speed, before, 1);
    if (prop) add(speed, prop.velocity, -1);
    const closing = -dot(speed, n);
    if (gap - closing * FIXED_DT > SLOP) return;
    const weight = Math.max(0, closing) + 0.05;
    for (let i = 0; i < this.count; i++) {
      const touch = this.list[i]!;
      if (touch.prop !== prop || dot(touch.normal, n) < SAME) continue;
      touch.weight = Math.max(touch.weight, weight);
      return;
    }
    if (this.count === MOST) return;
    const touch = this.list[this.count++]!;
    copy(n, touch.normal);
    touch.dv = 0;
    touch.weight = weight;
    touch.prop = prop;
    touch.surface = prop ? 'prop' : this.surfaces.get(this.other.handle) ?? 'asphalt';
  };
}
