/**
 * Car viewer. Query parameters:
 *   car=<modelId>            which car (default 86_coupe)
 *   lineup=1 | fleet         the cars, or the big ones, in a row
 *   jack=deg troll=deg       bend at the hitch, and roll of the trailer; loose=1 lets go of it
 *   thits=zone:pts:x:y:z,..  hits on the trailer, in its own space
 *   look=1                   drawn with the game's inked look
 *   view=a,b,...             one or more of the VIEWS below, tiled; with lineup=1, view=cockpit|hood tiles all six
 *   view=cockpit | hood      the car's own camera mounts
 *   from=x,y,z&at=x,y,z&fov  free camera instead of a named view
 *   ride=<m>                 ride height override
 *   damage=<0..100>          drive through a scripted run of hits adding up to this total
 *   hits=zone:pts:x:y:z,...  or spell the hits out (x, y, z in chassis space, zone may be omitted fields)
 *   speed=<km/h>&t=<s>       speed, and seconds simulated before the picture (default 60, 1.6)
 *   after=<s>                time between the last hit and the picture (default 0.45)
 *   brake, steer, slip, heat, reverse, air, lost=<wheel indices>, health, surface
 *   roll, pitch=<deg>        attitude for the last moments of the run
 *   tumble=<n>               n solid hits, three to a frame, while rolling; reports the cost per frame
 *   replay=1                 repair, feed every impact back in one go, and compare with the original wreck
 *   yaw, tilt, fov=<deg>     turn the driver's head, or zoom in, to inspect a corner
 *   gear, rpm, handbrake     instrument readings
 *   mods=slot:id,slot:id     modifications fitted
 *   boost=1                  nitrous open for the whole run; pops=1 lifts off the gas just before the picture
 *   tear=<part id>,...|all   parts knocked off `torn` seconds before the picture (default 0.35); blast=<0..1> with an explosion
 *   repair=1                 repair after all that, and compare every buffer with a new car's
 *   times=1                  milliseconds each vehicle takes to load: [shapes, view]
 *   cycles=<n>               create/render/dispose n cars first and report leaks
 */
import * as THREE from 'three';
import { createRenderer } from '../src/core/renderer.ts';
import { resolveVehicle } from '../src/mods/index.ts';
import type { DamageState, DamageZone, ImpactEvent, LostPartEvent, ModLoadout, SurfaceKind, Vec3, CarModelId, VehicleState, WheelState } from '../src/shared/contract.ts';
import { createLook } from '../src/look/index.ts';
import { FLEET_CATALOG } from '../src/shared/fleet-catalog.ts';
import { restHubY, stockConfig, VEHICLE_ORDER, specOf } from '../src/shared/vehicle-catalog.ts';
import type { VehicleView } from '../src/shared/view-contract.ts';
import { blueprintFor } from '../src/vehicles/cars/index.ts';
import { createVehicleView } from '../src/vehicles/index.ts';

const params = new URLSearchParams(location.search);
const num = (k: string, d: number): number => Number(params.get(k) ?? d);
const renderer = createRenderer(document.getElementById('app')!);
const scene = new THREE.Scene();

const VIEWS: Record<string, { from: [number, number, number]; at?: [number, number, number]; fov?: number }> = {
  front34: { from: [3.6, 1.5, -5.0] },
  front34l: { from: [-3.6, 1.5, -5.0] },
  rear34: { from: [3.8, 1.7, 5.0] },
  rear34l: { from: [-3.8, 1.7, 5.0] },
  side: { from: [8.4, 0.9, 0], fov: 32 },
  sidel: { from: [-8.4, 0.9, 0], fov: 32 },
  front: { from: [0, 0.9, -8.4], fov: 26 },
  rear: { from: [0, 0.9, 8.4], fov: 26 },
  top: { from: [0.01, 9, 0], fov: 32 },
  chase: { from: [0, 2.6, 7.2], at: [0, 0.6, -1.5], fov: 62 },
  low: { from: [2.6, 0.45, -3.6], fov: 46 },
  under: { from: [2.5, -1.8, -3.5], fov: 50 },
  nose: { from: [1.5, 1.0, -3.6], at: [0.2, 0.5, -1.8], fov: 38 },
  tail: { from: [1.7, 1.2, 3.8], at: [0.2, 0.6, 1.8], fov: 38 },
  cabin: { from: [3.0, 1.7, -1.6], at: [0, 0.8, 0.1], fov: 40 },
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
          float cloud = smoothstep(0.5,0.9,sin(d.x*6.0+d.z*3.0)*0.5+0.5) * smoothstep(0.1,0.25,d.y) * smoothstep(0.6,0.35,d.y);
          c = mix(c, vec3(1.05), cloud*0.6);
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
  dome.geometry.dispose();
  (dome.material as THREE.Material).dispose();
  return target.texture;
}

scene.environment = skyEnvironment();
scene.background = new THREE.Color(0x9fc6e8);

const sun = new THREE.DirectionalLight(0xfff3df, 2.6);
sun.position.set(6, 9, -5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 30 });
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x6d7076, roughness: 0.95 }),
);
ground.receiveShadow = true;
scene.add(ground);

if (params.has('from')) {
  const triple = (k: string, d: string): [number, number, number] => (params.get(k) ?? d).split(',').map(Number) as [number, number, number];
  VIEWS['custom'] = { from: triple('from', ''), at: triple('at', '0,0.6,0'), fov: Number(params.get('fov') ?? 38) };
}
const views = (params.get('view') ?? (params.has('from') ? 'custom' : 'front34')).split(',');
const lineup = params.has('lineup');
const isFleet = params.get('lineup') === 'fleet';
const look = params.has('look') ? createLook(renderer) : null;
const isMounted = (name: string): name is 'cockpit' | 'hood' => name === 'cockpit' || name === 'hood';
/** Lane lines out to the horizon, to judge what the driver can see. */
if (views.some(isMounted)) {
  const line = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.14, 3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf4f4f0 }), 240);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 240; i++) line.setMatrixAt(i, m.makeTranslation((i % 4) * 3.6 - 5.4, 0.01, 60 - Math.floor(i / 4) * 6));
  line.frustumCulled = false;
  scene.add(line);
  // The track's own daylight.
  sun.intensity = 3.9;
  scene.add(new THREE.HemisphereLight(0xdcebfb, 0xc7a578, 1.7));
}
const mods = Object.fromEntries((params.get('mods') ?? '').split(',').filter(Boolean).map((pair) => pair.split(':'))) as ModLoadout;
const cars: VehicleView[] = [];
const gap = isFleet ? 3.6 : 2.9;
const ids: CarModelId[] = isFleet ? (Object.keys(FLEET_CATALOG).slice(0, num('count', 8)) as CarModelId[]) : lineup ? [...VEHICLE_ORDER] : [(params.get('car') as CarModelId) ?? '86_coupe'];
const started = performance.now();
ids.forEach((id, i) => {
  const car = createVehicleView(id, mods);
  const { config } = resolveVehicle({ ...stockConfig(id), mods, ...(params.has('ride') ? { rideHeight: Number(params.get('ride')) } : {}) });
  const x = lineup ? (i - (ids.length - 1) / 2) * gap : 0;
  car.showStatic({ position: { x, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }, config);
  scene.add(car.root, car.effects);
  cars.push(car);
});
const buildMs = performance.now() - started;
/** `times=1`: what each vehicle costs to load once the engine is warm: its shapes, then its view. */
const times: Record<string, number[]> = {};
if (params.has('times')) {
  for (const id of [...VEHICLE_ORDER, ...(Object.keys(FLEET_CATALOG) as CarModelId[])]) {
    if (times[id]) continue;
    const t0 = performance.now();
    blueprintFor(id);
    const t1 = performance.now();
    createVehicleView(id).dispose();
    times[id] = [t1 - t0, performance.now() - t1].map(Math.round);
  }
}
if (lineup) Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11 });

/** Triangles per mesh, instances included. */
const breakdown: Record<string, number> = {};
for (const car of cars) {
  for (const g of [car.root, car.effects]) {
    g.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const n = (o.geometry.index?.count ?? 0) / 3;
      const label = o.name || o.type;
      breakdown[label] = (breakdown[label] ?? 0) + n * (o instanceof THREE.InstancedMesh ? o.count : 1);
    });
  }
}

const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 500);
const first = specOf(ids[0]!);
const ride = lineup ? 0 : first.stock.rideHeight;
const middle = lineup ? 0.6 : first.halfExtents.y + ride;
/** The named views are set up for a car; stand further back from anything longer. */
const big = lineup ? 1 : Math.max(1, (first.halfExtents.z + (first.trailer?.halfExtents.z ?? 0) * 0.85) / 2.4);
if (big > 1) Object.assign(sun.shadow.camera, { left: -5 * big, right: 5 * big, top: 5 * big, bottom: -5 * big, far: 30 * big });
if (big > 1) sun.position.multiplyScalar(big);

/** Same placement as the game's camera rig. */
function mountCamera(car: VehicleView, name: 'cockpit' | 'hood', aspect: number): void {
  for (const c of cars) c.setCockpitView(c === car && name === 'cockpit');
  const mount = car.mounts[name];
  const look = new THREE.Matrix4().lookAt(mount.eye as THREE.Vector3, mount.target as THREE.Vector3, new THREE.Vector3(0, 1, 0));
  camera.near = name === 'cockpit' ? 0.06 : 0.12;
  camera.fov = num('fov', mount.fov);
  camera.aspect = aspect;
  camera.position.copy(mount.eye).applyQuaternion(car.root.quaternion).add(car.root.position);
  const head = new THREE.Euler((num('tilt', 0) * Math.PI) / 180, (-num('yaw', 0) * Math.PI) / 180, 0, 'YXZ');
  camera.quaternion.copy(car.root.quaternion).multiply(new THREE.Quaternion().setFromRotationMatrix(look)).multiply(new THREE.Quaternion().setFromEuler(head));
  camera.updateProjectionMatrix();
}

/** Put the camera at one of the VIEWS, or a mount. */
function aim(name: string, aspect: number): void {
  if (isMounted(name)) return mountCamera(cars[0]!, name, aspect);
  const v = lineup
    ? { front34: { from: [9, 4.6, -15], fov: 28 }, rear34: { from: [9, 4.6, 15], fov: 28 }, front: { from: [0, 2.2, -19], fov: 24 }, rear: { from: [0, 2.2, 19], fov: 24 } }[name as 'front34'] ?? VIEWS[name]!
    : VIEWS[name]!;
  camera.aspect = aspect;
  camera.near = 0.1;
  camera.fov = ('fov' in v && v.fov) || 38;
  camera.position.set(...(v.from as [number, number, number]));
  const isNamed = name !== 'custom';
  // Middle of a tractor and its trailer.
  const back = isNamed && first.trailer && !lineup ? first.trailer.hitch.z - first.trailer.pin.z - 2 : 0;
  if (isNamed) camera.position.multiplyScalar(isFleet ? 2 : big);
  camera.position.z += back;
  if (name !== 'under') camera.position.y += middle - 0.75;
  const at = 'at' in v && v.at ? (v.at as number[]) : [0, middle - 0.08, 0];
  camera.lookAt(at[0]! * (isNamed ? big : 1), at[1]!, at[2]! * (isNamed ? big : 1) + back);
  camera.updateProjectionMatrix();
}

/** The look fills the whole canvas, so draw the tiles one at a time and paste them up. */
function drawInked(l: ReturnType<typeof createLook>): { calls: number; triangles: number } {
  const cols = Math.ceil(Math.sqrt(views.length));
  const rows = Math.ceil(views.length / cols);
  const [w, h] = [Math.floor(innerWidth / cols), Math.floor(innerHeight / rows)];
  const paper = document.createElement('canvas');
  Object.assign(paper, { width: innerWidth, height: innerHeight });
  l.adopt(scene);
  renderer.setSize(w, h, false);
  views.forEach((name, i) => {
    aim(name, w / h);
    l.render(scene, camera);
    paper.getContext('2d')!.drawImage(renderer.domElement, (i % cols) * w, Math.floor(i / cols) * h, w, h);
  });
  paper.style.cssText = 'position:fixed;inset:0;width:100%;height:100%';
  document.body.append(paper);
  return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
}

function draw(): { calls: number; triangles: number } {
  const w = innerWidth;
  const h = innerHeight;
  let stats = { calls: 0, triangles: 0 };
  if (look) return drawInked(look);
  renderer.setScissorTest(true);
  const mounted = views.find(isMounted);
  if (mounted) {
    ground.visible = true;
    const tiles = lineup ? cars : views.map(() => cars[0]!);
    const cols = Math.ceil(Math.sqrt(tiles.length));
    const rows = Math.ceil(tiles.length / cols);
    tiles.forEach((car, i) => {
      const name = lineup ? mounted : (views[i] as 'cockpit');
      const [vw, vh] = [Math.floor(w / cols), Math.floor(h / rows)];
      const [x, y] = [(i % cols) * vw, h - (Math.floor(i / cols) + 1) * vh];
      renderer.setViewport(x, y, vw, vh);
      renderer.setScissor(x, y, vw, vh);
      mountCamera(car, name, vw / vh);
      renderer.render(scene, camera);
      stats = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    });
    return stats;
  }
  const cols = lineup ? 1 : Math.ceil(Math.sqrt(views.length));
  const rows = Math.ceil(views.length / cols);
  views.forEach((name, i) => {
    const vw = Math.floor(w / cols);
    const vh = Math.floor(h / rows);
    const x = (i % cols) * vw;
    const y = h - (Math.floor(i / cols) + 1) * vh;
    renderer.setViewport(x, y, vw, vh);
    renderer.setScissor(x, y, vw, vh);
    aim(name, vw / vh);
    ground.visible = name !== 'under';
    renderer.render(scene, camera);
    stats = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
  });
  return stats;
}

// ---------------------------------------------------------------- scripted driving

interface Hit {
  zone: DamageZone;
  points: number;
  local: Vec3;
}

const NORMALS: Record<DamageZone, [number, number, number]> = {
  front: [0, 0, 1],
  rear: [0, 0, -1],
  left: [1, 0, 0],
  right: [-1, 0, 0],
  roof: [0, -1, 0],
  wheels: [0, 1, 0],
};

function scriptedHits(id: CarModelId, total: number): Hit[] {
  const { x, y, z } = specOf(id).halfExtents;
  // Shares of the total, roughly what a bad run down the hill looks like.
  const plan: [DamageZone, number, Vec3][] = [
    ['front', 0.05, { x: x * 0.7, y: -y * 0.3, z: -z }],
    ['right', 0.1, { x, y: -y * 0.1, z: -z * 0.35 }],
    ['front', 0.22, { x: x * 0.55, y: -y * 0.2, z: -z }],
    ['left', 0.12, { x: -x, y: -y * 0.05, z: z * 0.1 }],
    ['wheels', 0.08, { x: 0, y: -y, z: -z * 0.7 }],
    ['rear', 0.14, { x: -x * 0.5, y: -y * 0.1, z }],
    ['roof', 0.1, { x: x * 0.4, y, z: -z * 0.05 }],
    ['front', 0.19, { x: -x * 0.3, y: 0, z: -z }],
  ];
  return plan.map(([zone, share, local]) => ({ zone, points: share * total, local }));
}

function parseHits(text: string): Hit[] {
  return text.split(',').map((h) => {
    const [zone, points, x, y, z] = h.split(':');
    return { zone: zone as DamageZone, points: Number(points), local: { x: Number(x), y: Number(y), z: Number(z) } };
  });
}

const cost = { impactFirst: 0, impactMean: 0, impactMax: 0, updateMean: 0, updateMax: 0 };
const lostParts: LostPartEvent[] = [];
const played: { car: VehicleView; events: ImpactEvent[]; state: VehicleState; damage: DamageState }[] = [];

function drive(car: VehicleView): void {
  const id = car.modelId;
  const fitted = resolveVehicle({ ...stockConfig(id), mods, ...(params.has('ride') ? { rideHeight: num('ride', 0) } : {}) });
  const { spec } = fitted;
  const { rideHeight } = fitted.config;
  const speed = num('speed', 60) / 3.6;
  const seconds = num('t', 1.6);
  const after = num('after', 0.45);
  const surface = (params.get('surface') ?? 'asphalt') as SurfaceKind;
  const lost = new Set((params.get('lost') ?? '').split(',').filter(Boolean).map(Number));
  const hubY = restHubY(spec, rideHeight);
  const baseX = car.root.position.x;
  const wheels = [0, 1, 2, 3].map((i): WheelState => ({
    localPosition: { x: ((i % 2 ? 1 : -1) * spec.trackWidth) / 2, y: hubY, z: (spec.axleOffset ?? 0) + ((i < 2 ? -1 : 1) * spec.wheelbase) / 2 },
    steerAngle: i < 2 ? -num('steer', 0) * 0.5 : 0,
    spinAngle: 0,
    isGrounded: !params.has('air'),
    compression: 0.5,
    slip: num('slip', 0),
    health: num('health', 1),
    isDetached: false,
    contactPoint: { x: 0, y: 0, z: 0 },
    surface,
  })) as [WheelState, WheelState, WheelState, WheelState];
  const state: VehicleState = {
    position: { x: baseX, y: spec.halfExtents.y + rideHeight + num('air', 0), z: speed * seconds },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    linearVelocity: { x: 0, y: 0, z: -speed },
    angularVelocity: { x: 0, y: 0, z: 0 },
    forwardSpeed: speed,
    speedKmh: speed * 3.6,
    gear: params.has('reverse') ? -1 : num('gear', 3),
    rpm01: num('rpm', 0.5),
    throttle: 0.5,
    brake: num('brake', 0),
    steer: num('steer', 0),
    handbrake: params.has('handbrake'),
    brakeHeat01: num('heat', 0),
    isAirborne: params.has('air'),
    airTimeSeconds: 0,
    isUpsideDown: false,
    isBoosting: params.has('boost'),
    nitrous01: 0.5,
    wheels,
  };
  const attitude = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const rig = spec.trailer;
  const bend = new THREE.Quaternion();
  const hitch = new THREE.Vector3();
  if (rig) {
    const hub = -rig.halfExtents.y - 1.2 + rig.wheelRadius;
    state.trailer = {
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      linearVelocity: { x: 0, y: 0, z: -speed },
      angularVelocity: { x: 0, y: 0, z: 0 },
      isHitched: true,
      wheels: [-1, 1].map((side) => ({ ...wheels[2], localPosition: { x: (side * rig.trackWidth) / 2, y: hub, z: rig.axleZ }, steerAngle: 0, isDetached: false })) as [WheelState, WheelState],
    };
  }
  const trailerHits = params.has('thits') ? parseHits(params.get('thits')!) : [];
  let nextTrailer = 0;
  const poseTrailer = (f: number): void => {
    if (!rig || !state.trailer) return;
    const s = state.trailer;
    bend.setFromEuler(euler.set(0, (num('jack', 0) * f * Math.PI) / 180, (num('troll', 0) * f * Math.PI) / 180));
    hitch.copy(rig.hitch).applyQuaternion(attitude).add(state.position);
    const pin = new THREE.Vector3().copy(rig.pin).applyQuaternion(bend);
    Object.assign(s.position, { x: hitch.x - pin.x, y: hitch.y - pin.y + Math.sin((Math.abs(num('troll', 0)) * f * Math.PI) / 180) * 0.4, z: hitch.z - pin.z });
    Object.assign(s.rotation, { x: bend.x, y: bend.y, z: bend.z, w: bend.w });
    s.isHitched = !(params.has('loose') && f > 0.8);
  };
  const tear = params.get('tear');
  const tornAt = seconds - num('torn', 0.35);
  const zones: Record<DamageZone, number> = { front: 0, rear: 0, left: 0, right: 0, roof: 0, wheels: 0 };
  const damage = { totaledPercent: 0, zones, isWrecked: false, steeringPull: 0, enginePowerFactor: 1 };
  const hits = params.has('hits') ? parseHits(params.get('hits')!) : params.has('damage') ? scriptedHits(id as CarModelId, num('damage', 0)) : [];
  const steps = Math.round(seconds * 60);
  const span = Math.max(0.1, seconds - after);
  let next = 0;
  const events: ImpactEvent[] = [];
  played.push({ car, events, state, damage: damage as DamageState });
  for (let k = 1; k <= steps; k++) {
    const t = k / 60;
    state.position.z = speed * (seconds - t);
    if (params.has('roll') || params.has('pitch')) {
      // Swing over to the asked-for attitude during the run, then hold it.
      const f = Math.min(1, t / (seconds * 0.7));
      attitude.setFromEuler(euler.set((num('pitch', 0) * f * Math.PI) / 180, 0, (num('roll', 0) * f * Math.PI) / 180));
      Object.assign(state.rotation, { x: attitude.x, y: attitude.y, z: attitude.z, w: attitude.w });
      state.isUpsideDown = Math.abs(num('roll', 0) * f) > 90;
    }
    wheels.forEach((w, i) => {
      w.spinAngle = -(t * speed) / spec.wheelRadius;
      w.contactPoint = { x: baseX + w.localPosition.x, y: 0, z: state.position.z + w.localPosition.z };
      if (lost.has(i) && t > span - 0.1) w.isDetached = true;
    });
    state.throttle = params.has('pops') && t > seconds - 0.12 ? 0 : 0.8;
    if (tear && t >= tornAt && t - 1 / 60 < tornAt) {
      const chosen = fitted.parts.filter((part) => tear === 'all' || tear.split(',').includes(part.id));
      for (const part of chosen) {
        const event: LostPartEvent = {
          partId: part.id,
          worldPoint: { x: state.position.x + part.position.x, y: state.position.y + part.position.y, z: state.position.z + part.position.z },
          velocity: { x: part.position.x * 2.5, y: 2.6 + part.position.y, z: -speed * 0.85 + part.position.z },
          ...(params.has('blast') ? { blast01: num('blast', 1) } : {}),
        };
        lostParts.push(event);
        car.losePart(event);
      }
    }
    poseTrailer(Math.min(1, t / (seconds * 0.7)));
    while (nextTrailer < trailerHits.length && t >= (span * (nextTrailer + 1)) / trailerHits.length) {
      const h = trailerHits[nextTrailer++]!;
      zones.rear += h.points;
      damage.totaledPercent += h.points;
      const s = state.trailer!;
      const n = NORMALS[h.zone];
      const world = new THREE.Vector3().copy(h.local).applyQuaternion(bend).add(s.position);
      const event: ImpactEvent = { body: 'trailer', kind: 'crash', zone: h.zone, wheelIndex: null, severity: Math.min(1, h.points / 12 + 0.1), damagePoints: h.points, worldPoint: { x: world.x, y: world.y, z: world.z }, worldNormal: { x: n[0], y: n[1], z: n[2] }, localPoint: h.local, surface: 'metal' };
      events.push(event);
      car.applyImpact(event);
    }
    while (next < hits.length && t >= (span * (next + 1)) / hits.length) {
      const h = hits[next++]!;
      zones[h.zone] += h.points;
      damage.totaledPercent += h.points;
      damage.isWrecked = damage.totaledPercent >= 99.9;
      const n = NORMALS[h.zone];
      const event: ImpactEvent = {
        kind: h.zone === 'wheels' ? 'landing' : (params.get('kind') as ImpactEvent['kind']) ?? 'crash',
        zone: h.zone,
        wheelIndex: null,
        severity: Math.min(1, h.points / 25 + 0.05),
        damagePoints: h.points,
        worldPoint: { x: state.position.x + h.local.x, y: state.position.y + h.local.y, z: state.position.z + h.local.z },
        worldNormal: { x: n[0], y: n[1], z: n[2] },
        localPoint: h.local,
        surface: h.zone === 'front' ? 'concrete' : 'metal',
      };
      events.push(event);
      const t0 = performance.now();
      car.applyImpact(event);
      const ms = performance.now() - t0;
      // The first one includes compiling the code, so keep it apart.
      if (cost.impactFirst === 0) cost.impactFirst = ms;
      else {
        cost.impactMax = Math.max(cost.impactMax, ms);
        cost.impactMean += ms / hits.length;
      }
    }
    const t0 = performance.now();
    car.update(1 / 60, state, damage as DamageState);
    const ms = performance.now() - t0;
    cost.updateMax = Math.max(cost.updateMax, ms);
    cost.updateMean += ms / steps;
  }
}

const tumbleCost = { hits: 0, frames: 0, worstFrameMs: 0, meanFrameMs: 0, catchUpMs: 0, worstDriftMm: 0 };

const slowFrames: [number, number][] = [];

/** Nearest bit of cabin to the driver's eye, metres, leaving out what is posed by its own matrix. */
function eyeClearance(car: VehicleView): number {
  const g = (car.root.getObjectByName('cockpit-cabin') as THREE.Mesh).geometry;
  const at = g.getAttribute('position');
  const bone = g.getAttribute('aSurf');
  const v = new THREE.Vector3();
  let best = Infinity;
  for (let i = 0; i < at.count; i++) {
    const b = Math.round(bone.getW(i));
    if (b > 1 && b !== 5 && b !== 6 && b !== 7 && b !== 8) continue;
    best = Math.min(best, v.fromBufferAttribute(at, i).distanceTo(car.mounts.cockpit.eye as THREE.Vector3));
  }
  return best;
}

/** A long roll: solid hits from every side, three to a frame every few frames. */
function tumble({ car, events, state, damage }: (typeof played)[number], count: number): void {
  const { x, y, z } = specOf(car.modelId).halfExtents;
  let seed = 5;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const q = new THREE.Quaternion();
  const spin = new THREE.Euler();
  let left = count;
  const zones = damage.zones as Record<DamageZone, number>;
  for (let k = 0; left > 0 || k < 90; k++) {
    q.setFromEuler(spin.set(Math.sin(k * 0.02) * 0.4, 0, k * 0.16));
    Object.assign(state.rotation, { x: q.x, y: q.y, z: q.z, w: q.w });
    state.position.y = y + 0.8 + Math.abs(Math.sin(k * 0.13));
    const t0 = performance.now();
    if (k % 4 === 0) {
      for (let h = 0; h < 3 && left > 0; h++, left--) {
        const zone = (['roof', 'left', 'right', 'front', 'rear', 'roof'] as const)[Math.floor(rnd() * 6)]!;
        const local = {
          x: zone === 'left' ? -x : zone === 'right' ? x : (rnd() * 2 - 1) * x,
          y: zone === 'roof' ? y : (rnd() * 1.4 - 0.7) * y,
          z: zone === 'front' ? -z : zone === 'rear' ? z : (rnd() * 1.4 - 0.7) * z * (zone === 'roof' ? 0.3 : 1),
        };
        const points = 0.4 + rnd() * 2.6;
        zones[zone] += points;
        (damage as { totaledPercent: number }).totaledPercent = Math.min(100, damage.totaledPercent + points);
        const world = new THREE.Vector3(local.x, local.y, local.z).applyQuaternion(q).add(state.position as THREE.Vector3);
        const event: ImpactEvent = { kind: rnd() > 0.25 ? 'crash' : 'scrape', zone, wheelIndex: null, severity: 0.1 + points * 0.12, damagePoints: points, worldPoint: { x: world.x, y: 0, z: world.z }, worldNormal: { x: 0, y: 1, z: 0 }, localPoint: local, surface: 'asphalt' };
        events.push(event);
        car.applyImpact(event);
        tumbleCost.hits++;
      }
    }
    car.update(1 / 60, state, damage);
    const ms = performance.now() - t0;
    slowFrames.push([k, Number(ms.toFixed(1))]);
    tumbleCost.frames++;
    tumbleCost.meanFrameMs += ms;
    tumbleCost.worstFrameMs = Math.max(tumbleCost.worstFrameMs, ms);
  }
  tumbleCost.meanFrameMs /= tumbleCost.frames;
}

const shape = (car: VehicleView): Map<string, Float32Array> => {
  const out = new Map<string, Float32Array>();
  for (const g of [car.root, car.effects]) {
    g.traverse((o) => {
      if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && o.geometry.getAttribute('aRest')) out.set(o.name, (o.geometry.getAttribute('position').array as Float32Array).slice());
    });
  }
  return out;
};

/** Does feeding the same impacts to a repaired car rebuild the same wreck, and how long does it take? */
function replayWreck({ car, events, state, damage }: (typeof played)[number]): void {
  for (let i = 0; i < 40; i++) car.update(1 / 60, state, damage);
  const before = shape(car);
  car.repair();
  const t0 = performance.now();
  for (const e of events) car.applyImpact(e);
  for (const e of lostParts) car.losePart(e);
  car.update(1 / 60, state, damage);
  tumbleCost.catchUpMs = performance.now() - t0;
  // The interior is brought up to date a dent at a time when nobody is inside.
  for (let i = 0; i < events.length + 5; i++) car.update(1 / 60, state, damage);
  const after = shape(car);
  for (const [name, a] of before) {
    const b = after.get(name)!;
    for (let i = 0; i < a.length; i++) tumbleCost.worstDriftMm = Math.max(tumbleCost.worstDriftMm, Math.abs(a[i]! - b[i]!) * 1000);
  }
}

/** Differences between a repaired car and a factory-fresh one; empty when repair is exact. */
function differences(a: VehicleView): string[] {
  const b = createVehicleView(a.modelId, a.mods);
  b.showStatic({ position: a.root.position.clone().setY(0), rotation: a.root.quaternion }, resolveVehicle({ ...stockConfig(a.modelId), mods: a.mods }).config);
  const out: string[] = [];
  const list = (v: VehicleView): THREE.Mesh[] => {
    const l: THREE.Mesh[] = [];
    v.root.traverse((o) => o instanceof THREE.Mesh && l.push(o));
    return l;
  };
  const other = list(b);
  const mine = list(a);
  // Interiors are made at leisure, so one car may have it and the other not yet.
  const isInterior = (m: THREE.Mesh): boolean => m.name.startsWith('cockpit');
  if (mine.filter((m) => !isInterior(m)).length !== other.filter((m) => !isInterior(m)).length) out.push(`mesh count ${mine.length} vs ${other.length}`);
  b.setCockpitView(true);
  a.setCockpitView(true);
  b.setCockpitView(false);
  a.setCockpitView(false);
  other.length = mine.length = 0;
  mine.push(...list(a));
  other.push(...list(b));
  for (const m of mine) {
    const o = m.name ? other.find((x) => x.name === m.name) : undefined;
    if (!o) {
      out.push(`${m.name} missing`);
      continue;
    }
    if (o.parent!.name !== m.parent!.name && m.parent !== a.root) out.push(`${m.name} parent`);
    if (o.visible !== m.visible) out.push(`${m.name} visible`);
    if (!o.position.equals(m.position) || !o.quaternion.equals(m.quaternion) || !o.scale.equals(m.scale)) out.push(`${m.name} pose`);
    for (const [key, attr] of Object.entries(o.geometry.attributes)) {
      const mineArray = (m.geometry.attributes[key] as THREE.BufferAttribute).array;
      const theirs = (attr as THREE.BufferAttribute).array;
      if (mineArray.length !== theirs.length || mineArray.some((x, i) => x !== theirs[i])) out.push(`${m.name}.${key}`);
    }
  }
  b.dispose();
  return out;
}

if (['damage', 'hits', 'speed', 'slip', 'heat', 'brake', 'reverse', 'lost', 'steer', 'air', 'roll', 'pitch', 'tumble', 'handbrake', 'gear', 'rpm', 'boost', 'pops', 'tear'].some((k) => params.has(k))) {
  // Climb in first when that is where the picture is taken from: loose things need time to swing.
  if (views[0] === 'cockpit') for (const car of cars) car.setCockpitView(true);
  for (const car of cars) {
    drive(car);
    const run = played[played.length - 1]!;
    if (params.has('tumble')) tumble(run, num('tumble', 40));
    if (params.has('replay')) replayWreck(run);
  }
}
if (params.has('repair')) {
  for (const [i, car] of cars.entries()) {
    car.repair();
    car.showStatic({ position: { x: lineup ? (i - (ids.length - 1) / 2) * gap : 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }, resolveVehicle({ ...stockConfig(car.modelId), mods }).config);
  }
}

const repaired = params.has('repair') ? cars.flatMap(differences) : null;

let leak: unknown = null;
if (params.has('cycles')) {
  draw();
  const before = { ...renderer.info.memory, programs: renderer.info.programs?.length };
  for (let i = 0; i < num('cycles', 6); i++) {
    const car = createVehicleView(params.has('car') ? ids[0]! : VEHICLE_ORDER[i % VEHICLE_ORDER.length]!, mods);
    scene.add(car.root, car.effects);
    drive(car);
    draw();
    car.dispose();
  }
  draw();
  leak = { before, after: { ...renderer.info.memory, programs: renderer.info.programs?.length } };
}

let frames = 0;
function loop(): void {
  const stats = draw();
  if (++frames === 3 && look) Object.assign(window, { __ready: { stats, buildMs: Math.round(buildMs) } });
  else if (frames === 3) {
    // Same view again with the shadow pass held still and no ground: what the car itself costs.
    ground.visible = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setScissorTest(false);
    renderer.render(scene, camera);
    const main = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    renderer.shadowMap.autoUpdate = true;
    draw();
    const extra = {
      main,
      ...(repaired ? { repairDiffs: repaired } : {}),
      ...(views[0] === 'cockpit' ? { eyeClearance: cars.map((c) => Number(eyeClearance(c).toFixed(3))) } : {}),
      ...(slowFrames.length ? { slowest: slowFrames.sort((a, b) => b[1] - a[1]).slice(0, 8).join(' ') } : {}),
      ...(tumbleCost.hits || params.has('replay') ? { tumble: Object.fromEntries(Object.entries(tumbleCost).map(([k, x]) => [k, Number(x.toFixed(2))])) } : {}),
      ...(cost.updateMean ? { cost: Object.fromEntries(Object.entries(cost).map(([k, x]) => [k, Number(x.toFixed(2))])) } : {}),
    };
    Object.assign(window, { __ready: { ...extra, ...stats, memory: { ...renderer.info.memory }, buildMs: Math.round(buildMs), ...(params.has('times') ? { times } : {}), ...(params.has('stats') ? { breakdown } : {}), ...(leak ? { leak } : {}) } });
  }
  if (frames < 3 || params.has('live')) requestAnimationFrame(loop);
}
loop();
