import * as THREE from 'three';
import type { ImpactEvent, SurfaceKind, Vec3 } from '../../shared/contract.ts';
import { dustOf, tireSmoke } from '../effects/dust.ts';
import { LooseBody, stepLooseBody } from '../effects/loose-bodies.ts';
import { ParticlePool, PUFF, SHARD, SPARK } from '../effects/particles.ts';
import { scrapGeometry } from '../rides/ride-effects.ts';

const SCRAP_COUNT = 40;
const HARD: ReadonlySet<SurfaceKind> = new Set<SurfaceKind>(['asphalt', 'ramp', 'bump', 'concrete', 'metal', 'rock']);
const v1 = new THREE.Vector3();
const e1 = new THREE.Euler();
const m1 = new THREE.Matrix4();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const rand = (spread: number): number => (Math.random() - 0.5) * 2 * spread;

/** What a roller is on. */
export interface Contact {
  point: Vec3;
  normal: Vec3;
  surface: SurfaceKind;
  /** 0 = rolling, 1 = sliding or spinning. */
  slip: number;
}

/** Dust, mud, snow, spray, sparks and flakes. Nothing here outlasts a repair. */
export class RollerEffects {
  readonly root = new THREE.Group();
  readonly particles = new ParticlePool();
  readonly groundPoint = new THREE.Vector3();
  readonly groundNormal = new THREE.Vector3(0, 1, 0);
  readonly velocity = new THREE.Vector3();
  isOnSnow = false;
  isWet = false;
  private readonly scrap: THREE.InstancedMesh;
  private readonly bodies: LooseBody[] = [];
  private next = 0;
  private dustDebt = 0;
  private sprayDebt = 0;
  private sparkDebt = 0;

  constructor(chips: readonly number[], material: THREE.Material) {
    this.scrap = new THREE.InstancedMesh(scrapGeometry(), material, SCRAP_COUNT);
    this.scrap.name = 'ride-scrap';
    this.scrap.frustumCulled = false;
    this.scrap.visible = false;
    this.scrap.receiveShadow = true;
    const tint = new THREE.Color();
    for (let i = 0; i < SCRAP_COUNT; i++) {
      this.scrap.setMatrixAt(i, ZERO);
      this.scrap.setColorAt(i, tint.setHex(chips[i % chips.length]!));
      this.bodies.push(new LooseBody());
    }
    this.root.add(this.scrap, this.particles.mesh);
  }

  standOn(contact: Contact | null): void {
    if (!contact) return;
    this.groundPoint.copy(contact.point);
    this.groundNormal.copy(contact.normal);
  }

  /** `tread` is how much a wheel picks up and throws, `metal` how much of it strikes sparks. */
  update(dt: number, contact: Contact | null, rimSpeed: number, half: number, tread: number, metal: number, home: THREE.Vector3): void {
    if (contact) this.kickUp(dt, contact, rimSpeed, half, tread, metal);
    this.stepScrap(dt, home);
    this.particles.update(dt, this.groundPoint, this.groundNormal);
  }

  private kickUp(dt: number, { point: c, surface, slip }: Contact, rimSpeed: number, half: number, tread: number, metal: number): void {
    const { velocity: v, particles } = this;
    const speed = v.length();
    const isSoft = surface === 'grass' || surface === 'rock' || (this.isOnSnow && HARD.has(surface));
    const rate = isSoft ? Math.min(34, (speed * 0.9 + slip * 12) * (0.5 + tread)) * (speed > 3 ? 1 : 0) : slip > 0.7 && speed > 3 ? Math.min(26, (slip - 0.55) * 34) * Math.max(0.4, tread) : 0;
    this.dustDebt = Math.min(5, this.dustDebt + rate * dt);
    while (this.dustDebt >= 1) {
      this.dustDebt--;
      const d = isSoft ? dustOf(surface, this.isOnSnow) : tireSmoke(this.isOnSnow);
      const k = 0.85 + Math.random() * 0.3;
      particles.spawn(PUFF, c.x + rand(half), c.y + 0.1, c.z + rand(0.12), v.x * 0.25 + rand(0.8), 0.7 + Math.random() * (1 + tread), v.z * 0.25 + rand(0.8), 0.34 + 0.16 * tread, 1.8, 0.8 + Math.random() * 0.5, d[0] * k, d[1] * k, d[2] * k, isSoft ? 0.5 : 0.42);
    }
    // Clods, slush or water leave the back of the wheel at the speed of its rim, and go up and back.
    const throws = isSoft || this.isWet ? Math.min(60, Math.abs(rimSpeed) * 2.2) * tread * (this.isWet && !isSoft ? 2 : 1) : 0;
    this.sprayDebt = Math.min(6, this.sprayDebt + throws * dt);
    while (this.sprayDebt >= 1) {
      this.sprayDebt--;
      const fling = Math.min(11, Math.abs(rimSpeed) * 0.42) * (0.6 + Math.random() * 0.5);
      const along = speed > 0.5 ? 1 / speed : 0;
      const up = fling * (0.35 + Math.random() * 0.45);
      const [bx, bz] = [v.x * (1 - fling * along * 0.8), v.z * (1 - fling * along * 0.8)];
      const [x, y, z] = [c.x + rand(half), c.y + 0.08, c.z + rand(0.1)];
      if (this.isWet && !isSoft) {
        // Water: two drops for every breath of mist.
        if (Math.random() < 0.33) particles.spawn(PUFF, x, y, z, bx + rand(0.8), up * 0.6, bz + rand(0.8), 0.16, 1.1, 0.4 + Math.random() * 0.3, 0.72, 0.8, 0.88, 0.13);
        else particles.spawn(SHARD, x, y, z, bx + rand(0.9), up * 1.1, bz + rand(0.9), 0.014 + Math.random() * 0.016, 0, 0.45 + Math.random() * 0.35, 0.8, 0.88, 0.95, 0.75);
        continue;
      }
      const [r, g, b] = dustOf(surface, this.isOnSnow);
      const dark = this.isOnSnow ? 1 : 0.55;
      particles.spawn(PUFF, x, y, z, bx + rand(0.5), up, bz + rand(0.5), 0.05 + Math.random() * 0.06, 0.06, 0.5 + Math.random() * 0.4, r * dark, g * dark, b * dark, 0.85);
    }
    if (metal <= 0 || !HARD.has(surface) || this.isOnSnow || speed < 5) return;
    this.sparkDebt = Math.min(5, this.sparkDebt + metal * Math.min(60, speed * 2.4) * dt);
    while (this.sparkDebt >= 1) {
      this.sparkDebt--;
      this.spark(v1.set(c.x + (Math.random() < 0.5 ? -half : half), c.y + 0.03, c.z), 0.65, 0.6);
    }
  }

  spark(at: Vec3, carry: number, spread: number): void {
    const hot = Math.random();
    this.particles.spawn(SPARK, at.x + rand(0.05), at.y + rand(0.03), at.z + rand(0.05), this.velocity.x * carry + rand(3.2 * spread), 1 + Math.random() * 3.6 * spread, this.velocity.z * carry + rand(3.2 * spread), 0.022 + Math.random() * 0.016, -0.02, 0.25 + Math.random() * 0.45, 1, 0.42 + hot * 0.4, 0.06 + hot * 0.4, 1);
  }

  puff(count: number, at: Vec3, c: readonly [number, number, number], speed: number, size: number, alpha: number): void {
    for (let i = 0; i < count; i++) {
      const k = 0.85 + Math.random() * 0.3;
      this.particles.spawn(PUFF, at.x + rand(0.2), at.y + rand(0.1), at.z + rand(0.2), this.velocity.x * 0.3 + rand(speed), 0.4 + Math.random() * speed * 0.6, this.velocity.z * 0.3 + rand(speed), size, size * 2.4, 0.7 + Math.random() * 0.7, c[0] * k, c[1] * k, c[2] * k, alpha);
    }
  }

  /** Splinters of clear plastic. */
  splinters(at: Vec3, count: number, spread: number): void {
    for (let i = 0; i < count; i++) {
      const g = 0.7 + Math.random() * 0.8;
      this.particles.spawn(SHARD, at.x + rand(spread), at.y + rand(spread), at.z + rand(spread), this.velocity.x * 0.75 + rand(2.6), 0.6 + Math.random() * 2.8, this.velocity.z * 0.75 + rand(2.6), 0.05 * (0.6 + Math.random()), 0, 0.7 + Math.random() * 0.6, g * 0.9, g, g * 1.04, 0.9);
    }
  }

  /** Thirty-three centilitres, all at once. */
  coffee(at: Vec3): void {
    for (let i = 0; i < 46; i++) {
      const k = 0.7 + Math.random() * 0.6;
      const out = Math.random() * Math.PI * 2;
      const fast = 0.4 + Math.random() * 1.7;
      this.particles.spawn(PUFF, at.x + rand(0.05), at.y + rand(0.05), at.z + rand(0.05), Math.cos(out) * fast, 0.3 + Math.random() * 1.9, Math.sin(out) * fast, 0.03 + Math.random() * 0.06, 0.02, 0.9 + Math.random() * 0.7, 0.11 * k, 0.045 * k, 0.014 * k, 0.95);
    }
  }

  impact(e: ImpactEvent, sparks: number): void {
    const { severity, worldPoint: at, surface } = e;
    const isHard = HARD.has(surface);
    if (e.kind === 'landing') this.puff(Math.round(4 + severity * 12), at, dustOf(surface, this.isOnSnow), 2 + severity * 2.8, 0.42 + severity * 0.38, 0.42);
    else if (e.kind === 'crash' && severity > 0.08) this.puff(Math.round(2 + severity * 8), at, dustOf(surface, this.isOnSnow), 1.5 + severity * 2.4, 0.4 + severity * 0.35, 0.4);
    if (isHard) for (let i = 0; i < sparks * (4 + severity * 26); i++) this.spark(at, 0.45, 0.6 + severity * 0.9);
    if (e.kind !== 'scrape' && (e.damagePoints > 0.5 || severity > 0.25)) this.throwScrap(e.damagePoints, severity, at, e.worldNormal);
  }

  throwScrap(points: number, severity: number, at: Vec3, normal: Vec3): void {
    const count = Math.min(11, 2 + Math.round(points * 0.6 + severity * 4));
    for (let k = 0; k < count; k++) {
      const b = this.bodies[this.next]!;
      this.next = (this.next + 1) % SCRAP_COUNT;
      const size = 0.018 + Math.random() * 0.045;
      b.half.set(size * (0.6 + Math.random() * 0.6), size * 0.25, size);
      b.launch();
      b.position.set(at.x + rand(0.16), at.y + rand(0.1) + 0.05, at.z + rand(0.16));
      b.rotation.setFromEuler(e1.set(rand(3), rand(3), rand(3)));
      const push = 1.1 + severity * 2.6;
      b.velocity.set(this.velocity.x * (0.45 + Math.random() * 0.45) + normal.x * push + rand(2.4), Math.max(0, this.velocity.y) * 0.5 + 1.2 + Math.random() * 3.2, this.velocity.z * (0.45 + Math.random() * 0.45) + normal.z * push + rand(2.4));
      b.spin.set(rand(16), rand(16), rand(16));
      b.planePoint.copy(this.groundPoint);
      b.planeNormal.copy(this.groundNormal);
    }
    this.scrap.visible = true;
  }

  private stepScrap(dt: number, home: THREE.Vector3): void {
    if (!this.scrap.visible) return;
    let hasMoved = false;
    this.bodies.forEach((b, i) => {
      if (!b.active || b.isAsleep) return;
      hasMoved = true;
      if (b.position.distanceToSquared(home) < 100) {
        b.planePoint.copy(this.groundPoint);
        b.planeNormal.copy(this.groundNormal);
      }
      stepLooseBody(b, dt);
      this.scrap.setMatrixAt(i, m1.compose(b.position, b.rotation, v1.set(b.half.x * 2, b.half.y * 4, b.half.z * 2)));
    });
    if (hasMoved) this.scrap.instanceMatrix.needsUpdate = true;
  }

  reset(): void {
    this.bodies.forEach((b, i) => {
      b.active = false;
      this.scrap.setMatrixAt(i, ZERO);
    });
    this.scrap.instanceMatrix.needsUpdate = true;
    this.scrap.visible = false;
    this.dustDebt = this.sprayDebt = this.sparkDebt = 0;
    this.velocity.set(0, 0, 0);
    this.particles.clear();
  }

  dispose(): void {
    this.root.removeFromParent();
    this.scrap.geometry.dispose();
    this.scrap.dispose();
    this.particles.dispose();
  }
}
