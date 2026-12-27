/**
 * The three rollers, on motion made up here instead of physics. Query parameters:
 *   show=cast|turn|states|behind|damage|run|eye|cost   side by side | one from all round | all it can do | as the player sees them | every step of damage | a crash, moment by moment | from inside | what it costs to draw
 *   ride=<modelId>,...        who (default all three)
 *   from=x,y,z&look=x,y,z&fov camera, relative to the middle of the machine
 *   times=<s>,...             moments of a run
 *   end=wreck|thrown          how a run ends (default wreck)
 *   air=<rrggbb>              colour of the air: each course's own brings its sky and light
 *   ink=0                     without the game's look
 *   snow=1, wet=1, surface=<kind>
 *   show=road               the real physics on a real course in its own weather, see rollers-road.ts
 *   live=1                    keep running in real time; click for a blow, r to repair
 */
import * as THREE from 'three';
import { createRenderer } from '../src/core/renderer.ts';
import { createLook } from '../src/look/index.ts';
import type { DamageState, ImpactEvent, SurfaceKind, WheelState } from '../src/shared/contract.ts';
import { ROLLER_CATALOG } from '../src/shared/roller-catalog.ts';
import type { RollerModelId, RollerMotion } from '../src/shared/roller-catalog.ts';
import { RIDE_CATALOG } from '../src/shared/ride-catalog.ts';
import { MachineView } from '../src/vehicles/rides/ride-view.ts';
import { PUFF } from '../src/vehicles/effects/particles.ts';
import { RollerView } from '../src/vehicles/rollers/roller-view.ts';
import type { RollerVehicle } from '../src/vehicles/rollers/roller-view.ts';

type V3 = [number, number, number];
const params = new URLSearchParams(location.search);
const num = (k: string, d: number): number => Number(params.get(k) ?? d);
const triple = (k: string, d: V3): V3 => (params.get(k)?.split(',').map(Number) as V3 | undefined) ?? d;
const show = params.get('show') ?? 'cast';
const app = document.getElementById('app')!;
const renderer = createRenderer(app);
const hasLook = params.get('ink') !== '0';
const look = hasLook ? createLook(renderer) : null;
const scene = new THREE.Scene();
const air = parseInt(params.get('air') ?? 'a9d3ee', 16);
scene.background = new THREE.Color(air);
if (params.has('air')) scene.fog = new THREE.Fog(air, num('near', 40), num('far', 900));
if (!hasLook) {
  const s = new THREE.Scene();
  s.background = new THREE.Color(0xa9c8e0);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(s).texture;
  pmrem.dispose();
}
const SUN = new THREE.Vector3(5, 9, -7);
const sun = new THREE.DirectionalLight(0xfff3df, 3.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 34 });
sun.shadow.normalBias = 0.02;
sun.position.copy(SUN);
scene.add(sun, sun.target, new THREE.HemisphereLight(0xdcebfb, 0xc7a578, 0.9));
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 900);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: params.has('snow') ? 0xeef3fa : 0x4a4f5c, roughness: 0.95 }));
ground.receiveShadow = true;
scene.add(ground);
{
  // Something to go past.
  const dash = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.16, 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.9 }), 300);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 300; i++) dash.setMatrixAt(i, m.makeTranslation((Math.floor(i / 100) - 1) * 7 + 3.5, 0.012, 12 - (i % 100) * 6));
  dash.frustumCulled = false;
  scene.add(dash);
}
const draw = (): void => (look ? look.render(scene, camera) : renderer.render(scene, camera));

const ids = (params.get('ride')?.split(',') ?? Object.keys(ROLLER_CATALOG)) as RollerModelId[];
const { lerp, smoothstep, clamp } = THREE.MathUtils;
const v1 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const e1 = new THREE.Euler();

/** The game's physics hands over plain numbers. So does this, or nobody would notice what only works with real vectors. */
function plain<T>(o: T): T {
  if (o === null || typeof o !== 'object') return o;
  if (o instanceof THREE.Vector3) return { x: o.x, y: o.y, z: o.z } as T;
  if (o instanceof THREE.Quaternion) return { x: o.x, y: o.y, z: o.z, w: o.w } as T;
  if (Array.isArray(o)) return o.map(plain) as T;
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, plain(v)])) as T;
}

/** Physics, near enough: rolls along -Z, leans, bounces, falls over, and lets go of whoever is inside. */
class Pretend {
  readonly motion: RollerMotion = { shell: { position: new THREE.Vector3(), rotation: new THREE.Quaternion() }, carriage: { position: new THREE.Vector3(), rotation: new THREE.Quaternion() }, roll: 0, spin: 0, passengerAngle: 0, passenger: 'running', toppled01: 0 };
  readonly velocity = new THREE.Vector3();
  readonly wheel: WheelState = { localPosition: { x: 0, y: 0, z: 0 }, steerAngle: 0, spinAngle: 0, isGrounded: true, compression: 0.5, slip: 0.1, health: 1, isDetached: false, contactPoint: new THREE.Vector3(), surface: (params.get('surface') ?? 'asphalt') as SurfaceKind };
  readonly state: RollerVehicle = { linearVelocity: this.velocity, wheels: [this.wheel, this.wheel, this.wheel, this.wheel], roller: this.motion };
  readonly damage: DamageState = { totaledPercent: 0, zones: { front: 0, rear: 0, left: 0, right: 0, roof: 0, wheels: 0 }, isWrecked: false, steeringPull: 0, enginePowerFactor: 1 };
  readonly id: RollerModelId;
  readonly view: RollerView;
  x = 0;
  z = 0;
  y = 0;
  vy = 0;
  speed = 0;
  lean = 0;
  fallen = 0;
  /** A ball with a person in it, as the physics has it. */
  private readonly loose = { position: new THREE.Vector3(), rotation: new THREE.Quaternion() };
  private readonly looseSpeed = new THREE.Vector3();
  /** Where the camera is, seen from the machine. It comes along. */
  watchedFrom: V3 | null = null;

  constructor(id: RollerModelId, x = 0) {
    this.id = id;
    this.x = x;
    this.view = new RollerView(id);
    this.view.isOnSnow = params.has('snow');
    this.view.isWet = params.has('wet');
    scene.add(this.view.root, this.view.effects);
    this.motion.passenger = ROLLER_CATALOG[id].passenger === 'turns' ? 'wedged' : 'running';
    for (const b of [this.motion.shell, this.motion.carriage]) (b.position as THREE.Vector3).set(x, ROLLER_CATALOG[id].radius, 0);
    this.view.showStatic({ position: { x, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } });
  }

  /** `inside` overrides where the passenger is. */
  step(dt: number, inside?: number): void {
    const { motion, damage } = this;
    const { radius, width } = ROLLER_CATALOG[this.id];
    this.z -= this.speed * dt;
    this.vy -= 9.81 * dt;
    this.y = Math.max(0, this.y + this.vy * dt);
    if (this.y === 0) this.vy = Math.max(0, this.vy);
    motion.spin = this.speed / radius;
    motion.roll += motion.spin * dt;
    motion.toppled01 = this.fallen;
    const lean = lerp(this.lean, (this.lean < 0 ? -1 : 1) * Math.PI / 2, this.fallen);
    const high = this.id === 'hamster_ball' ? radius : radius * Math.cos(lean) + (width / 2) * Math.abs(Math.sin(lean));
    (motion.carriage.rotation as THREE.Quaternion).setFromEuler(e1.set(0, 0, -lean, 'YXZ'));
    (motion.carriage.position as THREE.Vector3).set(this.x, this.y + high, this.z);
    (motion.shell.position as THREE.Vector3).copy(motion.carriage.position);
    (motion.shell.rotation as THREE.Quaternion).copy(motion.carriage.rotation).multiply(q1.setFromAxisAngle(v1.set(1, 0, 0), -motion.roll));
    // It has been steered a little on its way here, so the axle is not where it was.
    if (this.id === 'hamster_ball') (motion.shell.rotation as THREE.Quaternion).multiply(q1.setFromEuler(e1.set(0, 0.5, 0.35)));
    if (inside !== undefined) motion.passengerAngle = inside;
    this.velocity.set(0, this.vy, -this.speed);
    (this.wheel.contactPoint as THREE.Vector3).set(this.x, 0, this.z);
    this.wheel.isGrounded = this.y < 0.03 && !(motion.passenger === 'out' && this.id === 'hamster_ball');
    if (motion.passenger === 'out') this.rollOut(dt);
    if (this.watchedFrom) {
      camera.position.set(...this.watchedFrom).add(this.focus);
      camera.updateMatrixWorld();
      this.view['passenger'].watch(camera.matrixWorld);
    }
    this.view.update(dt, plain(this.state), damage);
  }

  /** A blow from a side, in the world's terms. */
  hit(from: V3, points: number, severity: number, surface: SurfaceKind = 'rock'): void {
    const { damage, motion } = this;
    damage.totaledPercent = Math.min(100, damage.totaledPercent + points);
    damage.isWrecked = damage.totaledPercent >= 100;
    const { radius, width } = ROLLER_CATALOG[this.id];
    const out = v1.set(...from).normalize();
    const reach = this.id === 'hamster_ball' ? radius : Math.min(radius / Math.max(1e-3, Math.hypot(out.y, out.z)), width / 2 / Math.max(1e-3, Math.abs(out.x)));
    const worldPoint = new THREE.Vector3().copy(motion.shell.position).addScaledVector(out, reach);
    const localPoint = worldPoint.clone().sub(motion.shell.position as THREE.Vector3).applyQuaternion(q1.copy(motion.shell.rotation).invert());
    const event: ImpactEvent = { kind: 'crash', zone: 'front', wheelIndex: null, severity, damagePoints: points, worldPoint, worldNormal: out.clone().negate(), localPoint, surface };
    this.view.applyImpact(plain(event));
  }

  throwOut(speed = this.speed): void {
    const { motion, loose, looseSpeed } = this;
    motion.passenger = 'out';
    motion.outside = loose;
    loose.position.copy(motion.carriage.position);
    loose.rotation.copy(motion.carriage.rotation);
    looseSpeed.set(1.2, 3.2, -speed);
  }

  private rollOut(dt: number): void {
    const { loose, looseSpeed: v } = this;
    const radius = this.id === 'hamster_ball' ? 0.42 : 0.35;
    v.y -= 9.81 * dt;
    loose.position.addScaledVector(v, dt);
    if (loose.position.y > radius) return;
    loose.position.y = radius;
    v.y = v.y < -1.5 ? v.y * -0.4 : 0;
    v.x *= Math.exp(-0.5 * dt);
    v.z = Math.sign(v.z) * Math.max(0, Math.abs(v.z) - 3.6 * dt);
    if (v.z === 0) v.x = 0;
  }

  get focus(): THREE.Vector3 {
    return this.motion.passenger === 'out' ? this.loose.position : (this.motion.carriage.position as THREE.Vector3);
  }
}

/** Draws tiles one at a time and pastes them up: the look fills a whole canvas. */
function sheet(count: number, cols: number, paint: (i: number, aspect: number) => void, label?: (i: number) => string): void {
  const rows = Math.ceil(count / cols);
  const [w, h] = [Math.floor(innerWidth / cols), Math.floor(innerHeight / rows)];
  const paper = document.createElement('canvas');
  Object.assign(paper, { width: w * cols, height: h * rows });
  const ctx = paper.getContext('2d')!;
  ctx.font = '700 15px sans-serif';
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  look?.resize(w, h, 1);
  for (let i = 0; i < count; i++) {
    paint(i, w / h);
    const [x, y] = [(i % cols) * w, Math.floor(i / cols) * h];
    ctx.drawImage(renderer.domElement, x, y, w, h);
    if (label) {
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillRect(x, y, ctx.measureText(label(i)).width + 16, 26);
      ctx.fillStyle = '#111';
      ctx.fillText(label(i), x + 8, y + 18);
    }
  }
  paper.style.cssText = 'position:fixed;inset:0;width:100%;height:100%';
  document.body.append(paper);
}

/** Looks at a point from a distance, and draws. */
function shoot(at: THREE.Vector3, from: V3, fov: number, aspect: number, lookAt: V3 = [0, 0, 0]): void {
  camera.aspect = aspect;
  camera.fov = fov;
  camera.near = 0.1;
  camera.position.copy(at).add(v1.set(...from));
  camera.position.y = Math.max(camera.position.y, 0.25);
  camera.lookAt(at.x + lookAt[0], at.y + lookAt[1], at.z + lookAt[2]);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  sun.target.position.copy(at);
  sun.position.copy(at).add(SUN);
  draw();
}

const only = (one: Pretend, all: readonly Pretend[]): void => {
  for (const p of all) p.view.root.visible = p.view.effects.visible = p === one;
};
const DT = 1 / 60;

/** Everything the three can do short of breaking: a name, where from, and how to get there. */
interface Scene {
  name: string;
  from: V3;
  fov?: number;
  ride: RollerModelId;
  play: (p: Pretend) => void;
}
const cruise = (p: Pretend, kmh: number, seconds: number, inside: (t: number) => number = () => 0): void => {
  p.speed = kmh / 3.6;
  for (let t = 0; t < seconds; t += DT) p.step(DT, inside(t));
};
/** Going round with it, from wherever they were. */
const hangOn = (p: Pretend, kmh: number, seconds: number): void => {
  p.motion.passenger = 'wedged';
  cruise(p, kmh, seconds, (t) => (-t * kmh) / 3.6 / ROLLER_CATALOG[p.id].radius);
};
const CHASE: V3 = [0.5, 1.5, 6.2];
const SCENES: readonly Scene[] = [
  { name: 'waiting', ride: 'hamster_wheel', from: [3.6, 0.5, -3.2], play: (p) => cruise(p, 0, 0.5) },
  { name: '12 km/h', ride: 'hamster_wheel', from: [4.6, 0.3, -0.6], play: (p) => cruise(p, 12, 1.23, () => 0.12) },
  { name: '45 km/h', ride: 'hamster_wheel', from: [4.6, 0.3, -0.6], play: (p) => cruise(p, 45, 1.3, () => 0.2) },
  { name: '110 km/h, from behind', ride: 'hamster_wheel', from: CHASE, play: (p) => cruise(p, 110, 1.3, () => 0.25) },
  { name: 'cannot keep up: up the back', ride: 'hamster_wheel', from: [4.6, 0.3, -0.6], play: (p) => { cruise(p, 60, 0.8); p.motion.passenger = 'tumbling'; cruise(p, 60, 0.45, (t) => -t * 3.4); } },
  { name: 'and over the top', ride: 'hamster_wheel', from: [4.2, 0.2, -1.6], play: (p) => { cruise(p, 60, 0.8); p.motion.passenger = 'tumbling'; cruise(p, 60, 0.85, (t) => -t * 3.6); } },
  { name: 'handbrake: hanging on', ride: 'hamster_wheel', from: [4.6, 0.3, -0.6], play: (p) => { cruise(p, 45, 0.8); hangOn(p, 45, 0.42); } },
  { name: 'the same, from behind', ride: 'hamster_wheel', from: CHASE, play: (p) => { cruise(p, 45, 0.8); hangOn(p, 45, 0.3); } },
  { name: 'waiting', ride: 'hamster_ball', from: [3.4, 0.6, -3.4], play: (p) => cruise(p, 0, 0.5) },
  { name: '25 km/h', ride: 'hamster_ball', from: [4.4, 0.3, -1.2], play: (p) => cruise(p, 25, 1.33, () => 0.1) },
  { name: '90 km/h, from behind', ride: 'hamster_ball', from: CHASE, play: (p) => cruise(p, 90, 1.3, () => 0.15) },
  { name: 'laundry', ride: 'hamster_ball', from: [4.2, 0.3, -1.6], play: (p) => { cruise(p, 80, 0.7); p.motion.passenger = 'tumbling'; cruise(p, 80, 0.7, (t) => -t * 4.4); } },
  { name: 'a hard hit in front', ride: 'hamster_ball', from: [2.1, 0.3, -3.7], play: (p) => { cruise(p, 80, 0.7); p.hit([0.1, 0.15, -1], 14, 0.8); p.speed = 6; cruise(p, 20, 0.1); } },
  { name: 'the same from ahead', ride: 'hamster_ball', from: [-0.6, 0.2, -3.6], play: (p) => { cruise(p, 80, 0.7); p.hit([0.0, 0.1, -1], 14, 0.8); cruise(p, 20, 0.1); } },
  { name: 'handbrake: hanging on', ride: 'hamster_ball', from: [4.2, 0.3, -1.6], play: (p) => { cruise(p, 45, 0.8); hangOn(p, 45, 0.3); } },
  { name: 'a hard landing', ride: 'hamster_ball', from: [3.4, 0.6, -2.6], play: (p) => { cruise(p, 45, 0.8); p.hit([0, -1, 0.05], 2, 0.8, 'asphalt'); cruise(p, 30, 0.08); } },
  { name: 'waiting', ride: 'giant_tire', from: [4.2, 0.4, -2.2], play: (p) => cruise(p, 0, 0.5) },
  { name: 'a quarter round', ride: 'giant_tire', from: [4.4, 0.3, -1.4], play: (p) => { p.speed = 1.1 * Math.PI / 2 / 0.6; for (let t = 0; t < 0.6; t += DT) p.step(DT); } },
  { name: 'upside down, 60 km/h', ride: 'giant_tire', from: [4.4, 0.3, -1.4], play: (p) => { p.speed = 16.7; while (Math.abs((p.motion.roll % (Math.PI * 2)) - Math.PI) > 0.13 || p.motion.roll < 12) p.step(DT); } },
  { name: '110 km/h, from behind', ride: 'giant_tire', from: [1.2, 1.3, 5.8], play: (p) => cruise(p, 110, 1.31) },
  { name: 'from the other side', ride: 'giant_tire', from: [-4.0, 0.5, 2.4], play: (p) => { p.view.runs = 7; cruise(p, 8, 0.2); } },
  { name: 'flat on its side', ride: 'giant_tire', from: [3.0, 2.4, -3.2], play: (p) => { p.lean = -0.1; p.fallen = 1; cruise(p, 0, 0.8); } },
];

/** Damage at each step, and the blows that got it there. */
const STEPS = [0, 12, 30, 50, 70, 88, 100];
const BLOWS: readonly V3[] = [[0.2, 0.3, -1], [0.7, -0.4, -0.8], [-0.4, 0.9, -0.5], [0.5, 0.8, 0.4], [-0.8, 0.1, -0.7], [0.3, -0.5, -1]];
function wearDown(p: Pretend, step: number): void {
  p.speed = 9;
  p.step(DT);
  p.step(DT);
  for (let i = 0; i < step; i++) {
    const points = STEPS[i + 1]! - STEPS[i]!;
    p.hit(BLOWS[i]!, points, clamp(points / 20, 0.3, 1));
    for (let k = 0; k < 22; k++) p.step(DT, 0.1);
  }
  p.speed = 1.2;
  for (let k = 0; k < 40; k++) p.step(DT, 0.05);
}

await look?.ready;

if (show === 'road') {
  renderer.domElement.remove();
  const { road } = await import('./rollers-road.ts');
  Object.assign(window, { __ready: await road(app, params) });
} else if (show === 'cast') {
  const all = ids.map((id) => new Pretend(id));
  // Eyes need a moment to find the camera.
  camera.position.set(3, 2, -12);
  for (let k = 0; k < 60; k++) for (const p of all) {
    p.view['passenger'].watch(camera.matrixWorld);
    p.view['idle'](DT);
  }
  // Each from its best side, and from the one the player sees.
  const best: Record<RollerModelId, V3> = { hamster_wheel: [3.5, 0.35, -2.9], hamster_ball: [2.1, 0.3, -3.9], giant_tire: [4.1, 0.35, -1.9] };
  sheet(all.length * 2, all.length, (i, aspect) => {
    const p = all[i % all.length]!;
    only(p, all);
    shoot(p.focus, i < all.length ? best[p.id] : [1.1, 1.0, 4.6], num('fov', 32), aspect, [0, -0.05, 0]);
  }, (i) => ROLLER_CATALOG[all[i % all.length]!.id].name);
  Object.assign(window, { __ready: { ok: true } });
} else if (show === 'turn') {
  const p = new Pretend(ids[0]!);
  cruise(p, num('kmh', 0), 0.6, () => num('inside', 0));
  sheet(6, 3, (i, aspect) => {
    const a = ([20, 65, 110, 180, 250, 315][i]! * Math.PI) / 180;
    const [, y, far] = triple('from', [0, 0.6, 5]);
    shoot(p.focus, [Math.sin(a) * far, y, -Math.cos(a) * far], num('fov', 32), aspect, triple('look', [0, 0, 0]));
  });
  Object.assign(window, { __ready: { ok: true } });
} else if (show === 'states' || show === 'damage' || show === 'behind') {
  const list: Scene[] = show === 'states'
    ? SCENES.filter((s) => ids.includes(s.ride))
    : show === 'behind'
    ? [0, 30, 80].flatMap((kmh) => ids.map((ride): Scene => ({ name: `${kmh} km/h`, ride, from: [0.35, 1.25, 4.9], play: (p) => cruise(p, kmh, 1.36, () => kmh / 400) })))
    : ids.flatMap((ride) => STEPS.slice(1).map((n, i): Scene => ({ name: `${n} %`, ride, from: ride === 'giant_tire' ? [4.2, 0.6, -2.2] : [3.8, 0.6, -2.6], play: (p) => wearDown(p, i + 1) })));
  sheet(list.length, num('cols', 6), (i, aspect) => {
    const { ride, from, fov, play } = list[i]!;
    const p = new Pretend(ride);
    p.watchedFrom = triple('from', from);
    play(p);
    shoot(p.focus, p.watchedFrom, num('fov', fov ?? 34), aspect);
    p.view.dispose();
    p.view.effects.removeFromParent();
  }, (i) => `${ROLLER_CATALOG[list[i]!.ride].name}: ${list[i]!.name}`);
  Object.assign(window, { __ready: { ok: true } });
} else if (show === 'eye') {
  const all = ids.map((id) => new Pretend(id));
  const speeds = [0, 40, 110];
  sheet(all.length * speeds.length, speeds.length, (i, aspect) => {
    const p = all[Math.floor(i / speeds.length)]!;
    only(p, all);
    p.view.setCockpitView(true);
    p.lean = i % 3 === 2 ? 0.25 : 0;
    cruise(p, speeds[i % speeds.length]!, 0.8 + (i % 3) * 0.13, () => 0.1);
    const { eye } = p.view;
    camera.position.copy(eye.position);
    camera.quaternion.copy(eye.rotation);
    Object.assign(camera, { fov: eye.fov, near: eye.near, aspect });
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    sun.target.position.copy(eye.position);
    sun.position.copy(eye.position).add(SUN);
    draw();
  }, (i) => `${ROLLER_CATALOG[ids[Math.floor(i / 3)]!].name} ${speeds[i % 3]} km/h${i % 3 === 2 ? ', leaning' : ''}`);
  Object.assign(window, { __ready: { ok: true } });
} else if (show === 'run') {
  const p = new Pretend(ids[0]!);
  const times = (params.get('times') ?? '0.3,0.62,0.8,1,1.3,1.6,2,2.6,3.4,4.4,5.6,7.2,7.9,8.3,8.7,9.5').split(',').map(Number);
  const isWreck = params.get('end') !== 'thrown';
  let clock = 0;
  p.speed = num('kmh', 54) / 3.6;
  p.watchedFrom = triple('from', [3.2, 0.8, -3.2]);
  sheet(times.length, num('cols', 4), (i, aspect) => {
    while (clock < times[i]! - 1e-6) {
      clock += DT;
      if (clock >= 0.6 && clock - DT < 0.6) {
        p.hit([0.1, 0.1, -1], isWreck ? 100 : 40, 1);
        p.vy = 3.4;
        p.throwOut(num('kmh', 54) / 3.6);
      }
      if (clock > 0.6) {
        p.speed = Math.max(0, p.speed - (clock < 0.7 ? 60 : 4.5) * DT);
        if (p.id !== 'hamster_ball') p.fallen = smoothstep(clock, 1.2, 2.6);
      }
      p.step(DT, 0.1);
    }
    shoot(p.focus, p.watchedFrom!, num('fov', 36), aspect);
  }, (i) => `${times[i]} s`);
  Object.assign(window, { __ready: { ok: true } });
} else if (show === 'yard') {
  // The Yard on a phone, for a window of 1784x758: four screens of 892x379, the last with a ride that is already out.
  const { Marquee } = await import('../src/look/marquee.ts');
  const all = ids.map((id) => new Pretend(id));
  const trike = new MachineView('tricycle');
  trike.showStatic({ position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }, RIDE_CATALOG.tricycle.stock);
  scene.add(trike.root);
  const screens = [...all.map((p) => ({ name: ROLLER_CATALOG[p.id].name, root: p.view.root, high: ROLLER_CATALOG[p.id].radius, scale: num('scale', 0.72) })), { name: RIDE_CATALOG.tricycle.name, root: trike.root, high: 0.6, scale: 0.62 }];
  const names = screens.map(({ name, root, high }) => {
    const m = new Marquee(() => ({ x: 0, y: high, z: 0 }));
    m.show({ text: name, color: '#fffaf0', area: { left: 0.3, right: 0.7, top: 0.1, bottom: 0.32 } }, 892, 379);
    scene.add(m.mesh);
    Marquee.lift(root);
    return m;
  });
  await new Promise((done) => setTimeout(done, 400));
  for (let k = 0; k < 60; k++) for (const p of all) {
    p.view['passenger'].watch(camera.matrixWorld);
    p.view['idle'](DT);
  }
  sheet(4, 2, (i, aspect) => {
    const { high, scale } = screens[i]!;
    screens.forEach((s, k) => (s.root.visible = names[k]!.mesh.visible = k === i));
    const [a, far] = [num('angle', 1.33) * Math.PI, 6.6 * scale];
    camera.setViewOffset(892, 379, 0, -0.04 * 379, 892, 379);
    shoot(v1.set(0, high, 0).clone(), [Math.sin(a) * far, 1.4, Math.cos(a) * far], 46, aspect);
  });
  camera.clearViewOffset();
  Object.assign(window, { __ready: { ok: true } });
} else if (show === 'cost') {
  // Two pictures of the same place, with and without: the difference is what it costs.
  const count = (visible: THREE.Object3D[]): { calls: number; triangles: number } => {
    for (const o of visible) o.visible = true;
    camera.position.set(1, 2.4, 6);
    camera.lookAt(0, 0.9, 0);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.info.autoReset = false;
    let [calls, triangles] = [Infinity, Infinity];
    // Every few frames the look measures the light, which is not for the vehicle to pay.
    for (let i = 0; i < 10; i++) {
      renderer.info.reset();
      draw();
      calls = Math.min(calls, renderer.info.render.calls);
      triangles = Math.min(triangles, renderer.info.render.triangles);
    }
    for (const o of visible) o.visible = false;
    return { calls, triangles };
  };
  const rows: Record<string, unknown> = {};
  const none = count([]);
  const base = renderer.info.programs!.length;
  for (const id of ['quad', 'tricycle', 'sport_bike'] as const) {
    const v = new MachineView(id);
    v.showStatic({ position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }, RIDE_CATALOG[id].stock);
    v['fx'].throwScrap(20, 1, { x: 1, y: 1, z: 0 }, { x: 0, y: 1, z: 0 });
    v['fx'].particles.spawn(PUFF, 0, 1, 0, 0, 0, 0, 0.3, 0, 9, 1, 1, 1, 1);
    v['fx'].particles.update(DT, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
    scene.add(v.root, v.effects);
    const c = count([v.root, v.effects]);
    rows[id] = { calls: c.calls - none.calls, triangles: c.triangles - none.triangles, programs: renderer.info.programs!.length - base };
    v.root.removeFromParent();
    v.effects.removeFromParent();
  }
  const withBikes = renderer.info.programs!.length;
  for (const id of ids) {
    const p = new Pretend(id);
    cruise(p, 90, 0.5);
    p.z = 0;
    p.hit([0, 0.2, -1], 8, 0.4);
    p.step(DT);
    const c = count([p.view.root, p.view.effects]);
    const meshes: THREE.Object3D[] = [];
    for (const g of [p.view.root, p.view.effects]) g.traverse((o) => void (o instanceof THREE.Mesh && o.visible && meshes.push(o)));
    p.view.root.visible = p.view.effects.visible = true;
    for (const m of meshes) m.visible = false;
    const parts = meshes.map((m) => {
      const own = count([m]);
      return `${m.name || 'particles'}: ${own.calls - none.calls} calls, ${own.triangles - none.triangles}`;
    });
    rows[id] = { parts, calls: c.calls - none.calls, triangles: c.triangles - none.triangles, programsBeyondBikes: renderer.info.programs!.length - withBikes };
    p.view.dispose();
  }
  // Built, drawn and thrown away again: the second round may leave nothing behind that the first did not.
  const left = [];
  for (let round = 0; round < 3; round++) {
    for (const id of ids) {
      const p = new Pretend(id);
      cruise(p, 90, 0.3);
      for (let i = 0; i < 12; i++) p.hit([0.3, 0.2, -1], 9, 0.9);
      p.step(DT);
      count([p.view.root, p.view.effects]);
      p.view.dispose();
    }
    left.push({ ...renderer.info.memory, inScene: scene.children.length });
  }
  rows['left'] = left;
  Object.assign(window, { __ready: rows });
}

if (params.has('live')) {
  const p = new Pretend(ids[0]!);
  p.speed = num('kmh', 40) / 3.6;
  addEventListener('pointerdown', () => p.hit([Math.random() - 0.5, Math.random() - 0.3, -1], 12, 0.6));
  addEventListener('keydown', (e) => {
    if (e.key !== 'r') return;
    p.damage.totaledPercent = 0;
    p.damage.isWrecked = false;
    p.view.runs++;
    p.view.repair();
  });
  let before = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.05, (now - before) / 1000);
    before = now;
    p.step(dt, 0.15);
    const a = now / 4000;
    shoot(p.focus, [Math.sin(a) * 5, 1, Math.cos(a) * 5], 40, innerWidth / innerHeight);
  });
}
