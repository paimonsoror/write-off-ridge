import * as THREE from 'three';
import { ROLLER_CATALOG } from '../../shared/roller-catalog.ts';
import type { RollerMotion } from '../../shared/roller-catalog.ts';
import { LooseBody } from '../effects/loose-bodies.ts';
import type { Palette } from '../rides/skin.ts';
import { ARCS, LIDS, SHARDS } from './ball-shell.ts';
import type { BallShell } from './ball-shell.ts';
import { Buckle } from './buckle.ts';
import { HITS } from './clear-plastic.ts';
import type { ClearPlastic } from './clear-plastic.ts';
import { angleOf, TAU } from './shell-kit.ts';
import type { Shell } from './shell-kit.ts';
import { TALLIES, TREADS } from './tire-shell.ts';
import { NOTES, RUNG_GAP, RUNGS } from './wheel-shell.ts';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const e1 = new THREE.Euler();
const m1 = new THREE.Matrix4();
const m2 = new THREE.Matrix4();
const X = new THREE.Vector3(1, 0, 0);
const ONE = new THREE.Vector3(1, 1, 1);
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const near = (a: number): number => a - TAU * Math.round(a / TAU);
const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
/** The same number for the same piece every time: what is lost in a run is lost again in its replay. */
const lot = (i: number): number => {
  const s = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};

/** A piece that can come off. */
export class Bit {
  readonly bones: readonly number[];
  readonly names: readonly string[];
  /** Middle and half size where it was modelled. */
  readonly center: THREE.Vector3;
  readonly body = new LooseBody();
  /** Damage at which it works loose, and at which it goes. */
  readonly loose: number;
  readonly gone: number;
  /** Extra from blows close by. */
  stress = 0;
  isLoose = false;
  isGone = false;

  constructor(shell: Shell, names: readonly string[], loose: number, gone: number) {
    this.names = names;
    this.bones = names.map((n) => shell.bones.get(n)!);
    const lo = new THREE.Vector3(Infinity, Infinity, Infinity);
    const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    const { position } = shell.skin.data;
    for (const n of names) {
      const range = shell.ranges.get(n);
      if (range) for (let i = range[0]; i < range[1]; i++) {
        v1.fromArray(position, i * 3);
        lo.min(v1);
        hi.max(v1);
      }
    }
    this.center = lo.add(hi).multiplyScalar(0.5);
    this.body.half.subVectors(hi, this.center);
    this.loose = loose;
    this.gone = gone;
  }

  reset(): void {
    this.stress = 0;
    this.isLoose = this.isGone = false;
    this.body.active = this.body.isAsleep = false;
  }
}

export interface RigFrame {
  dt: number;
  time: number;
  motion: RollerMotion;
  /** Radians since the last frame, forward positive. */
  turned: number;
  /** The shell in the carriage's space, and how far round it is there. */
  shell: THREE.Matrix4;
  roll: number;
  gravity: THREE.Vector3;
  toRoot: THREE.Matrix4;
  runs: number;
}

/** Everything on a machine that moves by itself, bends or comes off. */
export abstract class Rig {
  readonly bits: Bit[] = [];
  readonly buckle = new Buckle();
  protected readonly palette: Palette;
  protected readonly shell: Shell;
  protected total = 0;
  /** How much worse a blow is for what is right under it. */
  protected readonly brittle: number = 5;

  constructor(shell: Shell, palette: Palette) {
    this.shell = shell;
    this.palette = palette;
  }

  protected bone(name: string): THREE.Matrix4 {
    return this.palette.matrices[this.shell.bones.get(name)!]!;
  }

  /** A blow at a point of the shell. What it does depends on nothing but the blow. */
  strike(at: THREE.Vector3, points: number, _severity: number): void {
    const angle = angleOf(at.y, at.z);
    for (const b of this.bits) b.stress += points * this.brittle * this.closeness(b, at, angle);
  }

  protected closeness(b: Bit, _at: THREE.Vector3, angle: number): number {
    const d = near(angleOf(b.center.y, b.center.z) - angle) / 0.34;
    return Math.exp(-d * d);
  }

  /** Works out what has worked loose by now, and returns what should come off. */
  wear(total: number, isWrecked: boolean, due: Bit[]): void {
    this.total = total;
    for (const b of this.bits) {
      if (b.isGone) continue;
      const strain = total + b.stress * smoothstep(total, 4, 30) + (isWrecked ? 25 : 0);
      if (strain > b.loose) b.isLoose = true;
      if (strain > b.gone && !due.includes(b)) due.push(b);
    }
  }

  /** Vertices that follow the bent rim on their own account, or not at all. */
  abstract readonly unbent: readonly string[];

  place(f: RigFrame): void {
    this.bone('shell').copy(f.shell);
    this.move(f);
    for (const b of this.bits) {
      if (!b.isGone) continue;
      if (!b.body.active) m2.copy(HIDDEN);
      else m2.compose(b.body.position, b.body.rotation, ONE).multiply(m1.makeTranslation(-b.center.x, -b.center.y, -b.center.z)).premultiply(f.toRoot);
      for (const i of b.bones) this.palette.matrices[i]!.copy(m2);
    }
  }

  protected abstract move(f: RigFrame): void;

  reset(): void {
    for (const b of this.bits) b.reset();
    this.buckle.reset();
    this.total = 0;
  }
}

// -------------------------------------------------------------------- wheel

const WHEEL = ROLLER_CATALOG.hamster_wheel;

export class WheelRig extends Rig {
  readonly unbent: readonly string[];
  /** How much of the rungs is a blur, 0..1. Gaps and bends stay visible at any speed. */
  blur = 0;
  private hurry = 0;
  private readonly rungs: Bit[] = [];
  private readonly poster: Bit;
  private readonly stand: Bit;
  private readonly notes: Bit[] = [];
  /** Rungs all look the same. When they go past too fast to follow, they are shown going past more slowly. */
  private lag = 0;
  private swing = 0;
  private swingSpeed = 0;

  constructor(shell: Shell, palette: Palette) {
    super(shell, palette);
    for (let i = 0; i < NOTES; i++) this.notes.push(new Bit(shell, [`note${i}`], 0, 6 + 75 * lot(i + 3)));
    for (let i = 0; i < RUNGS; i++) {
      const b = new Bit(shell, [`rung${i}`, `bow${i}`], 30 + 90 * lot(i), 52 + 100 * lot(i));
      // Modelled at the bottom, used all the way round.
      b.center.set(0, -(WHEEL.radius - 0.03), 0);
      b.body.half.set(WHEEL.width / 2, 0.015, 0.015);
      this.rungs.push(b);
    }
    this.poster = new Bit(shell, ['poster'], 18, 38);
    this.stand = new Bit(shell, ['stand'], 200, 74);
    this.bits.push(...this.notes, ...this.rungs, this.poster, this.stand);
    this.unbent = [...this.rungs.map((r) => r.names[0]!), ...this.notes.map((n) => n.names[0]!), 'stand', 'poster'];
  }

  protected override closeness(b: Bit, at: THREE.Vector3, angle: number): number {
    const i = this.rungs.indexOf(b);
    if (i >= 0) return Math.exp(-((near(i * RUNG_GAP - angle) / 0.26) ** 2));
    return b === this.stand ? (at.x < -0.3 ? 0.5 : 0.1) : super.closeness(b, at, angle);
  }

  override strike(at: THREE.Vector3, points: number, severity: number): void {
    super.strike(at, points, severity);
    this.buckle.hit(angleOf(at.y, at.z), 0.004 + points * 0.0052, 0.24 + Math.min(0.2, points * 0.012), 0.24);
    this.swingSpeed += severity * 6;
  }

  override wear(total: number, isWrecked: boolean, due: Bit[]): void {
    const before = this.total;
    super.wear(total, isWrecked, due);
    if (Math.abs(before - total) > 2 || (isWrecked && before < 100)) this.buckle.bend(0.1 * smoothstep(total, 45, 100), 0.13 * smoothstep(total, 25, 100), 0.7);
  }

  protected move(f: RigFrame): void {
    const { dt, time, shell, roll, turned } = f;
    const { buckle, palette } = this;
    const most = RUNG_GAP * 0.3;
    this.lag += clamp(turned, -most, most) - turned;
    this.lag -= RUNG_GAP * Math.round(this.lag / RUNG_GAP);
    if (Math.abs(turned) < most) this.lag *= Math.exp(-5 * dt);
    this.hurry = lerp(this.hurry, smoothstep(Math.abs(turned) / RUNG_GAP, 0.3, 1.3), ease(10, dt));
    let left = 0;
    for (const b of this.rungs) if (!b.isGone) left++;
    this.blur = this.hurry * smoothstep(left / RUNGS, 0.5, 1) * (1 - smoothstep(this.total, 35, 80));
    const thin = 1 - 0.55 * this.blur;
    const radius = WHEEL.radius - 0.03;
    this.rungs.forEach((b, i) => {
      if (b.isGone) return;
      const angle = i * RUNG_GAP - this.lag;
      const strain = this.total + b.stress;
      const bent = smoothstep(strain, 8 + 40 * lot(i + 50), 130);
      const r = radius * buckle.at(angle);
      const loose = b.isLoose ? 1 : 0;
      // One end has let go.
      const end = lot(i + 90) < 0.5 ? -1 : 1;
      const tilt = loose * end * (0.16 + 0.2 * lot(i + 20) + 0.03 * Math.sin(time * 31 + i * 2));
      e1.set(angle, 0, tilt, 'XYZ');
      q1.setFromEuler(e1);
      const lift = Math.abs(tilt) * 0.42;
      v1.set(buckle.side(angle), -Math.cos(angle) * (r + lift), -Math.sin(angle) * (r + lift));
      m1.compose(v1, q1, v2.set(1, thin, thin)).multiply(m2.makeTranslation(0, radius, 0));
      const ends = palette.matrices[b.bones[0]!]!.multiplyMatrices(shell, m1);
      const bow = bent * (0.05 + 0.15 * lot(i + 70)) * (lot(i + 31) < 0.7 ? 1 : -0.6);
      palette.matrices[b.bones[1]!]!.copy(ends).multiply(m1.makeTranslation(0, bow, lot(i + 5) * 0.06 * bent));
    });

    // Notes trail behind the rim they are stuck to, and flap.
    const wind = clamp(f.motion.spin * 0.24, -5, 5);
    this.notes.forEach((b, i) => {
      if (b.isGone) return;
      const angle = ((i + 0.35 + 0.4 * lot(i)) / NOTES) * TAU;
      const seen = angle - roll;
      const hang = angleOf(-1 + wind * Math.sin(seen), -wind * Math.cos(seen)) + Math.sin(time * 27 + i * 1.7) * 0.22 * Math.min(1, Math.abs(wind));
      const r = (WHEEL.radius - 0.03) * buckle.at(angle);
      v1.set(WHEEL.width / 2 + 0.032 + buckle.side(angle), -Math.cos(angle) * r, -Math.sin(angle) * r).applyMatrix4(shell);
      palette.matrices[b.bones[0]!]!.compose(v1, q1.setFromAxisAngle(X, hang), ONE);
    });
    if (!this.poster.isGone) {
      const m = palette.matrices[this.poster.bones[0]!]!.copy(shell);
      if (this.poster.isLoose) m.multiply(m1.makeTranslation(0, 1.02, 0)).multiply(m2.makeRotationX(0.3 * Math.sin(time * 11) - 0.35)).multiply(m1.makeTranslation(0.01, -1.02, 0));
    }
    if (!this.stand.isGone) {
      // It hangs, and what friction there is drags it along.
      const h = Math.min(dt, 1 / 30);
      const { gravity } = f;
      const down = Math.hypot(gravity.y, gravity.z) > 0.3 ? angleOf(gravity.y, gravity.z) : this.swing;
      this.swingSpeed += (near(down - 0.16 * clamp(f.motion.spin / 12, -1, 1) - this.swing) * 60 - this.swingSpeed * 3.2) * h;
      this.swing += this.swingSpeed * h;
      this.bone('stand').makeRotationX(this.swing);
    }
  }

  override reset(): void {
    super.reset();
    this.blur = this.hurry = this.lag = this.swing = this.swingSpeed = 0;
  }
}

// -------------------------------------------------------------------- ball

export class BallRig extends Rig {
  readonly unbent: readonly string[] = [];
  /** It holds together for longer than it looks. */
  protected override readonly brittle = 1.5;
  private readonly plastic: ClearPlastic;
  private readonly shards: Bit[] = [];
  private readonly middles: readonly THREE.Vector3[];
  private next = 0;
  private caked = 0;

  constructor(shell: BallShell, palette: Palette, plastic: ClearPlastic) {
    super(shell, palette);
    this.plastic = plastic;
    this.middles = shell.clear.middles.map((m) => new THREE.Vector3(...m));
    for (let i = 0; i < SHARDS; i++) {
      const b = new Bit(shell, [`shard${i}`], 200, 58 + 62 * lot(i));
      b.center.copy(this.middles[i]!).multiplyScalar(ROLLER_CATALOG.hamster_ball.radius);
      b.body.half.set(0.19, 0.19, 0.19);
      b.body.bounce = 0.45;
      this.shards.push(b);
    }
    this.bits.push(...this.shards);
    for (let i = 0; i < ARCS; i++) this.bits.push(new Bit(shell, [`arc${i}`], 200, 90 + 30 * lot(i + 40)));
    for (let i = 0; i < LIDS; i++) this.bits.push(new Bit(shell, [`lid${i}`], 200, i ? 118 : 82));
  }

  protected override closeness(b: Bit, at: THREE.Vector3): number {
    const d = v1.copy(b.center).normalize().distanceTo(v2.copy(at).normalize());
    return Math.exp(-((d / 0.42) ** 2));
  }

  override strike(at: THREE.Vector3, points: number, severity: number): void {
    super.strike(at, points, severity);
    if (points < 0.8) return;
    const { hits } = this.plastic;
    v2.copy(at).normalize();
    const reach = 0.16 + 0.75 * (1 - Math.exp(-points / 14));
    const same = hits.find((h) => h.w > 0 && v2.distanceTo(v1.set(h.x, h.y, h.z)) < 0.22);
    if (same) {
      same.w = Math.min(1.7, same.w + reach * 0.4);
      return;
    }
    hits[this.next]!.set(v2.x, v2.y, v2.z, reach);
    this.next = (this.next + 1) % HITS;
  }

  /** Dirt stays where it stuck. */
  cake(amount: number, color: readonly [number, number, number], dt: number): void {
    if (amount <= 0) return;
    this.caked = Math.min(0.46, this.caked + amount * dt);
    const { value } = this.plastic.own.uCaked;
    const k = ease(1.5, dt);
    value.set(lerp(value.x, color[0], k), lerp(value.y, color[1], k), lerp(value.z, color[2], k), this.caked);
  }

  protected move(f: RigFrame): void {
    for (const b of this.bits) if (!b.isGone) this.palette.matrices[b.bones[0]!]!.copy(f.shell);
    const { own } = this.plastic;
    own.uScratched.value = 0.1 + 0.9 * smoothstep(this.total, 3, 75);
    own.uBlur.value = lerp(own.uBlur.value, smoothstep(Math.abs(f.turned), 0.1, 0.45), ease(9, f.dt));
  }

  override reset(): void {
    super.reset();
    for (const h of this.plastic.hits) h.set(0, 0, 0, 0);
    this.next = this.caked = 0;
    this.plastic.own.uCaked.value.w = 0;
    this.plastic.own.uBlur.value = 0;
  }
}

// -------------------------------------------------------------------- tire

export class TireRig extends Rig {
  readonly unbent: readonly string[] = [];
  private readonly treads: Bit[] = [];

  constructor(shell: Shell, palette: Palette) {
    super(shell, palette);
    for (let i = 0; i < TREADS; i++) {
      const rank = lot(i + 7);
      const b = new Bit(shell, [`tread${i}`], 26 + 78 * rank, 40 + 84 * rank);
      b.body.half.set(0.36, 0.05, 0.3);
      this.treads.push(b);
    }
    this.bits.push(...this.treads);
  }

  override strike(at: THREE.Vector3, points: number, severity: number): void {
    super.strike(at, points, severity);
    this.buckle.hit(angleOf(at.y, at.z), 0.002 + points * 0.003, 0.34 + Math.min(0.2, points * 0.01), 0.15);
  }

  override wear(total: number, isWrecked: boolean, due: Bit[]): void {
    const before = this.total;
    super.wear(total, isWrecked, due);
    if (Math.abs(before - total) > 2 || (isWrecked && before < 100)) this.buckle.bend(0.15 * smoothstep(total, 28, 100), 0.05 * smoothstep(total, 40, 100), 0.5);
  }

  /** How much of the tread is left, 0..1. */
  get grip(): number {
    return this.treads.reduce((n, b) => n + (b.isGone ? 0 : 1), 0) / TREADS;
  }

  protected move(f: RigFrame): void {
    const { palette } = this;
    for (let i = 0; i < TALLIES; i++) this.bone(`tally${i}`).copy(i < f.runs ? f.shell : HIDDEN);
    this.treads.forEach((b, i) => {
      if (b.isGone) return;
      const m = palette.matrices[b.bones[0]!]!.copy(f.shell);
      if (!b.isLoose) return;
      // Held by its leading edge. The rest stands off, slaps down and stands off again.
      const slap = Math.max(0, Math.sin(f.time * (9 + 1.4 * Math.min(20, Math.abs(f.motion.spin))) + i * 2)) * 0.2 * Math.min(1, Math.abs(f.motion.spin) * 0.4);
      const edge = (i - 0.5) * (TAU / TREADS);
      const r = 1.05;
      const [y, z] = [-Math.cos(edge) * r, -Math.sin(edge) * r];
      m.multiply(m1.makeTranslation(0, y, z)).multiply(m2.makeRotationX(-0.14 - slap)).multiply(m1.makeTranslation(0, -y, -z));
    });
  }
}
