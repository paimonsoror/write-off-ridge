/**
 * Sheep, near and far. Query parameters:
 *   show=road|flock|cast|one   the course's joke | up close | all of them in a row | one, for a good look (default flock)
 *   who=<name>, yaw=<rad>      which, for `one`
 *   look=film|inked|plain      how it is drawn (default film)
 *   far=<m>                    where the fog closes (default 130)
 *   car=<modelId>              who is driving down the road (default 86_coupe)
 *   cross=1                    after being hit
 *   from=x,y,z&at=x,y,z&fov    camera
 */
import * as THREE from 'three';
import { createRenderer } from '../src/core/renderer.ts';
import { createLook, STYLES } from '../src/look/index.ts';
import type { VehicleModelId } from '../src/shared/contract.ts';
import { stockConfig } from '../src/shared/vehicle-catalog.ts';
import { sceneryMaterial } from '../src/track/materials.ts';
import { SHEEP } from '../src/track/models/sheep-shape.ts';
import { AT_REST, Flock, FLOCK } from '../src/track/models/sheep.ts';
import type { SheepName, SheepPose } from '../src/track/models/sheep.ts';
import { createRng, noise1 } from '../src/track/rng.ts';
import { createVehicleView } from '../src/vehicles/index.ts';

type V3 = [number, number, number];
const params = new URLSearchParams(location.search);
const num = (k: string, d: number): number => Number(params.get(k) ?? d);
const triple = (k: string, d: V3): V3 => (params.get(k)?.split(',').map(Number) as V3 | undefined) ?? d;
const show = params.get('show') ?? 'flock';
const isCross = params.get('cross') === '1';

const renderer = createRenderer(document.getElementById('app')!);
renderer.setPixelRatio(1);
const style = params.get('look') ?? 'film';
const look = style === 'plain' ? null : createLook(renderer);
look?.setStyle(style === 'film' ? STYLES.film : STYLES.inked);

const FOG = new THREE.Color(0xc6d0c4);
const scene = new THREE.Scene();
scene.background = FOG;
scene.fog = new THREE.Fog(FOG.getHex(), 10, num('far', 130));
{
  const s = new THREE.Scene();
  s.background = FOG;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(s).texture;
  pmrem.dispose();
}
const sun = new THREE.DirectionalLight(0xfff1dc, 1.6);
sun.position.set(5, 9, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target, new THREE.HemisphereLight(0xe3ebee, 0x6f6a55, 1.7));

// ------------------------------------------------------------------ the moor

const ROAD_HALF = 4.6;
const height = (x: number, z: number): number => {
  const off = Math.max(0, Math.abs(x) - 5);
  return Math.min(1, off / 9) * (0.8 * noise1(x * 0.13 + 40, 3) + 0.6 * noise1(z * 0.09 + x * 0.05, 5)) + off * off * 0.004;
};
{
  const g = new THREE.PlaneGeometry(90, 260, 90, 200).rotateX(-Math.PI / 2).translate(0, 0, -90);
  const p = g.getAttribute('position');
  const colors = new Float32Array(p.count * 3);
  const [c, dry, heather] = [new THREE.Color(), new THREE.Color(0x7d6a3c), new THREE.Color(0x6e4a66)];
  for (let i = 0; i < p.count; i++) {
    const [x, z] = [p.getX(i), p.getZ(i)];
    p.setY(i, height(x, z) - (Math.abs(x) < ROAD_HALF ? 0.06 : 0));
    c.set(0x6f7a3e).lerp(dry, noise1(x * 0.3 + z * 0.17, 11) * 0.5 + 0.3);
    if (Math.abs(x) > 9) c.lerp(heather, Math.max(0, noise1(x * 0.5 - z * 0.3, 21) - 0.1));
    c.toArray(colors, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  const moor = new THREE.Mesh(g, sceneryMaterial({ name: 'ground', vertexColors: true }));
  const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_HALF * 2, 260, 1, 60).rotateX(-Math.PI / 2).translate(0, 0, -90), sceneryMaterial({ name: 'tarmac', color: 0x4b5054 }));
  moor.receiveShadow = road.receiveShadow = true;
  scene.add(moor, road);
  const dashes = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.13, 2.6).rotateX(-Math.PI / 2), sceneryMaterial({ name: 'line', color: 0xd9d6c8 }), 34);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 34; i++) dashes.setMatrixAt(i, m.makeTranslation(0, 0.012, 20 - i * 6));
  dashes.receiveShadow = true;
  dashes.frustumCulled = false;
  // A dry stone wall that keeps nobody in.
  const rng = createRng(4);
  const stones = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.24, 1), sceneryMaterial({ name: 'stone' }), 2400);
  for (let i = 0; i < 2400; i++) {
    const row = Math.floor(i / 2) % 4;
    const [x, z] = [(i % 2 ? 1 : -1) * (7.6 + rng.range(-0.1, 0.1)), 14 - Math.floor(i / 8) * 0.46 + rng.range(-0.08, 0.08)];
    m.makeRotationY(rng.range(-0.5, 0.5)).scale(new THREE.Vector3(rng.range(0.9, 1.35), rng.range(0.6, 0.85), rng.range(0.9, 1.3)));
    m.setPosition(x, height(x, z) + 0.12 + row * 0.27, z + (row % 2) * 0.2);
    stones.setMatrixAt(i, m);
    stones.setColorAt(i, c.setHSL(0.13, 0.05, rng.range(0.26, 0.44)));
  }
  stones.castShadow = stones.receiveShadow = true;
  stones.frustumCulled = false;
  scene.add(dashes, stones);
}

// ------------------------------------------------------------------ the sheep

const flock = new Flock(64);
scene.add(flock.mesh);
interface Placed {
  name: SheepName;
  at: V3;
  yaw: number;
  pose: SheepPose;
}
const placed: Placed[] = [];
function sheep(name: SheepName, x: number, z: number, yaw = 0, pose: Partial<SheepPose> = {}, lift?: number): void {
  const at: V3 = [x, (lift ?? height(x, z)) + SHEEP.halfHeight, z];
  const all = { ...AT_REST, ...(isCross ? { lids: -0.12, slant: 0.42, pupils: 1.25 } : {}), ...pose };
  flock.add(name, new THREE.Matrix4().makeRotationY(yaw).setPosition(...at), all);
  placed.push({ name, at, yaw, pose: all });
}
const back = (name: SheepName): number => (SHEEP.halfHeight * 2 - 0.13) * FLOCK[name].size;

/** Where a sheep's open eyes are, in the world. */
function eyesOf({ name, at, yaw, pose }: Placed): THREE.Vector3[] {
  const { size, lids } = FLOCK[name];
  const neck = new THREE.Vector3(...SHEEP.neck);
  const head = new THREE.Euler(pose.head[1], pose.head[0], pose.head[2], 'YXZ');
  return SHEEP.eyes.filter((_, i) => lids[i]! + pose.lids > -0.5).map((eye) => {
    const p = new THREE.Vector3(...eye).sub(neck).applyEuler(head).add(neck).multiplyScalar(size);
    p.applyEuler(new THREE.Euler(0, yaw, 0)).add(new THREE.Vector3(...at));
    p.y += SHEEP.halfHeight * (size - 1);
    return p;
  });
}

/** Stand-in for the course's lamps in the fog: seen from far, gone once the real eyes can be. */
function light(eye: THREE.Vector3): void {
  const range = eye.distanceTo(camera.position);
  const power = THREE.MathUtils.smoothstep(range, 36, 66);
  if (power <= 0) return;
  const lamp = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    name: 'fog lamp',
    transparent: true,
    depthWrite: false,
    uniforms: { power: { value: power } },
    vertexShader: 'varying vec2 at; void main() { at = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 at; uniform float power;
      void main() {
        float r = length(at);
        gl_FragColor = vec4(mix(vec3(1.0, 0.86, 0.55), vec3(1.6, 1.5, 1.25), smoothstep(0.5, 0.1, r)), power * (pow(max(0.0, 1.0 - r), 2.5) * 0.7 + smoothstep(0.24, 0.1, r)));
      }`,
  }));
  lamp.scale.setScalar(0.22 + range * 0.0085);
  lamp.position.copy(eye);
  lamp.quaternion.copy(camera.quaternion);
  scene.add(lamp);
}

const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 600);
function aim(from: V3, at: V3, fov: number): void {
  camera.fov = num('fov', fov);
  camera.updateProjectionMatrix();
  camera.position.set(...triple('from', from));
  camera.lookAt(...triple('at', at));
  camera.updateMatrixWorld();
}

if (show === 'road') {
  aim([1.6, 3.1, 12], [0.2, 1.7, -12], 46);
  const id = (params.get('car') ?? '86_coupe') as VehicleModelId;
  const car = createVehicleView(id);
  scene.add(car.root, car.effects);
  car.showStatic({ position: { x: 2.1, y: 0, z: 4.6 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }, stockConfig(id));
  // Near enough to be sheep.
  sheep('ewe', -1.7, -8.5, 0.7, { head: [-0.5, 0, 0.06], jaw: 0.8 });
  sheep('shorn', 5.6, -12, -0.7, { head: [0.5, 0, -0.05] });
  sheep('ewe', -3.4, -17, Math.PI - 0.3);
  sheep('ewe', 1.0, -21, 0.25, { head: [-0.2, 0, 0] });
  sheep('boss', 1.0, -21.05, -0.12, { head: [0.1, 0.05, 0] }, back('ewe'));
  // Something small on the left.
  sheep('ewe', -3.3, -48, 0.1);
  // A car. Every lamp is one sheep.
  sheep('ewe', -1.7, -78, 0.05);
  sheep('ewe', -0.3, -78, -0.05);
  // And behind it, a truck.
  for (const x of [1.7, 3.5]) {
    sheep('ewe', x, -112);
    sheep('ewe', x, -112, 0, {}, back('ewe'));
  }
} else if (show === 'cast') {
  aim([1.2, 1.6, 12], [0, 0.55, 0], 24);
  (['lamb', 'ewe', 'boss', 'winker', 'shorn'] as const).forEach((name, i) => sheep(name, (i - 2) * 1.35, 0, 0.3 - i * 0.15));
} else if (show === 'one') {
  aim([1.2, 1.15, 4], [0, 0.58, 0], 26);
  sheep((params.get('who') ?? 'ewe') as SheepName, 0, 0, num('yaw', 0), { jaw: 0.5 });
} else {
  aim([0.6, 1.25, 5.2], [0.15, 0.82, -2], 34);
  sheep('ewe', -0.75, 0.6, 0.35, { head: [-0.12, 0, 0.05], jaw: 0.9, gaze: [-0.05, 0.05] });
  sheep('boss', 1.05, -0.4, -0.3, { head: [0.42, 0.04, 0], gaze: [0.05, 0] });
  sheep('lamb', 0.12, 1.15, 0.1, { head: [0.15, -0.2, 0.12] });
  sheep('ewe', -2.0, -1.7, 0.4);
  sheep('winker', -1.95, -1.75, 0.1, { head: [0.1, 0.08, 0], jaw: -0.7 }, back('ewe'));
  sheep('ewe', 0.1, -2.7, Math.PI + 0.35, { head: [0.3, 0.2, 0] });
  sheep('shorn', 2.85, -2.2, -0.35, { head: [0.1, 0.06, -0.08] });
  sheep('ewe', 1.6, -5);
  sheep('ewe', -0.9, -6.5, 0.2);
}
flock.mesh.instanceMatrix.needsUpdate = true;
for (const s of placed) for (const eye of eyesOf(s)) light(eye);

const draw = (): void => (look ? look.render(scene, camera) : renderer.render(scene, camera));
for (let i = 0; i < 3; i++) draw();
await new Promise((r) => setTimeout(r, 400));
draw();
Object.assign(window, { __ready: { triangles: flock.mesh.geometry.index!.count / 3, sheep: flock.mesh.count } });
