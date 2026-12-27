/**
 * The riders, close up and in trouble. Query parameters:
 *   show=cast|faces|turn|run   all six side by side | six close-ups | one from all round | a ride on the real physics (default cast)
 *   ride=<modelId>             who, for `turn` and `run`; `faces` and `cast` take a comma list
 *   plot=cruise|ramp|wall|corner|wheelie   what happens in a run (default ramp)
 *   kmh, at=<m>                speed at the start, and metres to the ramp or wall
 *   times=<s>,<s>,...          moments to draw, one tile each
 *   cam=chase|front|side|face|cockpit|low   where from, in a run (default chase, as in the game)
 *   ink=0                      without the game's look, in soft light: what the materials do by themselves
 *   warm=<n>                   frames a parked rider lives through before each picture (default 40)
 *   live=1                     keep running in real time instead
 *   from=x,y,z&look=x,y,z&fov  camera for cast and faces, relative to each rider's head for faces
 */
import * as THREE from 'three';
import { createRenderer } from '../src/core/renderer.ts';
import { createLook } from '../src/look/index.ts';
import { createPhysics } from '../src/physics/index.ts';
import { rampTo, testTrack, wall } from '../src/physics/test-tracks.ts';
import type { DriverInput, RideModelId } from '../src/shared/contract.ts';
import { RIDE_CATALOG, RIDE_ORDER } from '../src/shared/ride-catalog.ts';
import { stockConfig } from '../src/shared/vehicle-catalog.ts';
import { MachineView } from '../src/vehicles/rides/ride-view.ts';
import { BONE } from '../src/vehicles/rides/rider/skeleton.ts';

type V3 = [number, number, number];
const params = new URLSearchParams(location.search);
const num = (k: string, d: number): number => Number(params.get(k) ?? d);
const triple = (k: string, d: V3): V3 => (params.get(k)?.split(',').map(Number) as V3 | undefined) ?? d;
const show = params.get('show') ?? 'cast';
const app = document.getElementById('app')!;
const renderer = createRenderer(app);
const isInked = params.get('ink') !== '0';
if (!isInked) renderer.setPixelRatio(2);
const look = isInked ? createLook(renderer) : null;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa9d3ee);
{
  const s = new THREE.Scene();
  s.background = new THREE.Color(isInked ? 0xa9c8e0 : 0x9db9cf);
  if (!isInked) {
    // A studio: one big soft window, a warm floor, and a strip of light behind.
    const card = (color: number, power: number, w: number, h: number, at: V3): void => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
      m.position.set(...at);
      m.lookAt(0, 0, 0);
      s.add(m);
    };
    card(0xfff4e2, 5, 7, 5, [6, 6, -6]);
    card(0xcfe4ff, 2.4, 4, 6, [-8, 3, 3]);
    card(0xb48a5c, 0.6, 30, 30, [0, -5, 0]);
  }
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
scene.add(sun, sun.target, new THREE.HemisphereLight(0xdcebfb, 0xc7a578, isInked ? 0.9 : 0.2));
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 600);
function draw(): void {
  if (look) look.render(scene, camera);
  else renderer.render(scene, camera);
}

const views: MachineView[] = [];
function add(id: RideModelId, x: number): MachineView {
  const view = new MachineView(id);
  scene.add(view.root, view.effects);
  view.showStatic({ position: { x, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }, RIDE_CATALOG[id].stock);
  views.push(view);
  return view;
}
const ids = (params.get('ride')?.split(',') ?? [...RIDE_ORDER]) as RideModelId[];

/** Where a rider's head is now, in the world. */
function headOf(view: MachineView, out: THREE.Vector3): THREE.Vector3 {
  return out.set(0, 1.64, 0).applyMatrix4(view['riderPalette'].matrices[BONE.head]!).applyMatrix4(view.root.matrixWorld);
}

/** Draws tiles one at a time and pastes them up: the look fills a whole canvas. */
function sheet(count: number, cols: number, draw: (i: number, aspect: number) => void, label?: (i: number) => string): void {
  const rows = Math.ceil(count / cols);
  const [w, h] = [Math.floor(innerWidth / cols), Math.floor(innerHeight / rows)];
  const paper = document.createElement('canvas');
  Object.assign(paper, { width: w * cols, height: h * rows });
  const ctx = paper.getContext('2d')!;
  ctx.font = '700 15px sans-serif';
  renderer.setPixelRatio(look ? 1 : 2);
  renderer.setSize(w, h, false);
  for (let i = 0; i < count; i++) {
    draw(i, w / h);
    const [x, y] = [(i % cols) * w, Math.floor(i / cols) * h];
    ctx.drawImage(renderer.domElement, x, y, w, h);
    if (label) ctx.fillText(label(i), x + 8, y + 20);
  }
  paper.style.cssText = 'position:fixed;inset:0;width:100%;height:100%';
  document.body.append(paper);
}

function shoot(aspect: number, warm = num('warm', 40)): void {
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  // Parked riders move only while somebody looks: let their eyes arrive.
  for (const v of views) {
    v['driver'].watch(camera.matrixWorld);
    if (v['isParked']) for (let k = 0; k < warm; k++) v['driver'].idle(1 / 60, v.root, v['rig'].bone);
  }
  draw();
}

const floor = (map?: THREE.Texture): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: 0x7c8088, roughness: 0.95, map: map ?? null });
const at = new THREE.Vector3();

if (show === 'cast' || show === 'faces' || show === 'turn') {
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200).rotateX(-Math.PI / 2), floor());
  ground.receiveShadow = true;
  scene.add(ground);
  const gap = num('gap', 1.75);
  const list = show === 'turn' ? ids.slice(0, 1) : ids;
  list.forEach((id, i) => add(id, show === 'cast' ? (i - (list.length - 1) / 2) * gap : i * 40));
  sun.position.copy(SUN);
  if (show === 'cast') {
    camera.fov = num('fov', 20);
    camera.position.set(...triple('from', [3.4, 1.9, -15]));
    camera.lookAt(...triple('look', [0.1, 0.92, 0]));
    shoot(innerWidth / innerHeight);
  } else {
    const angles = [0, 40, 90, 140, 180, 270];
    sheet(6, 3, (i, aspect) => {
      const view = show === 'turn' ? views[0]! : views[i % views.length]!;
      for (const v of views) v.root.visible = v === view;
      headOf(view, at);
      sun.target.position.copy(at);
      sun.position.copy(at).add(SUN);
      const [x, y, z] = triple('from', show === 'turn' ? [0, 0.3, -4.2] : [0.5, 0.12, -1.55]);
      const a = show === 'turn' ? (angles[i]! * Math.PI) / 180 : 0;
      camera.fov = num('fov', show === 'turn' ? 30 : 34);
      camera.position.set(at.x + x * Math.cos(a) - z * Math.sin(a), at.y + y, at.z + z * Math.cos(a) + x * Math.sin(a));
      camera.lookAt(at.x, at.y - (show === 'turn' ? 0.45 : 0.06), at.z);
      shoot(aspect);
    });
  }
  Object.assign(window, { __ready: { ok: true } });
} else {
  await run();
}

async function run(): Promise<void> {
  const id = ids[0]!;
  const plot = params.get('plot') ?? 'ramp';
  const where = num('at', plot === 'wall' ? 45 : 60);
  const START = 40;
  const lip = START + where;
  const ramp = rampTo(lip, num('angle', 24), 40);
  const profile = (d: number): number => (plot === 'ramp' && d <= lip ? ramp(d) : plot === 'cruise' ? Math.sin(d * 1.3) * 0.02 : 0);
  const track = testTrack({ length: 900, width: 60, grade: num('grade', 0.12), profile, segment: plot === 'ramp' || plot === 'cruise' ? 0.8 : 4, objects: plot === 'wall' ? [{ ...wall(lip), height: num('wall', 0.35), halfExtents: { x: 20, y: num('wall', 0.35), z: 0.4 } }] : [] });
  const physics = await createPhysics(track);
  for (const c of track.colliders) {
    if (c.shape.type === 'trimesh') {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(c.shape.vertices, 3));
      g.setIndex(new THREE.BufferAttribute(c.shape.indices, 1));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, floor());
      m.receiveShadow = true;
      m.frustumCulled = false;
      scene.add(m);
    } else if (c.shape.type === 'box') {
      const { x, y, z } = c.shape.halfExtents;
      const m = new THREE.Mesh(new THREE.BoxGeometry(x * 2, y * 2, z * 2), new THREE.MeshStandardMaterial({ color: 0xd9d4c4, roughness: 0.9 }));
      m.position.copy(c.position);
      m.quaternion.copy(c.rotation);
      m.castShadow = m.receiveShadow = true;
      scene.add(m);
    }
  }
  const dash = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.16, 2).rotateX(-Math.PI / 2 - Math.atan(num('grade', 0.12))), floor(), 400);
  (dash.material as THREE.MeshStandardMaterial).color.set(0xf4f4f0);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 400; i++) {
    const d = 6 + Math.floor(i / 5) * 6;
    const f = track.frameAt(d);
    dash.setMatrixAt(i, m.makeTranslation(((i % 5) - 2) * 5, f.position.y + 0.02 + (d < lip + 1 ? profile(d) : 0), f.position.z));
  }
  dash.frustumCulled = false;
  scene.add(dash);
  const view = add(id, 0);
  physics.reset({ ...stockConfig(id) }, { distanceMeters: START, lateral: 0, speedKmh: num('kmh', 62) });
  // Hold the machine up by its front wheel, turning about the back one.
  const heave = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.6);
  const pivot = new THREE.Vector3(0, -0.5, 0.65);
  const swing = pivot.clone().applyQuaternion(heave).sub(pivot).negate();
  const input: DriverInput = { throttle: num('throttle', plot === 'cruise' || plot === 'corner' || plot === 'wheelie' ? 0.5 : 0.2), brake: 0, steer: plot === 'corner' ? 1 : 0, handbrake: false };
  const cam = params.get('cam') ?? 'chase';
  view.setCockpitView(cam === 'cockpit');

  const anchor = new THREE.Vector3();
  const course = new THREE.Vector3(0, 0, -1);
  const last = new THREE.Vector3();
  let isFirst = true;
  const follow = (dt: number): void => {
    const { vehicle } = physics;
    const isThrown = vehicle.rider!.isThrown;
    const p = isThrown ? vehicle.rider!.parts[1]!.position : vehicle.position;
    anchor.copy(p);
    if (isFirst) last.copy(anchor);
    const v = at.subVectors(anchor, last).divideScalar(Math.max(dt, 1e-3));
    last.copy(anchor);
    isFirst = false;
    if (Math.hypot(v.x, v.z) > 3) course.lerp(v.normalize(), 0.1).normalize();
    camera.near = cam === 'cockpit' ? 0.06 : 0.25;
    if (cam === 'cockpit') {
      const { eye, target, fov } = view.mounts.cockpit;
      camera.fov = fov;
      camera.position.copy(eye).applyMatrix4(view.root.matrixWorld);
      camera.quaternion.copy(view.root.quaternion).multiply(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(eye, target, new THREE.Vector3(0, 1, 0))));
      return;
    }
    camera.fov = num('fov', cam === 'face' ? 30 : 58);
    if (cam === 'chase') {
      camera.position.copy(anchor).addScaledVector(course, -4.9);
      camera.position.y = Math.max(camera.position.y * 0 + anchor.y + 1.74, track.groundHeight(camera.position) + 1.1);
      camera.lookAt(at.copy(anchor).addScaledVector(course, 5).setY(anchor.y + course.y * 5 + 0.7));
      return;
    }
    const spots: Record<string, V3> = { front: [1.3, 0.7, -3.6], side: [4.2, 0.6, -0.4], face: [0.9, 0.7, -2.6], low: [1.8, -0.1, -2.6] };
    const [x, y, z] = triple('from', spots[cam] ?? spots['front']!);
    if (cam === 'face') headOf(view, anchor);
    camera.position.copy(anchor);
    camera.position.x += x;
    camera.position.y += y;
    camera.position.z += z;
    camera.position.y = Math.max(camera.position.y, track.groundHeight(camera.position) + 0.35);
    camera.lookAt(anchor.x, anchor.y + (cam === 'face' ? 0 : 0.35), anchor.z);
  };
  const log: string[] = [];
  const step = (dt: number): void => {
    physics.step(dt, physics.vehicle.rider!.isThrown ? { throttle: 0, brake: 1, steer: 0, handbrake: false } : input);
    for (const e of physics.drainImpacts()) view.applyImpact(e);
    const { vehicle } = physics;
    if (plot === 'wheelie') {
      const turn = new THREE.Quaternion().copy(vehicle.rotation);
      view.update(dt, { ...vehicle, position: swing.clone().applyQuaternion(turn).add(vehicle.position), rotation: turn.multiply(heave) }, physics.damage);
    } else view.update(dt, vehicle, physics.damage);
    follow(dt);
    camera.updateMatrixWorld();
    view['driver'].watch(camera.matrixWorld);
    sun.target.position.copy(anchor);
    sun.position.copy(anchor).add(SUN);
  };
  if (params.has('live')) {
    let before = performance.now();
    renderer.setAnimationLoop((now) => {
      const dt = Math.min(0.05, (now - before) / 1000);
      before = now;
      step(dt);
      camera.aspect = innerWidth / innerHeight;
      camera.updateProjectionMatrix();
      draw();
    });
    return;
  }
  const times = (params.get('times') ?? '0.5,1,1.5,2,2.5,3,3.5,4,5,6,7,8').split(',').map(Number);
  let clock = 0;
  let thrownAt: number | null = null;
  let satAt: number | null = null;
  sheet(times.length, num('cols', times.length > 6 ? 4 : 3), (i, aspect) => {
    while (clock < times[i]! - 1e-6) {
      clock += 1 / 60;
      step(1 / 60);
      if (thrownAt === null && physics.vehicle.rider!.isThrown) thrownAt = clock;
      if (satAt === null && view['driver']['upFor'] >= 0) satAt = clock;
    }
    shoot(aspect);
  }, (i) => `${times[i]} s${physics.vehicle.isAirborne ? ' air' : ''} ${view['driver']['face']['goal']} ${physics.vehicle.rider!.isThrown ? 'thrown' : ''}`);
  Object.assign(window, { __ready: { thrownAt, satAt, log } });
}
