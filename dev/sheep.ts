/**
 * Sheep, near and far. Query parameters:
 *   show=road|flock|cast|one|pass|hit   the course's joke, from `at` metres away (default 105,48,14) | up close | all of them in a row |
 *                              one, for a good look | a car goes by | somebody is hit, and thinks about it (default flock)
 *   who=<name>, yaw=<rad>      which, for `one`; toward=<rad> puts you elsewhere: 3 is behind it
 *   times=<s>,<s>,...          moments of `pass` (0 = it is here) and `hit` (0 = contact)
 *   look=film|inked|plain      how it is drawn (default film)
 *   far=<m>                    where the fog closes (default 130)
 *   fog=<hex>                  its colour (default 8b9794)
 *   car=<modelId>              who is driving down the road (default 86_coupe)
 *   simple=1                   the far shape, from near by
 *   from=x,y,z&at=x,y,z&fov    camera
 */
import * as THREE from 'three';
import { createRenderer } from '../src/core/renderer.ts';
import { createLook, STYLES } from '../src/look/index.ts';
import type { VehicleModelId } from '../src/shared/contract.ts';
import { stockConfig } from '../src/shared/vehicle-catalog.ts';
import { SHEEP_SIZE } from '../src/track/hazard-shapes.ts';
import { sceneryMaterial } from '../src/track/materials.ts';
import { SHEEP } from '../src/track/models/sheep-shape.ts';
import { Flock } from '../src/track/models/sheep.ts';
import type { SheepName, SheepPlan } from '../src/track/models/sheep.ts';
import { createRng, noise1 } from '../src/track/rng.ts';
import { createVehicleView } from '../src/vehicles/index.ts';

type V3 = [number, number, number];
const params = new URLSearchParams(location.search);
const num = (k: string, d: number): number => Number(params.get(k) ?? d);
const triple = (k: string, d: V3): V3 => (params.get(k)?.split(',').map(Number) as V3 | undefined) ?? d;
const show = params.get('show') ?? 'flock';

const renderer = createRenderer(document.getElementById('app')!);
renderer.setPixelRatio(1);
const style = params.get('look') ?? 'film';
const look = style === 'plain' ? null : createLook(renderer);
look?.setStyle(style === 'film' ? { ...STYLES.film, spare: { contact: params.get('contact') !== '0' } } : STYLES.inked);

const FOG = new THREE.Color(`#${params.get('fog') ?? '8b9794'}`);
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
  const g = new THREE.PlaneGeometry(90, 360, 90, 270).rotateX(-Math.PI / 2).translate(0, 0, -20);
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
  const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_HALF * 2, 360, 1, 60).rotateX(-Math.PI / 2).translate(0, 0, -20), sceneryMaterial({ name: 'tarmac', color: 0x4b5054 }));
  moor.receiveShadow = road.receiveShadow = true;
  scene.add(moor, road);
  const dashes = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.13, 2.6).rotateX(-Math.PI / 2), sceneryMaterial({ name: 'line', color: 0xd9d6c8 }), 58);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 58; i++) dashes.setMatrixAt(i, m.makeTranslation(0, 0.012, 160 - i * 6));
  dashes.receiveShadow = true;
  dashes.frustumCulled = false;
  // A dry stone wall that keeps nobody in.
  const rng = createRng(4);
  const STONES = 5200;
  const stones = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.24, 1), sceneryMaterial({ name: 'stone' }, (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n#ifdef FILM_LOOK\nfilmGloss = vec2(0.0, 0.5);\n#endif');
  }), STONES);
  for (let i = 0; i < STONES; i++) {
    const row = Math.floor(i / 2) % 4;
    const [x, z] = [(i % 2 ? 1 : -1) * (7.6 + rng.range(-0.1, 0.1)), 140 - Math.floor(i / 8) * 0.46 + rng.range(-0.08, 0.08)];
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

interface Placed extends SheepPlan {
  at: THREE.Vector3;
  turn: THREE.Quaternion;
  /** Mistaken for traffic. */
  isLit: boolean;
}
const placed: Placed[] = [];
const UP = new THREE.Vector3(0, 1, 0);
function sheep(who: SheepName, x: number, z: number, yaw = 0, { on, isLit = false }: { on?: SheepName; isLit?: boolean } = {}): void {
  const y = (on ? 2 * SHEEP.halfHeight * SHEEP_SIZE[on] : height(x, z)) + SHEEP.halfHeight * SHEEP_SIZE[who];
  placed.push({ who, isOnTop: Boolean(on), at: new THREE.Vector3(x, y, z), turn: new THREE.Quaternion().setFromAxisAngle(UP, yaw), isLit });
}

/** Stand-in for the course's lamps in the fog: seen from far, gone once the real eyes can be. */
const lamps: THREE.Mesh[] = [];
function light(eye: THREE.Vector3, open: number): void {
  const range = eye.distanceTo(camera.position);
  const power = THREE.MathUtils.smoothstep(range, 36, 66) * open;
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
        gl_FragColor = vec4(mix(vec3(1.0, 0.86, 0.55), vec3(1.6, 1.5, 1.25), smoothstep(0.3, 0.06, r)), power * min(1.0, pow(max(0.0, 1.0 - r), 3.0) * 0.6 + smoothstep(0.17, 0.09, r)));
      }`,
  }));
  lamp.scale.setScalar(0.5 + range * 0.017);
  // In front of the nose, which would otherwise be in the light.
  lamp.position.copy(camera.position).sub(eye).setLength(0.9).add(eye);
  lamp.quaternion.copy(camera.quaternion);
  lamps.push(lamp);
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

const hasCar = show === 'road' || show === 'pass' || show === 'hit';
let car: ReturnType<typeof createVehicleView> | null = null;
if (hasCar) {
  const id = (params.get('car') ?? '86_coupe') as VehicleModelId;
  car = createVehicleView(id);
  scene.add(car.root, car.effects);
  car.showStatic({ position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }, stockConfig(id));
}
if (show === 'road') {
  // Seen from far off: a motorbike, a car, and a lorry. Every lamp is one sheep.
  const isLit = true;
  sheep('winker', -4.1, -2, 0.12, { isLit });
  sheep('ewe', -2.2, 0, 0.12, { isLit });
  sheep('ewe', -0.75, 0.2, -0.1, { isLit });
  sheep('ewe', 1.55, -2.6, 0.1, { isLit });
  sheep('boss', 1.55, -2.65, -0.05, { on: 'ewe', isLit });
  sheep('ewe', 3.2, -2.6, -0.12, { isLit });
  sheep('ewe', 3.2, -2.65, 0.05, { on: 'ewe', isLit });
  sheep('lamb', 0.4, 1.9, -0.1);
  sheep('shorn', -6.0, 0.6, 0.5);
  sheep('ewe', 6.0, -1, Math.PI + 0.5);
} else if (show === 'cast') {
  aim([1, 1.7, 12], [0, 0.62, 0], 14);
  (['lamb', 'ewe', 'boss', 'winker', 'shorn'] as const).forEach((who, i) => sheep(who, (i - 2) * 1.35, 0, 0.3 - i * 0.15));
} else if (show === 'one') {
  aim([1.2, 1.15, 4], [0, 0.58, 0], 26);
  sheep((params.get('who') ?? 'ewe') as SheepName, 0, 0, num('yaw', 0));
} else if (show === 'pass') {
  aim([0.2, 1.5, 7.5], [0, 0.6, 0], 32);
  sheep('ewe', -0.7, 0, 0.1);
  sheep('winker', 1.0, 0.3, -0.2);
  sheep('boss', -2.5, -0.6, 0.3);
  sheep('shorn', 2.6, -0.8, Math.PI + 0.4);
} else if (show === 'hit') {
  aim([4.5, 1.6, 6.5], [0.4, 0.7, -1], 36);
  sheep('ewe', 0, 0);
  sheep('shorn', 2.4, -2.4, -0.4);
} else {
  aim([0.6, 1.25, 5.2], [0.15, 0.82, -2], 34);
  sheep('ewe', -0.75, 0.6, 0.35);
  sheep('boss', 1.05, -0.4, -0.3);
  sheep('lamb', 0.12, 1.15, 0.1);
  sheep('ewe', -2.0, -1.7, 0.4);
  sheep('winker', -1.95, -1.75, 0.1, { on: 'ewe' });
  sheep('ewe', 0.1, -2.7, Math.PI + 0.35);
  sheep('shorn', 2.85, -2.2, -0.35);
  sheep('ewe', 1.6, -5);
  sheep('ewe', -0.9, -6.5, 0.2);
}
const flock = new Flock(placed);
scene.add(flock.root);
let baas = 0;
flock.onBaa = () => void baas++;
placed.forEach(({ at, turn }, i) => flock.sync(i, at, turn));

const you = new THREE.Vector3();
const [left, right] = [new THREE.Vector3(), new THREE.Vector3()];
const draw = (): void => {
  for (const lamp of lamps.splice(0)) lamp.removeFromParent();
  placed.forEach(({ isLit }, i) => {
    if (!isLit) return;
    const open = flock.eyes(i, left, right);
    light(left, open);
    light(right, open);
  });
  // The film look saves its best for pictures that hold still.
  for (let i = 0; i < 10; i++) {
    if (look) look.render(scene, camera);
    else renderer.render(scene, camera);
  }
};

/** Draws moments one at a time and pastes them up. */
function sheet(count: number, cols: number, shoot: (i: number) => string): void {
  const [w, h] = [Math.floor(innerWidth / cols), Math.floor(innerHeight / Math.ceil(count / cols))];
  const paper = document.createElement('canvas');
  Object.assign(paper, { width: w * cols, height: innerHeight });
  const ctx = paper.getContext('2d')!;
  ctx.font = '600 17px sans-serif';
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  for (let i = 0; i < count; i++) {
    const label = shoot(i);
    draw();
    const [x, y] = [(i % cols) * w, Math.floor(i / cols) * h];
    ctx.drawImage(renderer.domElement, x, y, w - 4, h - 4);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, x + 12, y + 26);
  }
  paper.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;background:#fff';
  document.body.append(paper);
}

flock.update(100, you.copy(camera.position).setY(0.7));
draw();
await new Promise((r) => setTimeout(r, 400));

const STEP = 1 / 60;
if (show === 'road') {
  // The same sheep three times, nearer and nearer.
  const at = (params.get('at') ?? '105,48,14').split(',').map(Number);
  camera.fov = num('fov', 27);
  sheet(at.length, 1, (i) => {
    const metres = at[i]!;
    camera.position.set(1.3, 2.4, metres);
    camera.lookAt(0, 1.1 - metres * 0.007, 0);
    camera.updateMatrixWorld();
    car!.root.position.setX(2.6).setZ(metres - 8.5);
    flock.update(200 + i * 10.7, you.set(1.4, 0.9, metres - 4));
    return `${metres} m`;
  });
} else if (show === 'pass' || show === 'hit') {
  const isHit = show === 'hit';
  const speed = num('kmh', 90) / 3.6;
  const times = (params.get('times') ?? (isHit ? '-0.4,0.1,0.35,0.8,1.6,2.6,3.6,5' : '-2.5,-1,-0.7,-0.3,-0.05,0.2,0.6,2')).split(',').map(Number);
  // Thrown like a cushion, rolls, and finds its feet: a stand-in for the physics.
  const [first] = placed;
  const start = first!.at.clone();
  const spin = new THREE.Quaternion();
  const axis = new THREE.Vector3(1, 0.3, 0.2).normalize();
  const toss = (t: number): void => {
    if (!isHit || t < 0) return;
    const u = Math.min(1, t / 2.2);
    first!.at.set(start.x - 1.1 * u, start.y + Math.abs(Math.sin(u * Math.PI * 2.5)) * 1.5 * (1 - u) ** 1.4, start.z - 3.2 * (1 - (1 - u) ** 2));
    spin.setFromAxisAngle(axis, -Math.PI * 4 * (1 - (1 - u) ** 2));
    first!.turn.setFromAxisAngle(UP, 0.9 * u).multiply(spin);
    flock.sync(0, first!.at, first!.turn);
  };
  let t = -4;
  flock.update(296, you.set(2.6, 0.6, -t * speed));
  sheet(times.length, 4, (i) => {
    for (; t < times[i]! - 1e-6; t += STEP) {
      toss(t);
      // After a hit the car stops, for whoever wants a word.
      const z = isHit ? Math.max(-9, -t * speed) : -t * speed;
      car!.root.position.set(isHit ? 0.8 : 0.15 + 2.4, car!.root.position.y, z);
      flock.update(300 + t, you.set(car!.root.position.x, 0.6, z));
    }
    return `${times[i]! > 0 ? '+' : ''}${times[i]} s`;
  });
} else {
  if (params.get('simple') === '1') flock['camera'].set(Infinity, 0, 0), flock.update(100, you.setLength(43));
  else {
    if (params.has('toward')) you.set(Math.sin(num('toward', 0)) * 9, 0.7, Math.cos(num('toward', 0)) * 9);
    for (let i = 0; i < 40; i++) flock.update(100 + i * STEP, you);
  }
  draw();
}
const drawn = flock.root.children.map((m) => `${(m as THREE.InstancedMesh).count} x ${(m as THREE.Mesh).geometry.index!.count / 3}`);
Object.assign(window, { __ready: { drawn, baas } });
