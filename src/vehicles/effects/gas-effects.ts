import * as THREE from 'three';
import type { Vec3, VehicleState } from '../../shared/contract.ts';
import type { Outlet } from '../../mods/index.ts';
import { FLAME, PUFF, SPARK } from './particles.ts';
import type { ParticlePool } from './particles.ts';

/** Boost flame puffs per second from each pipe, fewer each when there are many pipes. */
const JET_RATE = 110;
const PURGE_SECONDS = 0.4;
const PURGE_RATE = 60;

const at = new THREE.Vector3();
const dir = new THREE.Vector3();
const rand = (spread: number): number => (Math.random() - 0.5) * 2 * spread;

/** Everything that burns or hisses: backfires, nitrous flames, the purge and the bottle going up. */
export class GasEffects {
  private readonly particles: ParticlePool;
  private jetDebt = 0;
  private purgeDebt = 0;
  private purgeLeft = 0;
  private popFor = 0;
  private nextPop = 0;
  private lastThrottle = 0;
  private wasBoosting = false;
  private isArmed = true;

  constructor(particles: ParticlePool) {
    this.particles = particles;
  }

  reset(): void {
    this.jetDebt = this.purgeDebt = this.purgeLeft = this.popFor = this.nextPop = this.lastThrottle = 0;
    this.wasBoosting = false;
    this.isArmed = true;
  }

  /** `crackle` is the exhaust's own, 0..1, so pops look as loud as they sound. */
  update(dt: number, state: VehicleState, root: THREE.Object3D, v: THREE.Vector3, outlets: readonly Outlet[], purge: Outlet | null, crackle: number): void {
    const isBoosting = state.isBoosting ?? false;
    if (purge) {
      // Clear the lines on the start line and again each time the bottle opens.
      const isLaunching = this.isArmed && state.throttle > 0.3;
      if (isLaunching || (isBoosting && !this.wasBoosting)) this.purgeLeft = PURGE_SECONDS;
      if (isLaunching) this.isArmed = false;
      this.hiss(dt, root, v, purge);
    }
    this.wasBoosting = isBoosting;
    if (isBoosting) this.jets(dt, root, v, outlets);

    if (this.lastThrottle > 0.5 && state.throttle <= 0.5 && state.rpm01 > 0.45 && crackle >= 0.05) this.popFor = 0.25 + crackle * 0.8;
    this.lastThrottle = state.throttle;
    if (this.popFor <= 0) return;
    this.popFor -= dt;
    this.nextPop -= dt;
    if (this.nextPop > 0) return;
    this.nextPop = 0.04 + Math.random() * 0.14;
    this.pop(root, v, outlets[Math.floor(Math.random() * outlets.length)]!, crackle);
  }

  private aim(root: THREE.Object3D, { position, direction }: Outlet): void {
    at.copy(position).applyQuaternion(root.quaternion).add(root.position);
    dir.copy(direction).applyQuaternion(root.quaternion);
  }

  /** A particle that leaves the pipe at `speed` while keeping up with the car. */
  private puff(kind: number, v: THREE.Vector3, ahead: number, speed: number, size: number, grow: number, life: number, r: number, g: number, b: number, a: number): void {
    this.particles.spawn(
      kind,
      at.x + dir.x * ahead + rand(size * 0.12), at.y + dir.y * ahead + rand(size * 0.12), at.z + dir.z * ahead + rand(size * 0.12),
      v.x + dir.x * speed, v.y + dir.y * speed, v.z + dir.z * speed,
      size, grow, life, r, g, b, a,
    );
  }

  private jets(dt: number, root: THREE.Object3D, v: THREE.Vector3, outlets: readonly Outlet[]): void {
    this.jetDebt = Math.min(4, this.jetDebt + (JET_RATE / Math.sqrt(outlets.length)) * dt);
    while (this.jetDebt >= 1) {
      this.jetDebt--;
      for (const outlet of outlets) {
        this.aim(root, outlet);
        const flick = 0.7 + Math.random() * 0.6;
        // A long blue tongue with a white-hot root, brighter than white so daylight can't wash it out.
        this.puff(FLAME, v, -0.02, 13, 0.62 * flick, -2, 0.13, 0.35, 0.95, 3.6, 1);
        this.puff(FLAME, v, -0.04, 7, 0.4 * flick, -1.6, 0.09, 1.3, 2.2, 4, 1);
        if (flick > 1.22) this.puff(FLAME, v, 0.5, 11, 0.5, 0.6, 0.12, 3, 1.1, 0.25, 0.9);
      }
    }
  }

  private pop(root: THREE.Object3D, v: THREE.Vector3, outlet: Outlet, crackle: number): void {
    this.aim(root, outlet);
    const size = 0.3 + crackle * 0.5 * (0.5 + Math.random());
    this.puff(FLAME, v, size * 0.4, 5, size, 0.9, 0.09 + Math.random() * 0.05, 3, 1.3, 0.3, 1);
    this.puff(FLAME, v, size * 0.2, 3, size * 0.6, 0.2, 0.06, 4, 3.4, 2, 1);
    if (crackle > 0.5) this.puff(SPARK, v, 0.1, 7, 0.02, -0.02, 0.2, 1, 0.6, 0.2, 1);
  }

  private hiss(dt: number, root: THREE.Object3D, v: THREE.Vector3, purge: Outlet): void {
    if (this.purgeLeft <= 0) return;
    this.purgeLeft -= dt;
    this.purgeDebt = Math.min(5, this.purgeDebt + PURGE_RATE * dt);
    this.aim(root, purge);
    while (this.purgeDebt >= 1) {
      this.purgeDebt--;
      this.puff(PUFF, v, Math.random() * 0.15, 4 + Math.random() * 3, 0.1, 1.5, 0.45 + Math.random() * 0.25, 0.93, 0.96, 1, 0.5);
    }
  }

  /** The bottle bursts: a flash, a ball of fire, and black smoke that hangs over the road. */
  explode(point: Vec3, v: THREE.Vector3, size: number): void {
    const k = 0.55 + 0.45 * size;
    const spray = (kind: number, count: number, spread: number, carry: number, speed: number, lift: number, make: () => readonly [number, number, number, number, number, number, number]): void => {
      for (let i = 0; i < count; i++) {
        dir.set(rand(1), rand(0.7) + 0.35, rand(1)).normalize();
        const out = speed * (0.4 + Math.random() * 0.6);
        this.particles.spawn(
          kind,
          point.x + dir.x * spread * Math.random(), point.y + dir.y * spread * Math.random(), point.z + dir.z * spread * Math.random(),
          v.x * carry + dir.x * out, v.y * carry + dir.y * out + lift, v.z * carry + dir.z * out,
          ...make(),
        );
      }
    };
    spray(PUFF, 26, 0.9 * k, 0.55, 4 * k, 2.2, () => {
      const g = 0.05 + Math.random() * 0.1;
      return [0.9 * k, 1.7, 1.5 + Math.random() * 1.3, g, g, g * 1.05, 0.62];
    });
    spray(FLAME, 34, 0.7 * k, 0.75, 6.5 * k, 1.2, () => {
      const hot = Math.random();
      return [(0.8 + Math.random() * 0.9) * k, 1.5, 0.3 + Math.random() * 0.5, 1, 0.34 + hot * 0.34, 0.05 + hot * 0.12, 0.95];
    });
    spray(SPARK, 40, 0.3, 0.6, 13 * k, 2.5, () => [0.03 + Math.random() * 0.03, -0.02, 0.5 + Math.random() * 0.7, 1, 0.6 + Math.random() * 0.3, 0.25, 1]);
    // The flash, for a couple of frames.
    this.particles.spawn(FLAME, point.x, point.y + 0.2, point.z, v.x, v.y, v.z, 5.5 * k, 9, 0.13, 1, 0.93, 0.72, 1);
  }
}
