/**
 * Ride viewer. Query parameters:
 *   ride=<modelId>,...|all   which rides, one tile each (default all)
 *   row=1                    all of them side by side in one picture instead
 *   scene=garage|ride|corner|air|panic|thrown|wreck|landing   what is happening (default garage)
 *   view=a,b,...             VIEWS below, or cockpit | hood; several views with one ride tile the views
 *   from=x,y,z&at=x,y,z&fov  free camera, relative to the ride
 *   zoom=<k>                 move the camera closer
 *   speed=<km/h>, t=<s>      speed and seconds simulated (defaults depend on the scene)
 *   lean, pitch=<deg>, steer=<-1..1>, damage=<0..100>, lost=<wheel indices>
 *   after=<s>                seconds between the throw and the picture
 *   look=1                   drawn with the game's inked look
 *   tumble=<n>               n solid hits, three to a frame, while rolling; reports the cost per frame
 *   replay=1                 repair, feed every impact back at once, and compare with the original wreck
 *   repair=1                 repair, and compare every buffer with a new ride's
 *   cycles=<n>               create, render and dispose n rides first and report leaks
 */
import * as THREE from 'three';
import { createRenderer } from '../src/core/renderer.ts';
import { createLook } from '../src/look/index.ts';
import type { DamageState, DamageZone, ImpactEvent, Pose, RideModelId, Vec3, VehicleState, WheelState } from '../src/shared/contract.ts';
import { RIDE_CATALOG, RIDE_ORDER } from '../src/shared/ride-catalog.ts';
import { MachineView } from '../src/vehicles/rides/ride-view.ts';
import { BONE, facing, JOINTS } from '../src/vehicles/rides/rider/skeleton.ts';
import type { RiderPose } from '../src/vehicles/rides/rider/skeleton.ts';
import type { V3 } from '../src/vehicles/mesh/geo.ts';

const params = new URLSearchParams(location.search);
const num = (k: string, d: number): number => Number(params.get(k) ?? d);
const renderer = createRenderer(document.getElementById('app')!);
const scene = new THREE.Scene();
const look = params.has('look') ? createLook(renderer) : null;
const RAD = Math.PI / 180;

type View = { from: V3; at?: V3; fov?: number };
const VIEWS: Record<string, View> = {
  front34: { from: [2.1, 1.35, -2.9] },
  front34l: { from: [-2.1, 1.35, -2.9] },
  rear34: { from: [2.2, 1.5, 2.9] },
  rear34l: { from: [-2.2, 1.5, 2.9] },
  side: { from: [5.6, 1.0, 0], fov: 28 },
  sidel: { from: [-5.6, 1.0, 0], fov: 28 },
  front: { from: [0, 1.1, -5.4], fov: 26 },
  rear: { from: [0, 1.1, 5.4], fov: 26 },
  top: { from: [0.01, 6, 0], fov: 30 },
  low: { from: [1.6, 0.35, -2.4], fov: 46 },
  uphill: { from: [1.3, 1.5, 4.3], at: [0, 0.6, 0], fov: 44 },
  chase: { from: [0, 2.1, 5.2], at: [0, 0.9, -1.5], fov: 58 },
};

function skyEnvironment(): THREE.Texture {
  const s = new THREE.Scene();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(50, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          vec3 sky = mix(vec3(0.72,0.86,1.0), vec3(0.13,0.36,0.82), pow(max(d.y,0.0),0.6));
          vec3 land = mix(vec3(0.36,0.38,0.26), vec3(0.2,0.19,0.18), smoothstep(0.0,0.4,-d.y));
          vec3 c = mix(land, sky, smoothstep(-0.015,0.02,d.y + 0.03*sin(d.x*9.0)*sin(d.z*7.0)));
          float sun = max(dot(d, normalize(vec3(0.55,0.75,-0.4))),0.0);
          c += vec3(1.0,0.95,0.85) * (pow(sun,900.0)*30.0 + pow(sun,12.0)*0.25);
          gl_FragColor = vec4(c,1.0);
        }`,
    }),
  );
  s.add(dome);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(s, 0, 0.1, 100);
  pmrem.dispose();
  return target.texture;
}

scene.environment = skyEnvironment();
scene.background = new THREE.Color(0x9fc6e8);
const sun = new THREE.DirectionalLight(0xfff3df, 3.4);
const SUN = new THREE.Vector3(6, 9, -5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 30 });
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target, new THREE.HemisphereLight(0xdcebfb, 0xc7a578, 0.8));
const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x6d7076, roughness: 0.95 }));
ground.receiveShadow = true;
const lines = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.14, 3).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.9 }), 1800);
{
  const m = new THREE.Matrix4();
  for (let i = 0; i < 1800; i++) lines.setMatrixAt(i, m.makeTranslation((i % 30) * 6 - 2.4, 0.012, 60 - Math.floor(i / 30) * 6));
  lines.frustumCulled = false;
}
scene.add(ground, lines);

// ---------------------------------------------------------------- a stand-in ragdoll

type Joint = 'pelvis' | 'waist' | 'neck' | 'head' | 'shoulderL' | 'shoulderR' | 'elbowL' | 'elbowR' | 'handL' | 'handR' | 'hipL' | 'hipR' | 'kneeL' | 'kneeR' | 'footL' | 'footR';
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();

/** Points on sticks: enough to show the view what physics will send. */
class StickRagdoll {
  readonly at = {} as Record<Joint, THREE.Vector3>;
  private readonly before = {} as Record<Joint, THREE.Vector3>;
  private readonly sticks: [Joint, Joint, number, boolean][] = [];
  readonly parts: Pose[] = Array.from({ length: 11 }, () => ({ position: new THREE.Vector3(), rotation: new THREE.Quaternion() }));

  constructor(pose: RiderPose, root: THREE.Object3D, velocity: THREE.Vector3, kick: () => V3) {
    const flip = (p: V3, side: number): THREE.Vector3 => new THREE.Vector3(p[0] * side, p[1], p[2]);
    const put = (joint: Joint, limb: number, p: THREE.Vector3): void => {
      this.at[joint] = pose.locate(limb, p, new THREE.Vector3()).applyMatrix4(root.matrixWorld);
      this.before[joint] = this.at[joint].clone().addScaledVector(v1.copy(velocity).add(v2.set(...kick())), -1 / 120);
    };
    put('pelvis', BONE.pelvis, new THREE.Vector3(0, 0.9, 0));
    put('waist', BONE.torso, flip(JOINTS.waist, 1));
    put('neck', BONE.torso, flip(JOINTS.neck, 1));
    put('head', BONE.head, new THREE.Vector3(0, 1.78, -0.01));
    for (const [s, side, k] of [['L', -1, 0], ['R', 1, 1]] as const) {
      put(`shoulder${s}`, BONE.torso, flip(JOINTS.shoulder, side));
      put(`elbow${s}`, BONE.forearm + k, flip(JOINTS.elbow, side));
      put(`hand${s}`, BONE.forearm + k, new THREE.Vector3(0.2 * side, 0.76, 0.005));
      put(`hip${s}`, BONE.pelvis, flip(JOINTS.hip, side));
      put(`knee${s}`, BONE.shin + k, flip(JOINTS.knee, side));
      put(`foot${s}`, BONE.shin + k, new THREE.Vector3(0.095 * side, 0.02, 0));
    }
    const rigid: [Joint, Joint][] = [['pelvis', 'waist'], ['waist', 'neck'], ['neck', 'head'], ['neck', 'shoulderL'], ['neck', 'shoulderR'], ['shoulderL', 'shoulderR'], ['waist', 'shoulderL'], ['waist', 'shoulderR'], ['shoulderL', 'elbowL'], ['elbowL', 'handL'], ['shoulderR', 'elbowR'], ['elbowR', 'handR'], ['pelvis', 'hipL'], ['pelvis', 'hipR'], ['hipL', 'hipR'], ['waist', 'hipL'], ['waist', 'hipR'], ['hipL', 'kneeL'], ['kneeL', 'footL'], ['hipR', 'kneeR'], ['kneeR', 'footR']];
    for (const [a, b] of rigid) this.sticks.push([a, b, this.at[a].distanceTo(this.at[b]), true]);
    // Never folded flat: keeps heads off chests and heels off backsides.
    const apart: [Joint, Joint, number][] = [['head', 'waist', 0.55], ['neck', 'pelvis', 0.42], ['shoulderL', 'handL', 0.25], ['shoulderR', 'handR', 0.25], ['hipL', 'footL', 0.42], ['hipR', 'footR', 0.42], ['neck', 'kneeL', 0.42], ['neck', 'kneeR', 0.42], ['kneeL', 'kneeR', 0.17], ['handL', 'waist', 0.24], ['handR', 'waist', 0.24]];
    for (const [a, b, d] of apart) this.sticks.push([a, b, d, false]);
  }

  step(): void {
    const h = 1 / 120;
    const names = Object.keys(this.at) as Joint[];
    for (let n = 0; n < 2; n++) {
      for (const j of names) {
        const p = this.at[j];
        v1.subVectors(p, this.before[j]).multiplyScalar(0.999);
        this.before[j].copy(p);
        p.add(v1);
        p.y -= 9.81 * h * h;
      }
      for (let k = 0; k < 10; k++) {
        for (const [a, b, length, isRigid] of this.sticks) {
          v1.subVectors(this.at[b], this.at[a]);
          const d = v1.length() || 1e-4;
          if (!isRigid && d > length) continue;
          v1.multiplyScalar(((d - length) / d) * 0.5);
          this.at[a].add(v1);
          this.at[b].sub(v1);
        }
        for (const j of names) this.at[j].y = Math.max(this.at[j].y, FLOOR[j] ?? 0.06);
      }
      for (const j of names) {
        if (this.at[j].y > (FLOOR[j] ?? 0.06) + 0.004) continue;
        const b = this.before[j];
        const p = this.at[j];
        // Friction, and a little bounce.
        b.x += (p.x - b.x) * 0.05;
        b.z += (p.z - b.z) * 0.05;
        b.y = p.y + Math.min(0, b.y - p.y) - Math.max(0, b.y - p.y) * 0.25;
      }
    }
    this.export();
  }

  private export(): void {
    const { at, parts } = this;
    const across = v3.subVectors(at.shoulderR, at.shoulderL).normalize().clone();
    const chest = new THREE.Vector3().crossVectors(across, v1.subVectors(at.neck, at.waist)).normalize();
    const hips = new THREE.Vector3().crossVectors(v1.subVectors(at.hipR, at.hipL), v2.subVectors(at.waist, at.pelvis)).normalize();
    const set = (i: number, top: THREE.Vector3, bottom: THREE.Vector3, back: THREE.Vector3): void => {
      (parts[i]!.position as THREE.Vector3).addVectors(top, bottom).multiplyScalar(0.5);
      facing(v1.subVectors(top, bottom), back, parts[i]!.rotation as THREE.Quaternion);
    };
    set(0, at.waist, at.pelvis, hips);
    set(1, at.neck, at.waist, chest);
    set(2, at.head, at.neck, chest);
    (['L', 'R'] as const).forEach((s, k) => {
      const elbow = new THREE.Vector3().addVectors(at[`shoulder${s}`], at[`hand${s}`]).multiplyScalar(-0.5).add(at[`elbow${s}`]).addScaledVector(chest, 0.03);
      set(3 + k, at[`shoulder${s}`], at[`elbow${s}`], elbow);
      set(5 + k, at[`elbow${s}`], at[`hand${s}`], elbow);
      const knee = new THREE.Vector3().addVectors(at[`hip${s}`], at[`foot${s}`]).multiplyScalar(0.5).sub(at[`knee${s}`]).addScaledVector(hips, 0.03);
      set(7 + k, at[`hip${s}`], at[`knee${s}`], knee);
      set(9 + k, at[`knee${s}`], at[`foot${s}`], knee);
    });
  }
}
const FLOOR: Partial<Record<Joint, number>> = { pelvis: 0.12, waist: 0.12, neck: 0.12, head: 0.12, shoulderL: 0.1, shoulderR: 0.1, hipL: 0.1, hipR: 0.1 };

// ---------------------------------------------------------------- scripted riding

const what = params.get('scene') ?? 'garage';
const asked = params.get('ride') ?? 'all';
const ids = (asked === 'all' ? [...RIDE_ORDER] : asked.split(',')) as RideModelId[];

interface Stage {
  view: MachineView;
  state: VehicleState;
  damage: DamageState;
  events: ImpactEvent[];
  doll: StickRagdoll | null;
  x: number;
}

const NORMALS: Record<DamageZone, V3> = { front: [0, 0, 1], rear: [0, 0, -1], left: [1, 0, 0], right: [-1, 0, 0], roof: [0, -1, 0], wheels: [0, 1, 0] };
const cost = { build: 0, impact: 0, updateMean: 0, updateMax: 0, frames: 0 };

function makeState(id: RideModelId, x: number, kmh: number): VehicleState {
  const spec = RIDE_CATALOG[id];
  const speed = kmh / 3.6;
  const hubY = -(spec.halfExtents.y + spec.stock.rideHeight) + spec.wheelRadius;
  const wheels = [0, 1, 2, 3].map((i): WheelState => ({
    localPosition: { x: ((i % 2 ? 1 : -1) * spec.trackWidth) / 2, y: hubY, z: ((i < 2 ? -1 : 1) * spec.wheelbase) / 2 },
    steerAngle: 0, spinAngle: 0, isGrounded: true, compression: 0.5, slip: 0, health: 1, isDetached: false, contactPoint: { x, y: 0, z: 0 }, surface: 'asphalt',
  })) as [WheelState, WheelState, WheelState, WheelState];
  return {
    position: { x, y: spec.halfExtents.y + spec.stock.rideHeight, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 },
    linearVelocity: { x: 0, y: 0, z: -speed }, angularVelocity: { x: 0, y: 0, z: 0 },
    forwardSpeed: speed, speedKmh: kmh, gear: Math.min(3, spec.gearCount), rpm01: 0.62, throttle: 0.7, brake: 0, steer: 0, handbrake: false, brakeHeat01: 0,
    isAirborne: false, airTimeSeconds: 0, isUpsideDown: false, isBoosting: false, wheels,
    rider: { isThrown: false, isSettled: false, parts: Array.from({ length: 11 }, () => ({ position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } })) },
  };
}

const euler = new THREE.Euler();
const turn = new THREE.Quaternion();

function hit(s: Stage, zone: DamageZone, points: number, local: Vec3): void {
  const { state, damage, view } = s;
  (damage.zones as Record<DamageZone, number>)[zone] += points;
  damage.totaledPercent = Math.min(100, damage.totaledPercent + points);
  const n = NORMALS[zone];
  const world = v1.copy(local as THREE.Vector3).applyQuaternion(turn.copy(state.rotation as THREE.Quaternion)).add(state.position as THREE.Vector3);
  const normal = v2.set(...n).applyQuaternion(turn);
  const event: ImpactEvent = {
    kind: zone === 'wheels' ? 'landing' : 'crash', zone, wheelIndex: null, severity: Math.min(1, points / 22 + 0.08), damagePoints: points,
    worldPoint: { x: world.x, y: Math.max(0.02, world.y), z: world.z }, worldNormal: { x: normal.x, y: normal.y, z: normal.z }, localPoint: local, surface: zone === 'front' ? 'concrete' : 'metal',
  };
  s.events.push(event);
  const t0 = performance.now();
  view.applyImpact(event);
  cost.impact = Math.max(cost.impact, performance.now() - t0);
}

function beating(id: RideModelId): [DamageZone, number, Vec3][] {
  const { x, y, z } = RIDE_CATALOG[id].halfExtents;
  return [
    ['front', 0.24, { x: x * 0.3, y: -y * 0.1, z: -z }],
    ['right', 0.14, { x, y: y * 0.1, z: -z * 0.4 }],
    ['wheels', 0.1, { x: 0, y: -y, z: -z * 0.7 }],
    ['left', 0.14, { x: -x, y: 0, z: z * 0.2 }],
    ['roof', 0.12, { x: x * 0.2, y, z: -z * 0.3 }],
    ['rear', 0.12, { x: -x * 0.4, y: y * 0.2, z }],
    ['front', 0.14, { x: -x * 0.6, y: y * 0.2, z: -z }],
  ];
}

function run(s: Stage): void {
  const { state, damage, view, x } = s;
  const id = view.modelId;
  const spec = RIDE_CATALOG[id];
  const isWide = spec.wheelCount > 2;
  const rest = spec.halfExtents.y + spec.stock.rideHeight;
  const hubY = state.wheels[0].localPosition.y;
  const speed = state.forwardSpeed;
  const seconds = num('t', { ride: 2, corner: 1.6, air: 0.7, panic: 0.9, landing: 0.62, thrown: 1.2, wreck: 7.5 }[what] ?? 1.5);
  const after = num('after', what === 'wreck' ? seconds - 0.6 : 0.42);
  const lean = num('lean', what === 'corner' && !isWide ? (id === 'moped' || id === 'kick_scooter' ? 26 : 40) : 0);
  const steer = num('steer', what === 'corner' ? 1 : 0);
  const total = num('damage', what === 'wreck' ? 100 : what === 'thrown' ? 52 : 0);
  const lost = new Set((params.get('lost') ?? (what === 'wreck' ? (isWide ? '1' : '0,1') : '')).split(',').filter(Boolean).map(Number));
  const steps = Math.round(seconds * 60);
  const throwAt = steps - Math.round(after * 60);
  const isThrown = what === 'thrown' || what === 'wreck';
  const hits = total > 0 ? beating(id) : [];
  const spanHits = isThrown ? Math.max(1, throwAt) : Math.max(1, steps - 20);
  let next = 0;
  let travelled = 0;
  let roll = 0;
  let v = speed;
  for (let k = 1; k <= steps; k++) {
    const t = k / 60;
    const k01 = Math.min(1, t / Math.max(0.3, seconds * 0.6));
    state.airTimeSeconds = 0;
    state.isAirborne = false;
    let height = rest;
    let pitch = num('pitch', 0) * RAD * k01;
    let yaw = 0;
    let bump = Math.sin(t * 21) * 0.012 + Math.sin(t * 37) * 0.006;
    roll = -lean * RAD * Math.sin((k01 * Math.PI) / 2);
    state.angularVelocity = { x: 0, y: -steer * (isWide ? 0.75 : 0.55) * k01, z: 0 };
    if (what === 'air' || what === 'panic') {
      state.isAirborne = true;
      state.airTimeSeconds = t + (what === 'panic' ? 1 : 0);
      height += 0.55 + 3.4 * t - 4.9 * t * t * 0.55;
      pitch += (what === 'panic' ? 34 : 16) * RAD * k01;
      roll += what === 'panic' ? 0.5 * k01 : -0.12 * k01;
      if (what === 'panic') state.angularVelocity = { x: 4, y: 1, z: 4.5 };
      bump = -0.13 * Math.min(1, t * 6);
    } else if (what === 'landing') {
      const fall = Math.min(t, 0.5);
      if (t < 0.5) {
        state.isAirborne = true;
        state.airTimeSeconds = t;
        height += 1.3 * (1 - (fall / 0.5) ** 2);
        bump = -0.12;
      } else {
        bump = 0.13 * Math.sin(Math.min(1, (t - 0.5) / 0.22) * Math.PI);
        height -= bump * 0.9;
      }
    }
    if (isThrown && k >= throwAt) {
      // The machine goes over and slides to a stop.
      const since = (k - throwAt) / 60;
      v = Math.max(0, speed * 0.62 - 7.5 * since);
      const over = Math.min(1, since / 0.55);
      roll = -1.42 * over * (1 + 0.12 * Math.sin(over * 9));
      yaw = 0.9 * Math.min(1, since / 1.1);
      pitch = -0.35 * Math.sin(Math.min(1, since / 0.5) * Math.PI);
      const side = spec.halfExtents.x + (isWide ? 0.16 : 0.06);
      height = Math.max(side, rest * Math.cos(roll) + 0.55 * Math.sin(Math.min(1, since / 0.6) * Math.PI));
      state.isAirborne = true;
      state.airTimeSeconds = since;
      state.angularVelocity = { x: 0, y: 0.8, z: over < 1 ? -3 : 0 };
    }
    travelled += v / 60;
    const oldY = state.position.y;
    state.position = { x, y: height, z: -travelled };
    state.linearVelocity = { x: 0, y: k === 1 ? 0 : (height - oldY) * 60, z: -v };
    state.forwardSpeed = v;
    state.speedKmh = v * 3.6;
    state.steer = steer;
    turn.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ'));
    state.rotation = { x: turn.x, y: turn.y, z: turn.z, w: turn.w };
    // Lean about the tyres, not about the middle of the box.
    if (lean !== 0 && !isThrown) {
      const up = v1.set(0, rest, 0).applyQuaternion(turn);
      state.position = { x: x + up.x, y: up.y, z: -travelled };
    }
    state.wheels.forEach((w, i) => {
      const spread = isWide ? Math.sin(t * 17 + i * 1.7) * 0.02 : 0;
      w.localPosition.y = hubY + (state.isAirborne ? -0.1 * Math.min(1, t * 5) : bump + spread) + (what === 'corner' && isWide ? (i % 2 ? -1 : 1) * 0.045 * k01 : 0);
      w.spinAngle -= v / 60 / spec.wheelRadius;
      w.steerAngle = i < 2 ? -steer * (isWide ? 0.3 : 0.13) * k01 : 0;
      w.isGrounded = !state.isAirborne;
      w.contactPoint = { x: x + w.localPosition.x, y: 0, z: -travelled + w.localPosition.z };
      w.isDetached = lost.has(i) && k > spanHits * 0.85;
      w.health = 1 - Math.min(0.7, damage.totaledPercent / 120);
    });
    while (next < hits.length && k >= (spanHits * (next + 1)) / hits.length) {
      const [zone, share, local] = hits[next++]!;
      hit(s, zone, share * total, local);
    }
    damage.isWrecked = damage.totaledPercent >= 99.5;
    if (isThrown && k === throwAt) {
      let seed = 3 + ids.indexOf(id);
      const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
      view.root.updateMatrixWorld();
      s.doll = new StickRagdoll(view['driver']['pose'], view.root, new THREE.Vector3(0.9, 4.1, -speed * 0.92), () => [rnd() * 3, rnd() * 3.4, rnd() * 3.4]);
    }
    if (s.doll) {
      s.doll.step();
      Object.assign(state.rider!, { isThrown: true, parts: s.doll.parts });
    }
    const t0 = performance.now();
    view.update(1 / 60, state, damage);
    const ms = performance.now() - t0;
    cost.updateMax = Math.max(cost.updateMax, ms);
    cost.updateMean += ms;
    cost.frames++;
  }
}

function build(id: RideModelId, x: number): Stage {
  const t0 = performance.now();
  const view = new MachineView(id);
  cost.build = Math.max(cost.build, performance.now() - t0);
  const kmh = num('speed', what === 'garage' ? 0 : Math.round(RIDE_CATALOG[id].topSpeedKmh * (what === 'ride' ? 0.62 : what === 'wreck' ? 0.3 : 0.42)));
  const state = makeState(id, x, kmh);
  const damage: DamageState = { totaledPercent: 0, zones: { front: 0, rear: 0, left: 0, right: 0, roof: 0, wheels: 0 }, isWrecked: false, steeringPull: 0, enginePowerFactor: 1 } as unknown as DamageState;
  scene.add(view.root, view.effects);
  view.showStatic({ position: { x, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }, RIDE_CATALOG[id].stock);
  return { view, state, damage, events: [], doll: null, x };
}

let leak: Record<string, unknown> | null = null;
if (params.has('cycles')) {
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.set(3, 2, -4);
  camera.lookAt(0, 0.8, 0);
  const memory = (): number[] => [renderer.info.memory.geometries, renderer.info.memory.textures, renderer.info.programs?.length ?? 0];
  const readings: number[][] = [];
  for (let i = 0; i < num('cycles', 5); i++) {
    const s = build(ids[i % ids.length]!, 0);
    hit(s, 'front', 20, { x: 0, y: 0, z: -0.8 });
    s.view.update(1 / 60, s.state, s.damage);
    s.view.update(1 / 60, s.state, s.damage);
    renderer.render(scene, camera);
    s.view.dispose();
    readings.push(memory());
  }
  renderer.render(scene, camera);
  leak = { first: readings[0], last: memory() };
}

const isRow = params.has('row');
const stages = ids.map((id, i) => build(id, isRow ? (i - (ids.length - 1) / 2) * 1.75 : i * 24));
if (what !== 'garage') for (const s of stages) run(s);

// ---------------------------------------------------------------- checks

const checks: Record<string, unknown> = {};
const machineMesh = (view: MachineView): THREE.SkinnedMesh => view.root.getObjectByName('ride-machine') as THREE.SkinnedMesh;
const snapshot = (view: MachineView): Float32Array[] => ['position', 'normal', 'aWear'].map((n) => (machineMesh(view).geometry.getAttribute(n).array as Float32Array).slice());
const worst = (a: Float32Array[], b: Float32Array[]): number => Math.max(...a.map((x, i) => x.reduce((m, v, k) => Math.max(m, Math.abs(v - b[i]![k]!)), 0)));

if (params.has('tumble')) {
  const count = num('tumble', 40);
  for (const s of stages) {
    const { x, y, z } = RIDE_CATALOG[s.view.modelId].halfExtents;
    let seed = 5;
    const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let left = count;
    let [sum, max, frames] = [0, 0, 0];
    for (let k = 0; left > 0 || k < 90; k++) {
      turn.setFromEuler(euler.set(Math.sin(k * 0.02) * 0.4, 0, k * 0.16));
      s.state.rotation = { x: turn.x, y: turn.y, z: turn.z, w: turn.w };
      s.state.position.y = y + 0.8 + Math.abs(Math.sin(k * 0.13));
      const t0 = performance.now();
      if (k % 4 === 0) for (let h = 0; h < 3 && left > 0; h++, left--) {
        const zone = (['roof', 'left', 'right', 'front', 'rear', 'roof'] as const)[Math.floor(rnd() * 6)]!;
        hit(s, zone, 1.2 + rnd() * 5, { x: zone === 'left' ? -x : zone === 'right' ? x : (rnd() * 2 - 1) * x, y: zone === 'roof' ? y : (rnd() * 1.4 - 0.7) * y, z: zone === 'front' ? -z : zone === 'rear' ? z : (rnd() * 2 - 1) * z });
      }
      s.view.update(1 / 60, s.state, s.damage);
      const ms = performance.now() - t0;
      sum += ms;
      frames++;
      max = Math.max(max, ms);
    }
    checks[`tumble ${s.view.modelId}`] = `${(sum / frames).toFixed(2)} ms mean, ${max.toFixed(1)} worst`;
  }
}
if (params.has('replay')) {
  for (const s of stages) {
    s.view.update(1 / 60, s.state, s.damage);
    for (let i = 0; i < 40; i++) s.view.update(1 / 60, s.state, s.damage);
    const before = snapshot(s.view);
    s.view.repair();
    const t0 = performance.now();
    for (const e of s.events) if (e.damagePoints > 0.05) s.view.applyImpact(e);
    s.view.update(1 / 60, s.state, s.damage);
    const ms = performance.now() - t0;
    const after = snapshot(s.view);
    const owner = machineMesh(s.view).geometry.getAttribute('skinIndex');
    const names = new Map([...s.view['machine'].bones].map(([n, i]) => [i, n]));
    const where = new Set<string>();
    before[0]!.forEach((v, k) => Math.abs(v - after[0]![k]!) > 1e-4 && where.add(names.get(owner.getX(Math.floor(k / 3))) ?? '?'));
    checks[`replay ${s.view.modelId}`] = `${s.events.length} impacts in ${ms.toFixed(1)} ms, off by ${(worst([before[0]!], [after[0]!]) * 1000).toFixed(3)} mm (${[...where].join(' ')}), normals ${worst([before[1]!], [after[1]!]).toFixed(3)}, wear ${worst([before[2]!], [after[2]!]).toFixed(3)}`;
  }
}
if (params.has('repair')) {
  for (const s of stages) {
    s.view.repair();
    s.view.showStatic({ position: { x: s.x, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }, RIDE_CATALOG[s.view.modelId].stock);
    const fresh = new MachineView(s.view.modelId);
    fresh.showStatic({ position: { x: s.x, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }, RIDE_CATALOG[s.view.modelId].stock);
    const bones = (v: MachineView): Float32Array[] => ['palette', 'riderPalette'].map((k) => new Float32Array(v[k as 'palette'].matrices.flatMap((m) => m.elements)));
    checks[`repair ${s.view.modelId}`] = `mesh ${worst(snapshot(s.view), snapshot(fresh))}, bones ${worst(bones(s.view), bones(fresh)).toExponential(1)}`;
    fresh.dispose();
  }
}

// ---------------------------------------------------------------- pictures

const triangles = (view: MachineView): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const g of [view.root, view.effects]) g.traverse((o) => {
    if (o instanceof THREE.Mesh) out[o.name || o.type] = ((o.geometry.index?.count ?? 0) / 3) * (o instanceof THREE.InstancedMesh ? o.count : 1);
  });
  return out;
};

const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 600);
if (params.has('from')) {
  const triple = (k: string, d: string): V3 => (params.get(k) ?? d).split(',').map(Number) as unknown as V3;
  VIEWS['custom'] = { from: triple('from', ''), at: triple('at', '0,0.8,0'), fov: num('fov', 38) };
}
const views = (params.get('view') ?? (params.has('from') ? 'custom' : 'front34')).split(',');

function aim(s: Stage, name: string, aspect: number): void {
  const { view } = s;
  const isMounted = name === 'cockpit' || name === 'hood';
  view.setCockpitView(name === 'cockpit');
  if (views.includes('cockpit')) view.update(1e-4, s.state, s.damage);
  camera.aspect = aspect;
  if (isMounted) {
    const mount = view.mounts[name];
    const m = new THREE.Matrix4().lookAt(mount.eye, mount.target, new THREE.Vector3(0, 1, 0));
    camera.near = name === 'cockpit' ? 0.06 : 0.12;
    camera.fov = num('fov', mount.fov);
    camera.position.copy(mount.eye).applyMatrix4(view.root.matrixWorld);
    camera.quaternion.copy(view.root.quaternion).multiply(new THREE.Quaternion().setFromRotationMatrix(m));
    camera.quaternion.multiply(turn.setFromEuler(euler.set(num('tilt', 0) * RAD, -num('yaw', 0) * RAD, 0, 'YXZ')));
  } else {
    const v = VIEWS[name]!;
    const spot = new THREE.Vector3().copy(s.state.position as THREE.Vector3).setY(0);
    let spread = 1;
    if (s.doll) {
      const { pelvis } = s.doll.at;
      const share = num('focus', 0.62);
      spread = share % 1 === 0 ? 1 : 1 + spot.distanceTo(pelvis) * 0.16;
      spot.lerp(v1.copy(pelvis).setY(Math.max(0, pelvis.y - 0.8)), share);
    } else if (s.state.isAirborne) spot.y = s.state.position.y - 0.4;
    const k = spread / num('zoom', 1);
    const at = v.at ?? [0, s.doll ? 0.5 : 0.82, 0];
    camera.near = 0.1;
    camera.fov = params.has('fov') && !params.has('from') ? num('fov', 38) : v.fov ?? 38;
    camera.position.set(at[0] + (v.from[0] - at[0]) * k, Math.max(0.15, at[1] + (v.from[1] - at[1]) * k), at[2] + (v.from[2] - at[2]) * k).add(spot);
    camera.lookAt(v1.set(...at).add(spot));
  }
  camera.updateProjectionMatrix();
  sun.target.position.copy(view.root.position);
  if (s.doll) sun.target.position.lerp(s.doll.at.pelvis, 0.5);
  sun.position.copy(sun.target.position).add(SUN);
}

let main = { calls: 0, triangles: 0 };
function draw(): void {
  const tiles = isRow ? [[stages[0]!, 'row'] as const] : ids.length > 1 ? stages.map((s) => [s, views[0]!] as const) : views.map((v) => [stages[0]!, v] as const);
  const cols = tiles.length > 4 ? 3 : tiles.length > 1 ? 2 : 1;
  const rows = Math.ceil(tiles.length / cols);
  const [w, h] = [Math.floor(innerWidth / cols), Math.floor(innerHeight / rows)];
  look?.adopt(scene);
  const paper = document.createElement('canvas');
  if (look) Object.assign(paper, { width: innerWidth, height: innerHeight });
  tiles.forEach(([s, name], i) => {
    for (const other of stages) other.view.root.visible = other.view.effects.visible = isRow || other === s;
    if (name === 'row') {
      camera.fov = 17;
      camera.aspect = w / h;
      const back = params.get('view') === 'rear34' ? 1 : -1;
      camera.position.set(6.5, 3.1, 13 * back);
      camera.lookAt(0.35, 0.85, 0);
      camera.updateProjectionMatrix();
      Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8 });
      sun.position.copy(SUN);
    } else aim(s, name, w / h);
    const [x, y] = [(i % cols) * w, innerHeight - (Math.floor(i / cols) + 1) * h];
    if (look) {
      // The look fills the whole canvas, so draw the tiles one at a time and paste them up.
      renderer.setSize(w, h, false);
      look.render(scene, camera);
      paper.getContext('2d')!.drawImage(renderer.domElement, (i % cols) * w, Math.floor(i / cols) * h, w, h);
      return;
    }
    renderer.setScissorTest(true);
    renderer.setViewport(x, y, w, h);
    renderer.setScissor(x, y, w, h);
    renderer.render(scene, camera);
    if (i > 0) return;
    // Again without the shadow pass, for the count that matters, less the ground and its lines.
    renderer.shadowMap.autoUpdate = false;
    renderer.render(scene, camera);
    main = { calls: renderer.info.render.calls - 2, triangles: renderer.info.render.triangles - 2 - 3600 };
    renderer.shadowMap.autoUpdate = true;
  });
  if (look) {
    paper.style.cssText = 'position:fixed;inset:0;width:100%;height:100%';
    document.body.append(paper);
  }
}
draw();

Object.assign(window, {
  __ready: {
    main,
    triangles: Object.fromEntries(stages.map((s) => [s.view.modelId, triangles(s.view)])),
    cost: { build: +cost.build.toFixed(0), impact: +cost.impact.toFixed(2), update: cost.frames ? `${(cost.updateMean / cost.frames).toFixed(2)} mean, ${cost.updateMax.toFixed(1)} worst` : null },
    checks,
    leak,
  },
});
