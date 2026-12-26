import * as THREE from 'three';
import type { DamageState, Vec3, VehicleState } from '../../shared/contract.ts';
import { DentableMesh } from '../damage/dents.ts';
import type { Panel } from '../damage/panels.ts';
import { BONE, CockpitMaterials, VALUE } from './cockpit-materials.ts';
import type { CockpitData } from './cockpit-kit.ts';
import { GLYPH, sheetTexture } from './gauge-sheet.ts';

const { clamp, smoothstep } = THREE.MathUtils;
const RAD = Math.PI / 180;
/** Clear air kept between the driver's eye and the headlining. */
const HEADROOM = 0.135;
const DUCK = 0.13;
const CORD = 0.09;

const p1 = new THREE.Vector3();
const p2 = new THREE.Vector3();
const p3 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const e1 = new THREE.Euler();
const m1 = new THREE.Matrix4();
const m2 = new THREE.Matrix4();
const one = new THREE.Vector3(1, 1, 1);
const DOWN = new THREE.Vector3(0, -1, 0);
const NOWHERE = new THREE.Matrix4().makeScale(0, 0, 0);

const zero: Vec3 = { x: 0, y: 0, z: 0 };
/** Parked and unhurt, for posing an interior nobody has driven yet. */
const PARKED = {
  rotation: { x: 0, y: 0, z: 0, w: 1 },
  linearVelocity: zero,
  speedKmh: 0,
  gear: 0,
  rpm01: 0,
  brake: 0,
  steer: 0,
  handbrake: false,
  brakeHeat01: 0,
} as const;
const UNHURT = { totaledPercent: 0, isWrecked: false, steeringPull: 0, enginePowerFactor: 1, zones: { front: 0, rear: 0, left: 0, right: 0, roof: 0, wheels: 0 } } as const;
type Driving = Pick<VehicleState, 'rotation' | 'linearVelocity' | 'speedKmh' | 'gear' | 'rpm01' | 'brake' | 'steer' | 'handbrake' | 'brakeHeat01'>;

const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

/** Something on a hinge along X: swings under the car's own acceleration once it is free. */
class Hinge {
  angle = 0;
  private speed = 0;
  private readonly max: number;
  private readonly length: number;

  constructor(max: number, length: number) {
    this.max = max;
    this.length = length;
  }

  /** `torque` is the pull that opens it, m/s² at right angles to the lid. */
  step(dt: number, torque: number, drag: number): void {
    this.speed = (this.speed + ((torque * 1.5) / this.length) * dt) * Math.max(0, 1 - drag * dt);
    this.angle += this.speed * dt;
    if (this.angle < 0 || this.angle > this.max) {
      this.angle = clamp(this.angle, 0, this.max);
      this.speed *= -0.35;
    }
  }

  reset(): void {
    this.angle = this.speed = 0;
  }
}

/**
 * The view from the driver's seat: one mesh of trim and one of instruments. Everything that moves
 * is a bone in the vertex shader, so the whole interior is two draw calls.
 */
export class Cockpit {
  readonly root = new THREE.Group();
  readonly dent: DentableMesh;
  /** Where the driver's head is now; it ducks as the roof comes in. */
  readonly eye: THREE.Vector3;

  private readonly data: CockpitData;
  private readonly materials: CockpitMaterials;
  private readonly cabin: THREE.Mesh;
  private readonly gauges: THREE.Mesh;
  private readonly glassPrimer: THREE.Mesh;
  /** Headlining above the driver, and one vertex beside the mirror for things that hang there. */
  private readonly overhead: number[] = [];
  private anchor = 0;
  private isShown = false;

  private time = 0;
  private shock = 0;
  private wheelAngle = 0;
  private readonly lever = new THREE.Vector2();
  private readonly flap: Hinge;
  private readonly visor: Hinge;
  private isVisorFree = false;
  private mirrorDroop = 0;
  private readonly cord = new THREE.Vector3(0, -1, 0);
  private readonly swing = new THREE.Vector3();
  private readonly lastVelocity = new THREE.Vector3();
  private readonly lastRotation = new THREE.Quaternion();
  private isFresh = true;
  /** What everything loose in the cabin feels, chassis space. */
  private readonly pull = new THREE.Vector3(0, -9.81, 0);

  constructor(data: CockpitData, eye: THREE.Vector3, wear: THREE.Texture, glassInside: THREE.Material) {
    this.data = data;
    this.eye = eye;
    this.materials = new CockpitMaterials(wear, sheetTexture(data.sheet), data.light);
    this.root.name = 'cockpit';

    const c = data.cabin;
    const g = new THREE.BufferGeometry();
    const live = (a: Float32Array, n: number): THREE.BufferAttribute => new THREE.BufferAttribute(a.slice(), n).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', live(c.position, 3));
    g.setAttribute('normal', live(c.normal, 3));
    g.setAttribute('aWear', live(new Float32Array(c.position.length / 3), 1));
    g.setAttribute('color', new THREE.BufferAttribute(c.color, 3));
    g.setAttribute('aSurf', new THREE.BufferAttribute(c.surf, 4));
    g.setAttribute('aRest', new THREE.BufferAttribute(c.position, 3));
    g.setAttribute('aShade', new THREE.BufferAttribute(data.shade, 1));
    g.setIndex(new THREE.BufferAttribute(c.index, 1));
    this.cabin = new THREE.Mesh(g, this.materials.cabin);
    this.cabin.name = 'cockpit-cabin';
    this.dent = new DentableMesh(this.cabin, c, data.frozen);

    const d = data.gauges;
    const f = new THREE.BufferGeometry();
    f.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
    f.setAttribute('uv', new THREE.BufferAttribute(d.uv, 2));
    f.setAttribute('aMeta', new THREE.BufferAttribute(d.meta, 4));
    f.setAttribute('aTint', new THREE.BufferAttribute(d.tint, 3));
    f.setIndex(new THREE.BufferAttribute(d.index, 1));
    this.gauges = new THREE.Mesh(f, this.materials.gauges);
    this.gauges.name = 'cockpit-gauges';

    // A speck of the driver's-side glass, so that shader gets compiled along with the rest.
    const speck = new THREE.BufferGeometry();
    speck.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    this.glassPrimer = new THREE.Mesh(speck, glassInside);
    this.glassPrimer.name = 'cockpit-glass-primer';

    for (const mesh of [this.cabin, this.gauges, this.glassPrimer]) {
      mesh.frustumCulled = false;
      // It covers a third of the screen: draw it first and the road behind it costs nothing.
      mesh.renderOrder = -1;
      this.root.add(mesh);
    }

    const { mirror } = data;
    const seat = data.eye;
    let nearest = Infinity;
    for (let i = 0; i < c.position.length / 3; i++) {
      if (c.surf[i * 4 + 3] !== BONE.fixed) continue;
      const [x, y, z] = [c.position[i * 3]!, c.position[i * 3 + 1]!, c.position[i * 3 + 2]!];
      if (y > seat[1] + 0.08 && Math.abs(x - seat[0]) < 0.22 && Math.abs(z - seat[2]) < 0.26) this.overhead.push(i);
      const d2 = (x - mirror[0]) ** 2 + (y - mirror[1] - 0.05) ** 2 + (z - mirror[2]) ** 2;
      if (d2 < nearest) {
        nearest = d2;
        this.anchor = i;
      }
    }
    this.flap = new Hinge(1.9, 0.12);
    this.visor = new Hinge(1.75, 0.12);
    this.reset();
    this.prime();
  }

  /** Have the next frame compile and upload everything while drawing nothing, so climbing in never stutters. */
  private prime(): void {
    const meshes = [this.cabin, this.gauges, this.glassPrimer];
    for (const m of meshes) m.geometry.setDrawRange(0, 0);
    this.root.visible = true;
    let waiting = meshes.length;
    for (const m of meshes) {
      m.onAfterRender = () => {
        m.onAfterRender = () => {};
        if (--waiting > 0) return;
        this.glassPrimer.visible = false;
        this.show(this.isShown);
      };
    }
  }

  show(isShown: boolean): void {
    if (isShown && !this.isShown) this.isFresh = true;
    this.isShown = isShown;
    if (this.glassPrimer.visible && !isShown) return;
    this.glassPrimer.visible = false;
    this.root.visible = isShown;
    for (const m of [this.cabin, this.gauges]) m.geometry.setDrawRange(0, Infinity);
  }

  /** Bodywork may not come lower than this over the driver. */
  static cellY(eyeY: number): number {
    return eyeY - DUCK + HEADROOM;
  }

  jolt(severity: number): void {
    this.shock = Math.min(1.4, this.shock + severity);
    if (severity > 0.45) this.isVisorFree = true;
  }

  /** After each dent: slide the things on the dash along with it, and duck under the headlining. */
  settle(): void {
    const { overhead, dent, data } = this;
    const rest = dent.data.position;
    for (const ids of data.cargo) {
      const move = [0, 0, 0];
      for (const i of ids) for (const a of [0, 1, 2] as const) move[a]! += (dent.position[i * 3 + a]! - rest[i * 3 + a]!) / ids.length;
      for (const i of ids) for (const a of [0, 1, 2] as const) dent.position[i * 3 + a] = rest[i * 3 + a]! + move[a]!;
    }
    let low = Infinity;
    for (const i of overhead) low = Math.min(low, dent.position[i * 3 + 1]!);
    this.eye.y = Math.max(data.eye[1] - DUCK, Math.min(data.eye[1], low - HEADROOM));
  }

  update(dt: number, state: VehicleState, damage: DamageState, doorR: Panel | null, doorL: Panel | null): void {
    this.time += dt;
    this.shock *= 1 - ease(4.5, dt);
    if (this.isShown) this.pose(dt, state, damage, doorR, doorL);
  }

  private pose(dt: number, state: Driving, damage: DamageState, doorR: Panel | null, doorL: Panel | null): void {
    this.feel(dt, state);

    const { data, time } = this;
    const { bones, values } = this.materials;
    const total = damage.totaledPercent;
    const speed01 = Math.min(1, state.speedKmh / 90);
    const hurt = smoothstep(total, 18, 90);
    const rattle = this.shock + hurt * speed01 * 0.3;

    // The dash works loose, and a hard frontal hit shoves it toward the driver.
    const shove = smoothstep(damage.zones.front, 8, 55);
    const dash = bones[BONE.dash]!;
    p1.set(0, data.light.waistY, data.light.cowlZ);
    p2.set(Math.sin(time * 71) * 0.0022 * rattle, Math.sin(time * 57 + 1) * 0.0034 * rattle, Math.sin(time * 63 + 2) * 0.002 * rattle + shove * 0.022);
    turnAbout(dash, p1, e1.set(-0.035 * shove + Math.sin(time * 49) * 0.0025 * rattle, 0, 0.022 * shove + Math.sin(time * 41) * 0.002 * rattle), p2);

    const target = -state.steer * data.wheel.lock - damage.steeringPull * 0.45;
    this.wheelAngle += (target - this.wheelAngle) * ease(16, dt);
    m1.compose(p1.set(...data.wheel.at), q1.setFromEuler(e1.set(-data.wheel.tilt + Math.sin(time * 67) * 0.006 * rattle, 0, 0, 'ZYX')), one);
    m2.makeRotationZ(this.wheelAngle + Math.sin(time * 53) * 0.02 * rattle);
    bones[BONE.wheel]!.multiplyMatrices(dash, m1).multiply(m2);

    for (const dial of data.dials) {
      const v = clamp(dial.value01(state), -0.01, 1.03);
      m1.compose(p1.set(...dial.at), q1.setFromEuler(e1.set(dial.tilt, dial.turn, 0, 'ZYX')), one);
      m2.makeRotationZ(-(dial.from + (dial.to - dial.from) * v) * RAD);
      bones[dial.bone]!.multiplyMatrices(dash, m1).multiply(m2);
    }

    const [leanX, leanZ] = data.lever.pose(state.gear);
    this.lever.x += (leanX - this.lever.x) * ease(18, dt);
    this.lever.y += (leanZ - this.lever.y) * ease(18, dt);
    bones[BONE.lever]!.compose(p1.set(...data.lever.at), q1.setFromEuler(e1.set(this.lever.x + Math.sin(time * 37) * 0.012 * rattle, 0, this.lever.y, 'XYZ')), one);

    // The adrift panel falls open on its bottom edge and flails with every bump.
    if (total > 42 || damage.zones.front > 20) {
      const a = this.flap.angle;
      this.flap.step(dt, Math.cos(a) * this.pull.z - Math.sin(a) * this.pull.y + 0.4, 1.6);
    } else this.flap.reset();
    turnAbout(bones[BONE.flap]!, p1.set(...data.flap), e1.set(this.flap.angle, 0, Math.min(1, this.flap.angle) * 0.09), p2.set(0, 0, 0));
    bones[BONE.flap]!.premultiply(dash);

    // Visors stay up until something shakes them out of their clips.
    if (this.isVisorFree) {
      const a = this.visor.angle;
      this.visor.step(dt, -Math.sin(a) * this.pull.z - Math.cos(a) * this.pull.y - 2.5, 2.2);
    } else this.visor.reset();
    turnAbout(bones[BONE.visorR]!, p1.set(...data.visor), e1.set(this.visor.angle, 0, 0), p2.set(0, 0, 0));
    turnAbout(bones[BONE.visorL]!, p1.set(-data.visor[0], data.visor[1], data.visor[2]), e1.set(Math.min(0.3, this.visor.angle * 0.3), 0, 0), p2.set(0, 0, 0));

    this.mirrorDroop += ((total > 68 ? 0.62 : hurt * 0.08) - this.mirrorDroop) * ease(5, dt);
    turnAbout(
      bones[BONE.mirror]!,
      p1.set(...data.mirror),
      e1.set(Math.sin(time * 59) * 0.03 * rattle, Math.sin(time * 47) * 0.04 * rattle, this.mirrorDroop * (1 + 0.2 * Math.sin(time * 7) * speed01) + Math.sin(time * 43) * 0.03 * rattle),
      p2.set(0, 0, 0),
    );

    this.dangle(dt, state.rotation);
    for (const [bone, door] of [[BONE.doorR, doorR], [BONE.doorL, doorL]] as const) {
      if (!door) bones[bone]!.identity();
      else if (door.isGone) bones[bone]!.copy(NOWHERE);
      else bones[bone]!.compose(door.mesh.position, door.mesh.quaternion, one);
    }

    // Instruments.
    const kmh = Math.min(999, Math.round(Math.abs(state.speedKmh)));
    values[VALUE.gear] = state.gear < 0 ? GLYPH.reverse : state.gear === 0 ? GLYPH.neutral : state.gear;
    values[VALUE.hundreds] = kmh >= 100 ? Math.floor(kmh / 100) : GLYPH.blank;
    values[VALUE.tens] = kmh >= 10 ? Math.floor(kmh / 10) % 10 : GLYPH.blank;
    values[VALUE.ones] = kmh % 10;
    values[VALUE.rpmBar] = 0.1 + 0.8 * clamp(state.rpm01, 0, 1.1);
    const blink = Math.sin(time * 9) > 0 ? 1.6 : 0;
    const flutter = Math.sin(time * 43) * Math.sin(time * 17.3) > 0.35;
    values[VALUE.handbrake] = state.handbrake ? 1.6 : 0;
    values[VALUE.brakeHot] = state.brakeHeat01 > 0.55 ? blink : state.brake > 0.02 && state.gear >= 0 ? 1 : 0;
    values[VALUE.engine] = total > 66 ? blink : total > 38 ? 1.4 : 0;
    values[VALUE.oil] = damage.enginePowerFactor < 0.72 || total > 60 ? 1.6 : 0;
    values[VALUE.battery] = total > 78 ? 1.6 : 0;
    values[VALUE.hazard] = total > 72 || damage.isWrecked ? blink : 0;
    values[VALUE.broken] = damage.zones.front > 24 || total > 55 ? 1 : 0;
    values[VALUE.glow] = damage.isWrecked ? (flutter ? 0.9 : 0.35) : total > 55 && flutter ? 0.45 : 1;
  }

  /** What loose things in the cabin feel: gravity less the car's own acceleration. */
  private feel(dt: number, state: Driving): void {
    if (this.isFresh) {
      this.isFresh = false;
      this.lastVelocity.copy(state.linearVelocity);
      this.lastRotation.copy(state.rotation);
      this.wheelAngle = -state.steer * this.data.wheel.lock;
    }
    if (dt <= 0) return;
    p1.copy(state.linearVelocity).sub(this.lastVelocity).divideScalar(-dt).clampLength(0, 70);
    this.lastVelocity.copy(state.linearVelocity);
    p1.y -= 9.81;
    p1.applyQuaternion(q1.copy(state.rotation).invert());
    this.pull.lerp(p1, ease(30, dt));
  }

  /** Whatever hangs from the mirror: a pendulum that keeps its own heading while the car turns round it. */
  private dangle(dt: number, rotation: VehicleState['rotation']): void {
    const { cord, swing, pull, dent, data } = this;
    // How far the car turned this frame, seen from inside.
    q1.copy(rotation).invert().multiply(this.lastRotation);
    this.lastRotation.copy(rotation);
    cord.applyQuaternion(q1);
    swing.applyQuaternion(q1);
    const steps = Math.max(1, Math.ceil(dt / 0.009));
    const h = dt / steps;
    for (let k = 0; k < steps; k++) {
      swing.addScaledVector(pull, h).multiplyScalar(1 - 0.9 * h);
      swing.addScaledVector(cord, -swing.dot(cord));
      cord.addScaledVector(swing, h / CORD).normalize();
      // The windscreen is in the way ahead of it, the headlining above.
      if (cord.z < -0.55) {
        cord.z = -0.55;
        swing.z = Math.abs(swing.z) * 0.5;
      }
      if (cord.y > 0.45) {
        cord.y = 0.45;
        swing.y = -Math.abs(swing.y) * 0.4;
      }
      cord.normalize();
    }
    const a = this.anchor * 3;
    p1.set(...data.charm);
    p1.x += dent.position[a]! - dent.data.position[a]!;
    p1.y += dent.position[a + 1]! - dent.data.position[a + 1]!;
    p1.z += dent.position[a + 2]! - dent.data.position[a + 2]!;
    this.materials.bones[BONE.charm]!.compose(p1, q1.setFromUnitVectors(DOWN, cord), one);
  }

  reset(): void {
    this.dent.restore();
    this.eye.set(...this.data.eye);
    this.time = this.shock = this.wheelAngle = this.mirrorDroop = 0;
    this.lever.set(0, 0);
    this.flap.reset();
    this.visor.reset();
    this.isVisorFree = false;
    this.isFresh = true;
    this.cord.set(0, -1, 0);
    this.swing.set(0, 0, 0);
    this.pull.set(0, -9.81, 0);
    for (const b of this.materials.bones) b.identity();
    this.pose(0, PARKED, UNHURT, null, null);
    this.isFresh = true;
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const m of [this.cabin, this.gauges, this.glassPrimer]) m.geometry.dispose();
    this.materials.dispose();
  }
}

/** Rotate about a point given in chassis space, then shift. */
function turnAbout(out: THREE.Matrix4, pivot: THREE.Vector3, turn: THREE.Euler, shift: Vec3): void {
  q1.setFromEuler(turn);
  p3.copy(pivot).applyQuaternion(q1);
  out.makeRotationFromQuaternion(q1).setPosition(pivot.x - p3.x + shift.x, pivot.y - p3.y + shift.y, pivot.z - p3.z + shift.z);
}
