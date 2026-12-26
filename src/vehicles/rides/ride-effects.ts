import * as THREE from 'three';
import type { DamageState, ImpactEvent, SurfaceKind, Vec3, VehicleState } from '../../shared/contract.ts';
import { GasEffects } from '../effects/gas-effects.ts';
import { LooseBody, stepLooseBody } from '../effects/loose-bodies.ts';
import { FLAME, ParticlePool, PUFF, SHARD, SPARK } from '../effects/particles.ts';
import { PartBuilder } from '../mesh/part-builder.ts';
import { surf } from '../mesh/surfaces.ts';
import type { Machine } from './machines/machine.ts';

const SCRAP_COUNT = 40;
const HARD: ReadonlySet<SurfaceKind> = new Set<SurfaceKind>(['asphalt', 'ramp', 'bump', 'concrete', 'metal', 'rock']);
/** Dust colour thrown up by each surface, linear RGB. The cars use the same. */
const DUST: Record<SurfaceKind, readonly [number, number, number]> = {
  asphalt: [0.42, 0.42, 0.43],
  ramp: [0.62, 0.62, 0.63],
  bump: [0.56, 0.53, 0.45],
  grass: [0.42, 0.34, 0.2],
  rock: [0.52, 0.41, 0.29],
  concrete: [0.6, 0.58, 0.53],
  metal: [0.42, 0.42, 0.43],
  prop: [0.52, 0.42, 0.29],
};

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const e1 = new THREE.Euler();
const m1 = new THREE.Matrix4();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const rand = (spread: number): number => (Math.random() - 0.5) * 2 * spread;

function scrapGeometry(): THREE.BufferGeometry {
  const b = new PartBuilder();
  const s = surf(0xffffff, 0.5, 0.2, 0.5);
  const p = [[-0.5, 0.05, -0.4], [0.1, -0.12, -0.5], [0.5, 0.1, 0.05], [0.12, -0.05, 0.5], [-0.42, 0.14, 0.3]] as const;
  for (let i = 1; i < 4; i++) {
    b.tri(p[0], p[i]!, p[i + 1]!, s);
    b.tri(p[0], p[i + 1]!, p[i]!, s);
  }
  const d = b.build();
  const g = new THREE.BufferGeometry();
  for (const [name, array, size] of [['position', d.position, 3], ['normal', d.normal, 3], ['color', d.color, 3], ['aSurf', d.surf, 4], ['aRest', d.position, 3], ['uv', d.uv, 2]] as const) g.setAttribute(name, new THREE.BufferAttribute(array, size));
  g.setIndex(new THREE.BufferAttribute(d.index, 1));
  return g;
}

/** Sparks, dust, smoke, fire and small debris around a ride. Nothing here outlasts a repair. */
export class RideEffects {
  readonly root = new THREE.Group();
  readonly particles = new ParticlePool();
  readonly groundPoint = new THREE.Vector3();
  readonly groundNormal = new THREE.Vector3(0, 1, 0);
  readonly velocity = new THREE.Vector3();
  private readonly gas = new GasEffects(this.particles);
  private readonly scrap: THREE.InstancedMesh;
  private readonly bodies: LooseBody[] = [];
  private readonly machine: Machine;
  private readonly outlets: { position: THREE.Vector3; direction: THREE.Vector3 }[];
  private next = 0;
  private readonly slipDebt = [0, 0, 0, 0];
  private smokeDebt = 0;
  private flameDebt = 0;
  private scrapeDebt = 0;

  constructor(machine: Machine, material: THREE.Material) {
    this.machine = machine;
    this.scrap = new THREE.InstancedMesh(scrapGeometry(), material, SCRAP_COUNT);
    this.scrap.name = 'ride-scrap';
    this.scrap.frustumCulled = false;
    this.scrap.visible = false;
    this.scrap.receiveShadow = true;
    const tint = new THREE.Color();
    for (let i = 0; i < SCRAP_COUNT; i++) {
      this.scrap.setMatrixAt(i, ZERO);
      this.scrap.setColorAt(i, tint.setHex(machine.chips[i % machine.chips.length]!));
      this.bodies.push(new LooseBody());
    }
    this.outlets = machine.outlets.map((p) => ({ position: new THREE.Vector3(...p), direction: new THREE.Vector3(0, 0.15, 1).normalize() }));
    this.root.add(this.scrap, this.particles.mesh);
  }

  copyGround(b: LooseBody): void {
    b.planePoint.copy(this.groundPoint);
    b.planeNormal.copy(this.groundNormal);
  }

  trackGround(state: VehicleState, up: THREE.Vector3): void {
    let n = 0;
    v1.set(0, 0, 0);
    for (const w of state.wheels) {
      if (!w.isGrounded || w.isDetached) continue;
      v1.add(w.contactPoint as THREE.Vector3);
      n++;
    }
    if (n === 0) return;
    this.groundPoint.copy(v1).divideScalar(n);
    // A leaning bike says little about the slope across the road, so only its pitch is used.
    this.groundNormal.copy(up);
    if (this.machine.spec.wheelCount === 2) {
      v2.set(0, 0, -1).applyQuaternion(state.rotation as THREE.Quaternion);
      this.groundNormal.set(0, 1, 0).addScaledVector(v2, -v2.y).normalize();
    }
  }

  update(dt: number, state: VehicleState, damage: DamageState, root: THREE.Object3D, isInside: boolean): void {
    this.wheels(dt, state);
    this.engine(dt, damage, root, isInside);
    if (this.outlets.length > 0) this.gas.update(dt, state, root, this.velocity, this.outlets, null, 0.35);
    this.scraping(dt, state, root);
    this.stepScrap(dt, root);
    this.particles.update(dt, this.groundPoint, this.groundNormal);
  }

  private wheels(dt: number, state: VehicleState): void {
    const speed = this.velocity.length();
    for (let i = 0; i < 4; i++) {
      const w = state.wheels[i]!;
      if (!w.isGrounded || w.isDetached) continue;
      const soft = w.surface === 'grass' || w.surface === 'rock';
      const rate = soft ? Math.min(20, speed * 0.8 + w.slip * 9) * (speed > 5 ? 1 : 0) : w.slip > 0.75 && speed > 3 ? Math.min(26, (w.slip - 0.6) * 34) : 0;
      this.slipDebt[i] = Math.min(4, this.slipDebt[i]! + rate * dt);
      while (this.slipDebt[i]! >= 1) {
        this.slipDebt[i] = this.slipDebt[i]! - 1;
        const c = w.contactPoint;
        const d = soft ? DUST[w.surface] : ([0.73, 0.73, 0.76] as const);
        const k = 0.85 + Math.random() * 0.3;
        this.particles.spawn(PUFF, c.x + rand(0.08), c.y + 0.1, c.z + rand(0.08), this.velocity.x * 0.25 + rand(0.6), 0.6 + Math.random(), this.velocity.z * 0.25 + rand(0.6), 0.32, 1.6, 0.8 + Math.random() * 0.5, d[0] * k, d[1] * k, d[2] * k, soft ? 0.5 : 0.42);
      }
    }
  }

  private engine(dt: number, damage: DamageState, root: THREE.Object3D, isInside: boolean): void {
    const t = damage.totaledPercent;
    if (t <= 62) return;
    const k = (t - 62) / 38;
    v1.set(...this.machine.engine).applyQuaternion(root.quaternion).add(root.position);
    this.smokeDebt = Math.min(5, this.smokeDebt + (5 + k * 17) * dt);
    while (this.smokeDebt >= 1) {
      this.smokeDebt--;
      const grey = THREE.MathUtils.lerp(0.62, 0.09, Math.min(1, k * 1.15)) * (0.85 + Math.random() * 0.3);
      const carry = isInside ? 0.95 : 0.8;
      this.particles.spawn(PUFF, v1.x + rand(0.12), v1.y + rand(0.08), v1.z + rand(0.14), this.velocity.x * carry + rand(0.3), this.velocity.y * carry + (isInside ? 0.7 : 1.7) + Math.random() * 1.1, this.velocity.z * carry + rand(0.3), 0.22 + k * 0.12, 0.6 + k * 0.5, 1.1 + k * 0.8, grey, grey, grey * 1.02, 0.28 + k * 0.24);
    }
    if (!damage.isWrecked) return;
    this.flameDebt = Math.min(6, this.flameDebt + 46 * dt);
    while (this.flameDebt >= 1) {
      this.flameDebt--;
      const hot = Math.random();
      v2.set(rand(0.1), rand(0.06), rand(0.2)).applyQuaternion(root.quaternion);
      this.particles.spawn(FLAME, v1.x + v2.x, v1.y + v2.y, v1.z + v2.z, this.velocity.x * 0.96 + rand(0.12), 0.5 + hot * 0.9, this.velocity.z * 0.96 + rand(0.12), 0.34 + hot * 0.18, -0.45, 0.2 + hot * 0.24, 1, 0.3 + hot * 0.34, 0.03 + hot * 0.07, 0.8);
    }
  }

  /** Lying on its side and still moving: pegs, bars and footboards all grind. */
  private scraping(dt: number, state: VehicleState, root: THREE.Object3D): void {
    const speed = this.velocity.length();
    v1.set(1, 0, 0).applyQuaternion(root.quaternion);
    if (Math.abs(v1.y) < 0.72 || speed < 4) return;
    const side = v1.y > 0 ? -1 : 1;
    v2.set(side * this.machine.spec.halfExtents.x, 0, rand(0.5)).applyQuaternion(root.quaternion).add(root.position);
    const height = v1.subVectors(v2, this.groundPoint).dot(this.groundNormal);
    if (Math.abs(height) > 0.35 || (state.isAirborne && state.airTimeSeconds > 0.5 && height > 0.2)) return;
    this.scrapeDebt = Math.min(5, this.scrapeDebt + Math.min(70, speed * 5) * dt);
    v2.addScaledVector(this.groundNormal, 0.03 - height);
    while (this.scrapeDebt >= 1) {
      this.scrapeDebt--;
      this.spark(v2, 0.6, 0.6);
    }
  }

  spark(at: Vec3, carry: number, spread: number): void {
    const hot = Math.random();
    this.particles.spawn(SPARK, at.x + rand(0.05), at.y + rand(0.03), at.z + rand(0.05), this.velocity.x * carry + rand(3.2 * spread), 1 + Math.random() * 3.6 * spread, this.velocity.z * carry + rand(3.2 * spread), 0.022 + Math.random() * 0.016, -0.02, 0.25 + Math.random() * 0.45, 1, 0.42 + hot * 0.4, 0.06 + hot * 0.4, 1);
  }

  private burst(count: number, at: Vec3, c: readonly [number, number, number], speed: number, size: number, alpha: number): void {
    for (let i = 0; i < count; i++) {
      const k = 0.85 + Math.random() * 0.3;
      this.particles.spawn(PUFF, at.x + rand(0.2), at.y + rand(0.1), at.z + rand(0.2), this.velocity.x * 0.3 + rand(speed), 0.4 + Math.random() * speed * 0.6, this.velocity.z * 0.3 + rand(speed), size, size * 2.4, 0.7 + Math.random() * 0.7, c[0] * k, c[1] * k, c[2] * k, alpha);
    }
  }

  shards(at: Vec3, count: number, spread: number): void {
    for (let i = 0; i < count; i++) {
      const g = 0.7 + Math.random() * 0.8;
      this.particles.spawn(SHARD, at.x + rand(spread), at.y + rand(spread), at.z + rand(spread), this.velocity.x * 0.75 + rand(2.2), 0.6 + Math.random() * 2.4, this.velocity.z * 0.75 + rand(2.2), 0.045 * (0.6 + Math.random()), 0, 0.7 + Math.random() * 0.6, g * 0.9, g, g * 1.04, 0.9);
    }
  }

  impact(e: ImpactEvent, severity: number): void {
    const at = e.worldPoint;
    const hard = HARD.has(e.surface);
    if (e.kind === 'landing') {
      this.burst(Math.round(3 + severity * 11), at, DUST[e.surface], 1.8 + severity * 2.6, 0.4 + severity * 0.35, 0.42);
      if (hard && severity > 0.35) for (let i = 0; i < severity * 20; i++) this.spark(at, 0.6, 0.9);
    } else {
      if (hard) for (let i = 0; i < (e.kind === 'scrape' ? 3 + severity * 12 : 6 + severity * 30); i++) this.spark(at, e.kind === 'scrape' ? 0.6 : 0.35, 0.6 + severity * 0.9);
      if (e.kind === 'crash' && severity > 0.08) this.burst(Math.round(2 + severity * 7), at, DUST[e.surface], 1.5 + severity * 2.2, 0.38 + severity * 0.35, 0.4);
      else if (!hard) this.burst(2, at, DUST[e.surface], 1.3, 0.35, 0.4);
    }
    if (e.kind !== 'scrape' && (e.damagePoints > 0.5 || severity > 0.25)) this.throwScrap(e.damagePoints, severity, at, e.worldNormal);
  }

  throwScrap(points: number, severity: number, at: Vec3, normal: Vec3): void {
    const count = Math.min(11, 2 + Math.round(points * 0.6 + severity * 4));
    for (let k = 0; k < count; k++) {
      const b = this.bodies[this.next]!;
      this.next = (this.next + 1) % SCRAP_COUNT;
      const size = 0.015 + Math.random() * 0.038;
      if (k === 0 && points > 2) b.half.set(0.018, 0.006, 0.07 + Math.random() * 0.09);
      else b.half.set(size * (0.6 + Math.random() * 0.6), size * 0.25, size);
      b.launch();
      b.position.set(at.x + rand(0.16), at.y + rand(0.1) + 0.05, at.z + rand(0.16));
      b.rotation.setFromEuler(e1.set(rand(3), rand(3), rand(3)));
      const push = 1.1 + severity * 2.6;
      b.velocity.set(this.velocity.x * (0.45 + Math.random() * 0.45) + normal.x * push + rand(2.4), Math.max(0, this.velocity.y) * 0.5 + 1.2 + Math.random() * 3.2, this.velocity.z * (0.45 + Math.random() * 0.45) + normal.z * push + rand(2.4));
      b.spin.set(rand(16), rand(16), rand(16));
      this.copyGround(b);
    }
    this.scrap.visible = true;
  }

  /** One frame for a big part that has come off, with sparks where it lands. */
  step(b: LooseBody, dt: number, root: THREE.Object3D): void {
    if (b.position.distanceToSquared(root.position) < 100) this.copyGround(b);
    stepLooseBody(b, dt);
    if (b.hit <= 0) return;
    v2.copy(b.position).addScaledVector(b.planeNormal, -b.half.y);
    for (let k = 0; k < 3 + b.hit * 6; k++) this.particles.spawn(SPARK, v2.x + rand(0.15), v2.y + 0.02, v2.z + rand(0.15), b.velocity.x * 0.7 + rand(1.6), 0.6 + Math.random() * 2, b.velocity.z * 0.7 + rand(1.6), 0.026, -0.02, 0.2 + Math.random() * 0.3, 1, 0.6, 0.18, 1);
  }

  private stepScrap(dt: number, root: THREE.Object3D): void {
    if (!this.scrap.visible) return;
    let hasMoved = false;
    this.bodies.forEach((b, i) => {
      if (!b.active || b.isAsleep) return;
      hasMoved = true;
      if (b.position.distanceToSquared(root.position) < 100) this.copyGround(b);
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
    this.slipDebt.fill(0);
    this.smokeDebt = this.flameDebt = this.scrapeDebt = 0;
    this.velocity.set(0, 0, 0);
    this.gas.reset();
    this.particles.clear();
  }

  dispose(): void {
    this.root.removeFromParent();
    this.scrap.geometry.dispose();
    this.scrap.dispose();
    this.particles.dispose();
  }
}
