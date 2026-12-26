import RAPIER from '@dimforge/rapier3d-compat';
import { blastFrom, BreakOff } from '../mods/index.ts';
import type { CastSegment, FittedPart } from '../mods/index.ts';
import type { LostPartEvent, Quat, SurfaceKind, Vec3 } from '../shared/contract.ts';
import type { DamageModel, ShellHit } from './damage.ts';
import type { Tumble } from './tumble.ts';
import * as T from './tuning.ts';
import type { Vehicle } from './vehicle.ts';

/** Where the car was and is around one fixed step, and how it was moving into it. */
export interface StepMotion {
  prevPosition: Vec3;
  prevRotation: Quat;
  position: Vec3;
  rotation: Quat;
  velocity: Vec3;
  spin: Vec3;
}

/** Bolted-on parts during a run: what they hit, when they let go, and the bottle going up. */
export class BoltOns {
  private readonly breakOff = new BreakOff();
  private readonly surfaceOf: (handle: number) => SurfaceKind;
  private parts: readonly FittedPart[] = [];
  private bottle = -1;
  private world: RAPIER.World | null = null;
  private queue: LostPartEvent[] = [];
  private readonly solid: ShellHit[] = [];
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });

  constructor(surfaceOf: (handle: number) => SurfaceKind) {
    this.surfaceOf = surfaceOf;
  }

  reset(world: RAPIER.World, sim: Vehicle): void {
    const { mods, config, spec } = sim.params;
    this.world = world;
    this.parts = mods.parts;
    this.bottle = mods.parts.findIndex((part) => part.slot === 'nitrous');
    this.breakOff.reset(mods.parts, -(spec.halfExtents.y + config.rideHeight));
    this.queue = [];
  }

  drain(): LostPartEvent[] {
    const out = this.queue;
    this.queue = [];
    return out;
  }

  /** After the crash and tumble code, so a blast adds to whatever they made of the hit. */
  update(
    dt: number, sim: Vehicle, body: RAPIER.RigidBody, motion: StepMotion, hits: readonly ShellHit[], hitCount: number,
    isNearSolid: boolean, damage: DamageModel, tumble: Tumble,
  ): void {
    if (this.parts.length === 0) return;
    const { solid, breakOff, parts, bottle } = this;
    let jolt = 0;
    solid.length = 0;
    for (let i = 0; i < hitCount; i++) {
      const hit = hits[i]!;
      // Still brushing past something it has already paid for.
      if (hit.damageShare === 0) continue;
      solid.push(hit);
      jolt = Math.max(jolt, hit.dv);
    }
    let travel = 0;
    for (const wheel of sim.wheels) travel = Math.max(travel, wheel.travel);
    const strikes = breakOff.update(
      { ...motion, com: sim.com },
      { isRoadClear: sim.groundedCount >= 3 && !sim.isShellTouching && !isNearSolid, isShellTouching: sim.isShellTouching || hitCount > 0, travel },
      solid, solid.length, this.cast,
    );

    let isBottleTorn = false;
    const maskBefore = breakOff.lostMask;
    for (const { index, speed, isLost, worldPoint, velocity } of strikes) {
      if (index === bottle) {
        jolt = Math.max(jolt, speed);
        isBottleTorn = isLost;
        // Its event waits until we know whether it bursts.
        if (isLost) continue;
      }
      if (isLost) this.queue.push({ partId: parts[index]!.id, worldPoint, velocity });
    }

    const gas = sim.nitrous.hit(dt, jolt, isBottleTorn);
    if (gas > 0) this.explode(sim, body, gas, damage, tumble);
    else if (isBottleTorn) {
      const strike = strikes.find((s) => s.index === bottle)!;
      this.queue.push({ partId: parts[bottle]!.id, worldPoint: strike.worldPoint, velocity: strike.velocity });
    }
    if (strikes.some((s) => s.isLost) || breakOff.lostMask !== maskBefore) sim.loseParts(breakOff.lostMask);
  }

  private explode(sim: Vehicle, body: RAPIER.RigidBody, gas01: number, damage: DamageModel, tumble: Tumble): void {
    const { params: p, right: r, up: u, back: b } = sim;
    const part = this.parts[this.bottle]!;
    const blast = blastFrom(p.mods.nitrous!, gas01, part.position, {
      massKg: p.mass, inertia: p.inertia, centerOfMass: p.spec.centerOfMass, right: r, up: u, back: b,
    });
    const v = body.linvel(), w = body.angvel();
    const s = blast.localSpin;
    v.x += blast.velocity.x; v.y += blast.velocity.y; v.z += blast.velocity.z;
    w.x += r.x * s.x + u.x * s.y + b.x * s.z;
    w.y += r.y * s.x + u.y * s.y + b.y * s.z;
    w.z += r.z * s.x + u.z * s.y + b.z * s.z;
    body.setLinvel(v, true);
    body.setAngvel(w, true);
    const strength = Math.hypot(blast.velocity.x, blast.velocity.y, blast.velocity.z);
    if (strength > T.BLAST_TUMBLE_SPEED || tumble.isActive) {
      tumble.start(sim, v, w, true);
      sim.isTumbling = true;
    }

    const at = sim.localToWorld(part.position.x, part.position.y, part.position.z, { x: 0, y: 0, z: 0 });
    damage.explode(blast.points, part.position, at, u);
    this.breakOff.drop(this.bottle);
    this.queue.push({
      partId: part.id,
      worldPoint: at,
      // What is left of the bottle goes the other way.
      velocity: { x: v.x + u.x * 5, y: v.y + u.y * 5, z: v.z + u.z * 5 },
      blast01: gas01,
    });
  }

  private readonly cast: CastSegment = (from, to, normal) => {
    const { origin, dir } = this.ray;
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (length < 1e-5) return -1;
    origin.x = from.x; origin.y = from.y; origin.z = from.z;
    dir.x = dx / length; dir.y = dy / length; dir.z = dz / length;
    const hit = this.world!.castRayAndGetNormal(this.ray, length, true, RAPIER.QueryFilterFlags.ONLY_FIXED);
    if (!hit || hit.timeOfImpact <= 0) return -1;
    // Coming back up through the ground from below isn't hitting it.
    const surface = this.surfaceOf(hit.collider.handle);
    if (hit.normal.y < -0.2 && (surface === 'asphalt' || surface === 'grass' || surface === 'rock')) return -1;
    normal.x = hit.normal.x; normal.y = hit.normal.y; normal.z = hit.normal.z;
    return hit.timeOfImpact;
  };
}
