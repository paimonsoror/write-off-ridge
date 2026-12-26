import * as THREE from 'three';
import type { WheelState } from '../../shared/contract.ts';
import { LooseBody } from '../effects/loose-bodies.ts';
import type { V3 } from '../mesh/geo.ts';
import type { LinkPlan, Machine, PiecePlan, WheelPlan } from './machines/machine.ts';
import type { Palette } from './skin.ts';

const X = new THREE.Vector3(1, 0, 0);
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();
const xAxis = new THREE.Vector3();
const yAxis = new THREE.Vector3();
const zAxis = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const e1 = new THREE.Euler();
const m1 = new THREE.Matrix4();
const m2 = new THREE.Matrix4();
const ONE = new THREE.Vector3(1, 1, 1);
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const { clamp } = THREE.MathUtils;

/** Turn about a fixed point. */
function about(pivot: V3, q: THREE.Quaternion, out: THREE.Matrix4): THREE.Matrix4 {
  out.compose(v1.set(...pivot), q, ONE);
  return out.multiply(m1.makeTranslation(-pivot[0], -pivot[1], -pivot[2]));
}

/** Frame at one end of a link, looking along it. */
function linkFrame(a: THREE.Vector3, b: THREE.Vector3, slide: number, out: THREE.Matrix4): number {
  yAxis.subVectors(b, a);
  const length = yAxis.length() || 1e-3;
  yAxis.divideScalar(length);
  xAxis.copy(Math.abs(yAxis.x) < 0.95 ? X : v3.set(0, 0, 1));
  xAxis.addScaledVector(yAxis, -xAxis.dot(yAxis)).normalize();
  zAxis.crossVectors(xAxis, yAxis);
  out.makeBasis(xAxis, yAxis, zAxis).setPosition(v3.copy(a).addScaledVector(yAxis, slide));
  return length;
}

/** Bodywork on its brackets: fixed, then dangling, then gone. */
export class Piece {
  readonly plan: PiecePlan;
  readonly body = new LooseBody();
  /** Middle of the part as modelled. */
  readonly center = new THREE.Vector3();
  stress = 0;
  isLoose = false;
  isDue = false;
  isGone = false;
  angle = 0;
  private speed = 0;
  private readonly axis: THREE.Vector3;

  constructor(plan: PiecePlan) {
    this.plan = plan;
    this.axis = new THREE.Vector3(...plan.axis).normalize();
  }

  kick(amount: number): void {
    if (this.isLoose) this.speed += amount;
  }

  /** `gust` 0..1 is airflow; loose plastic buzzes in it. */
  swing(dt: number, time: number, gust: number): void {
    if (!this.isLoose || this.isGone) return;
    const { sag } = this.plan;
    const span = Math.abs(sag) * 2.1;
    const rest = sag * (0.6 + 0.5 * Math.min(1, this.stress / this.plan.gone));
    const buzz = Math.sin(time * 34 + sag * 9) * Math.sin(time * 12.7) * gust * 16;
    this.speed += ((rest - this.angle) * 70 + buzz) * dt;
    this.speed *= 1 - Math.min(0.9, dt * 5);
    this.angle += this.speed * dt;
    if (Math.abs(this.angle) > span) {
      this.angle = Math.sign(this.angle) * span;
      this.speed *= -0.35;
    }
  }

  settle(): void {
    if (!this.isLoose || this.isGone) return;
    this.angle = this.plan.sag * (0.6 + 0.5 * Math.min(1, this.stress / this.plan.gone));
    this.speed = 0;
  }

  place(parent: THREE.Matrix4, out: THREE.Matrix4): void {
    if (this.angle === 0) out.copy(parent);
    else about(this.plan.pivot, q1.setFromAxisAngle(this.axis, this.angle), out).premultiply(parent);
  }

  reset(): void {
    this.stress = this.angle = this.speed = 0;
    this.isLoose = this.isDue = this.isGone = this.body.active = false;
  }
}

export interface RigWheel {
  readonly plan: WheelPlan;
  readonly body: LooseBody;
  isGone: boolean;
}

/** Permanent bends in the running gear, all following from the impacts alone. */
export interface Bends {
  /** Radians: forks pushed back, and to one side. */
  fork: number;
  twist: number;
  /** Bars turned and dropped on their clamp. */
  bars: number;
  droop: number;
  /** Back wheel out of line. */
  swing: number;
}

/** Works out where every bone of a machine is. Matrices take a part from where it was modelled. */
export class MachineRig {
  readonly pieces: readonly Piece[];
  readonly wheels: readonly RigWheel[];
  readonly bends: Bends = { fork: 0, twist: 0, bars: 0, droop: 0, swing: 0 };
  private readonly machine: Machine;
  private readonly frames = new Map<string, THREE.Matrix4>();
  private readonly steerAxis: THREE.Vector3;
  private readonly restLinks: { plan: LinkPlan; inverse: THREE.Matrix4; length: number }[];
  private readonly swingReach: number;
  private readonly swingAngle: number;

  constructor(machine: Machine, palette: Palette) {
    this.machine = machine;
    for (const [name, i] of machine.bones) this.frames.set(name, palette.matrices[i]!);
    for (const w of machine.wheels) this.frames.set(`hub-${w.bone}`, new THREE.Matrix4());
    this.pieces = machine.pieces.map((plan) => new Piece(plan));
    this.wheels = machine.wheels.map((plan) => {
      const body = new LooseBody();
      body.isWheel = true;
      body.half.set(plan.width / 2, plan.radius, plan.radius);
      return { plan, body, isGone: false };
    });
    this.steerAxis = new THREE.Vector3(...machine.steering.axis).normalize();
    this.restLinks = machine.links.map((plan) => {
      const frame = new THREE.Matrix4();
      const length = linkFrame(v1.set(...plan.from.at), v2.set(...plan.to.at), 0, frame);
      return { plan, inverse: frame.invert(), length };
    });
    const back = machine.wheels.find((w) => w.by === 'swing');
    const [dy, dz] = back ? [back.hub[1] - machine.swing[1], back.hub[2] - machine.swing[2]] : [0, 1];
    this.swingReach = Math.hypot(dy, dz);
    this.swingAngle = Math.atan2(dy, dz);
  }

  readonly bone = (name: string): THREE.Matrix4 => {
    const m = this.frames.get(name);
    if (!m) throw new Error(`No bone called ${name}`);
    return m;
  };

  private readonly hubs = [0, 1, 2, 3].map(() => ({ rise: 0, steer: 0, spin: 0, health: 1 }));

  /** Everything where the garage left it. */
  rest(rise: number): void {
    for (const h of this.hubs) Object.assign(h, { rise, steer: 0, spin: 0, health: 1 });
    this.solve(0);
  }

  pose(wheels: readonly WheelState[], pedalling: number): void {
    this.machine.wheels.forEach(({ from, hub }, i) => {
      const h = this.hubs[i]!;
      h.rise = h.steer = h.health = 0;
      for (const k of from) {
        const w = wheels[k]!;
        h.rise += (w.localPosition.y - hub[1]) / from.length;
        h.steer += w.steerAngle / from.length;
        h.health += w.health / from.length;
      }
      h.spin = wheels[from[0]!]!.spinAngle;
    });
    this.solve(pedalling);
  }

  private solve(pedalling: number): void {
    const { machine, bends, hubs, frames } = this;
    const { steering, swing } = machine;
    const front = hubs[0]!;
    const back = hubs[machine.wheels.findIndex((w) => w.by === 'swing')];
    this.bone('chassis').identity();

    // Bend first, then steer, so that a bent fork still turns about its own headstock.
    q1.setFromAxisAngle(this.steerAxis, front.steer);
    q2.setFromEuler(e1.set(-bends.fork, 0, bends.twist));
    const steer = about(steering.pivot, q2.multiply(q1), this.bone('steer'));
    q1.setFromAxisAngle(this.steerAxis, bends.bars).multiply(q2.setFromAxisAngle(v2.set(0, 0, 1), bends.droop));
    about(machine.bars, q1, this.bone('bars')).premultiply(steer);
    const slide = clamp(front.rise, -0.4, 0.4) / this.steerAxis.y;
    this.bone('slider').makeTranslation(v2.copy(this.steerAxis).multiplyScalar(slide)).premultiply(steer);

    if (back) {
      const y = clamp((Math.sin(this.swingAngle) * this.swingReach + back.rise) / this.swingReach, -0.95, 0.95);
      q1.setFromEuler(e1.set(this.swingAngle - Math.asin(y), bends.swing, bends.swing * 0.7));
      about(swing, q1, this.bone('swing'));
    } else this.bone('swing').identity();

    machine.wheels.forEach((w, i) => {
      const { rise, steer: turn, spin, health } = hubs[i]!;
      const hub = this.bone(`hub-${w.bone}`);
      if (w.by === 'free') {
        const bent = (1 - health) * 0.24 * Math.sign(w.hub[0]);
        q1.setFromEuler(e1.set(0, turn, bent, 'YZX'));
        about(w.hub, q1, hub);
        hub.elements[13]! += rise;
      } else hub.copy(this.bone(w.by === 'fork' ? 'slider' : 'swing'));
      if (this.wheels[i]!.isGone) return;
      // Buckled wheels wobble as they turn.
      const buckle = (1 - health) * 0.12;
      q1.setFromEuler(e1.set(0, buckle * Math.sin(spin), buckle * Math.cos(spin), 'YZX')).multiply(q2.setFromAxisAngle(X, spin));
      about(w.hub, q1, this.bone(w.bone)).premultiply(hub);
    });

    if (machine.crank) {
      about(machine.crank, q1.setFromAxisAngle(X, pedalling), this.bone('crank'));
      for (const name of ['pedalL', 'pedalR']) {
        const at = machine.seat.feet[name === 'pedalR' ? 1 : 0].at;
        v2.set(...at).applyMatrix4(this.bone('crank'));
        this.bone(name).makeTranslation(v2.x - at[0], v2.y - at[1], v2.z - at[2]);
      }
    }

    for (const p of this.pieces) if (!p.isGone) p.place(this.bone(p.plan.on), this.bone(p.plan.bone));

    for (const { plan, inverse, length } of this.restLinks) {
      const a = v1.set(...plan.from.at).applyMatrix4(this.bone(plan.from.on));
      const b = v2.set(...plan.to.at).applyMatrix4(this.bone(plan.to.on));
      let shift = 0;
      if (plan.pitch) {
        const pitch = Math.abs(plan.pitch);
        const run = (back?.spin ?? 0) * SPROCKET * Math.sign(plan.pitch);
        shift = (run % pitch + pitch) % pitch - pitch / 2;
      }
      const out = frames.get(plan.bone)!;
      const now = linkFrame(a, b, shift, out);
      out.multiply(m2.makeScale(1, plan.pitch ? 1 : now / length, 1)).multiply(inverse);
    }
  }

  /** Where a bone's part is in the world, so it can carry on alone from there. */
  detach(bone: string, center: THREE.Vector3, body: LooseBody, root: THREE.Object3D): void {
    m2.multiplyMatrices(root.matrixWorld, this.bone(bone));
    m2.decompose(v1, body.rotation, v2);
    body.position.copy(center).applyMatrix4(m2);
  }

  /** Follow a loose body, in the machine's own space. */
  follow(bone: string, center: THREE.Vector3, body: LooseBody, toRoot: THREE.Matrix4): void {
    const m = this.bone(bone);
    if (!body.active) m.copy(HIDDEN);
    else m.compose(body.position, body.rotation, ONE).multiply(m1.makeTranslation(-center.x, -center.y, -center.z)).premultiply(toRoot);
  }

  reset(): void {
    for (const p of this.pieces) p.reset();
    for (const w of this.wheels) w.isGone = w.body.active = false;
    Object.assign(this.bends, { fork: 0, twist: 0, bars: 0, droop: 0, swing: 0 });
  }
}

/** Radius of the wheel sprocket the chain runs over. */
const SPROCKET = 0.09;
