/**
 * Mod viewer. Draws every combination of the cars, loadouts and views asked for as a contact sheet.
 *   car=<modelId>,...        cars (default 86_coupe), or car=all
 *   tires= suspension= aero= body= exhaust= nitrous=   one mod id per slot
 *   mods=tires:mud,aero:big_wing|...   several loadouts instead; an empty one is stock
 *   sheet=<slot>             one cell per mod in that slot, stock first
 *   view=front34,...         named views below
 *   from=x,y,z&at=x,y,z&fov  free camera instead
 *   off=<part id>,...|all    parts knocked off and lying beside the car
 *   boxes=1                  outline each part's box and its probe points
 *   zoom=<n>, cols=<n>      closer, and cells per row
 *   ride=<m>                 ride height slider
 *   live=1                   keep drawing
 */
import * as THREE from 'three';
import { createRenderer } from '../src/core/renderer.ts';
import { modsFor, resolveVehicle } from '../src/mods/index.ts';
import type { ResolvedVehicle } from '../src/mods/index.ts';
import { buildModVisuals } from '../src/mods/visual/index.ts';
import type { ModVisuals } from '../src/mods/visual/index.ts';
import { MOD_SLOTS } from '../src/shared/contract.ts';
import type { ModLoadout, ModSlot, CarModelId } from '../src/shared/contract.ts';
import { restHubY, stockConfig, VEHICLE_ORDER } from '../src/shared/vehicle-catalog.ts';
import type { VehicleView } from '../src/shared/view-contract.ts';
import { blueprintFor } from '../src/vehicles/cars/index.ts';
import { createVehicleView } from '../src/vehicles/index.ts';
import type { PartData } from '../src/vehicles/mesh/part-builder.ts';

type Triple = [number, number, number];

const params = new URLSearchParams(location.search);
const renderer = createRenderer(document.getElementById('app')!);
const scene = new THREE.Scene();

/** Distances are for a mid-size car; `at` is relative to the middle of the body. */
const VIEWS: Record<string, { from: Triple; at?: Triple; fov?: number }> = {
  front34: { from: [3.7, 1.5, -5.1] },
  rear34: { from: [3.9, 1.6, 5.1] },
  side: { from: [8.4, 0.5, 0], fov: 32 },
  front: { from: [0, 0.4, -8.4], fov: 26 },
  rear: { from: [0, 0.4, 8.4], fov: 26 },
  top: { from: [0.01, 9, 0], fov: 32 },
  chase: { from: [0, 2.4, 7.2], at: [0, 0.2, -1.5], fov: 55 },
  low: { from: [3.4, -0.25, -4.4], at: [0, -0.2, 0], fov: 40 },
  lowrear: { from: [3.0, -0.2, 4.4], at: [0, -0.2, 0], fov: 40 },
  under: { from: [2.6, -2.2, -3.6], fov: 46 },
  nose: { from: [1.7, 0.35, -3.9], at: [0.2, -0.25, -1.8], fov: 34 },
  tail: { from: [1.9, 0.6, 4.1], at: [0.1, -0.05, 1.7], fov: 34 },
  sill: { from: [3.4, 0.0, 0.9], at: [0.7, -0.45, 0], fov: 36 },
  wheel: { from: [2.7, 0.1, -2.4], at: [0.75, -0.55, -1.2], fov: 26 },
  roof: { from: [2.6, 2.1, 2.8], at: [0, 0.4, 0.5], fov: 34 },
};
if (params.has('from')) {
  const triple = (key: string, fallback: string): Triple => (params.get(key) ?? fallback).split(',').map(Number) as Triple;
  VIEWS['custom'] = { from: triple('from', ''), at: triple('at', '0,0,0'), fov: Number(params.get('fov') ?? 38) };
}

function skyEnvironment(): THREE.Texture {
  const sky = new THREE.Scene();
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
          gl_FragColor = vec4(c + vec3(1.0,0.95,0.85) * (pow(sun,900.0)*30.0 + pow(sun,12.0)*0.25),1.0);
        }`,
    }),
  );
  sky.add(dome);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const { texture } = pmrem.fromScene(sky, 0, 0.1, 100);
  pmrem.dispose();
  return texture;
}

scene.environment = skyEnvironment();
scene.background = new THREE.Color(0x9fc6e8);
const sun = new THREE.DirectionalLight(0xfff3df, 2.6);
sun.position.set(6, 9, -5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 30 });
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x6d7076, roughness: 0.95 }));
ground.receiveShadow = true;
scene.add(ground);

// ---------------------------------------------------------------- building

function geometryOf(d: PartData): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const attr = (name: string, a: Float32Array, n: number): unknown => g.setAttribute(name, new THREE.BufferAttribute(a, n));
  attr('position', d.position, 3);
  attr('normal', d.normal, 3);
  attr('color', d.color, 3);
  attr('aSurf', d.surf, 4);
  attr('aRest', d.position, 3);
  attr('uv', d.uv, 2);
  attr('aWear', new Float32Array(d.position.length / 3), 1);
  g.setIndex(new THREE.BufferAttribute(d.index, 1));
  return g;
}

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);

/** Wheels, springs and arms at rest, the way the car view places them. */
function placeCorners(car: VehicleView, v: ResolvedVehicle, look: ModVisuals): void {
  const wheels = car.root.getObjectByName('wheels') as THREE.InstancedMesh;
  const struts = car.root.getObjectByName('struts') as THREE.InstancedMesh;
  if (look.wheel) wheels.geometry = geometryOf(look.wheel);
  if (look.strut) struts.geometry = geometryOf(look.strut);
  const { spec } = v;
  const y = restHubY(spec, v.config.rideHeight);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const link = (i: number, a: THREE.Vector3, b: THREE.Vector3, r: number): void => {
    const d = b.clone().sub(a);
    const l = d.length();
    struts.setMatrixAt(i, l < 1e-3 ? ZERO : m.compose(a, q.setFromUnitVectors(UP, d.divideScalar(l)), new THREE.Vector3(r, l, r)));
  };
  for (let i = 0; i < 4; i++) {
    const side = i % 2 ? 1 : -1;
    const [x, z] = [(side * spec.trackWidth) / 2, ((i < 2 ? -1 : 1) * spec.wheelbase) / 2];
    q.setFromEuler(new THREE.Euler(0, side < 0 ? Math.PI : 0, v.camber * side, 'ZYX'));
    wheels.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)));
    const { mountX, mountY, armX, armY, springRadius } = look.suspension;
    const inner = x - side * (spec.wheelWidth * 0.5 + 0.03);
    const lean = i < 2 ? 0.05 : -0.05;
    link(i * 2, new THREE.Vector3(side * mountX, Math.max(mountY, y + 0.22), z + lean), new THREE.Vector3(inner, y + 0.03, z + lean), springRadius);
    link(i * 2 + 1, new THREE.Vector3(side * armX, armY, z - lean), new THREE.Vector3(inner + side * 0.05, y - 0.04, z), 0.026);
  }
  wheels.instanceMatrix.needsUpdate = struts.instanceMatrix.needsUpdate = true;
}

interface Build {
  car: VehicleView;
  group: THREE.Group;
  vehicle: ResolvedVehicle;
  meshes: Map<string, THREE.Mesh>;
  triangles: number;
  buildMs: number;
}

function build(id: CarModelId, mods: ModLoadout): Build {
  const config = { ...stockConfig(id), mods };
  if (params.has('ride')) config.rideHeight = Number(params.get('ride'));
  const vehicle = resolveVehicle(config);
  const car = createVehicleView(id);
  // The car itself stays stock here, so parts can be laid out beside it.
  const bp = blueprintFor(id);
  car.showStatic({ position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }, vehicle.config);
  const started = performance.now();
  const look = buildModVisuals(vehicle, bp);
  const buildMs = performance.now() - started;
  placeCorners(car, vehicle, look);
  // Its own fixtures are among the parts laid out below, unless a mod has taken their place.
  for (const { id: fixture } of resolveVehicle(stockConfig(id)).parts) car.root.getObjectByName(fixture)!.visible = false;
  for (const name of look.hides) {
    const part = car.root.getObjectByName(name);
    if (part) part.visible = false;
  }
  const material = (car.root.getObjectByName('body') as THREE.Mesh).material;
  const meshes = new Map<string, THREE.Mesh>();
  let triangles = 0;
  const add = (name: string, data: PartData): void => {
    const mesh = new THREE.Mesh(geometryOf(data), material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    const range = mesh.geometry.drawRange;
    mesh.onBeforeShadow = () => void (range.count = data.shadowCount);
    mesh.onAfterShadow = () => void (range.count = Infinity);
    car.root.add(mesh);
    meshes.set(name, mesh);
    triangles += data.index.length / 3;
  };
  for (const [name, data] of look.parts) add(name, data);
  if (look.frame) add('frame', look.frame);
  if (look.wheel) triangles += ((look.wheel.index.length - bp.wheel.index.length) / 3) * 4;
  if (look.strut) triangles += ((look.strut.index.length - bp.strut.index.length) / 3) * 8;

  const off = params.get('off');
  let lying = 0;
  for (const part of vehicle.parts) {
    if (!off || (off !== 'all' && !off.split(',').includes(part.id))) continue;
    const mesh = meshes.get(part.id)!;
    const { position: p, halfExtents: h } = part;
    const side = p.x < -0.01 ? -1 : 1;
    const middle = vehicle.spec.halfExtents.y + vehicle.config.rideHeight;
    mesh.position.set(side * 1.7 - p.x, h.y - middle - p.y + 0.005, (lying++ - 1) * 0.55 - p.z);
  }
  if (params.has('boxes')) {
    for (const part of vehicle.parts) {
      const { position: p, halfExtents: h } = part;
      const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(h.x * 2, h.y * 2, h.z * 2)), new THREE.LineBasicMaterial({ color: 0xff00c8 }));
      box.position.copy(p);
      car.root.add(box);
      for (const probe of part.probes) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), new THREE.MeshBasicMaterial({ color: 0x00ff6a, depthTest: false }));
        dot.position.copy(probe);
        dot.renderOrder = 5;
        car.root.add(dot);
      }
    }
  }
  const group = new THREE.Group();
  group.add(car.root, car.effects);
  group.visible = false;
  scene.add(group);
  return { car, group, vehicle, meshes, triangles, buildMs };
}

function loadouts(): ModLoadout[] {
  const sheet = params.get('sheet') as ModSlot | null;
  const fixed: ModLoadout = {};
  for (const slot of MOD_SLOTS) if (params.get(slot)) fixed[slot] = params.get(slot)!;
  if (sheet) return [fixed, ...modsFor(sheet).map((mod) => ({ ...fixed, [sheet]: mod.id }))];
  if (!params.has('mods')) return [fixed];
  return params.get('mods')!.split('|').map((text) => Object.fromEntries(text.split(',').filter(Boolean).map((pair) => pair.split(':'))) as ModLoadout);
}

const cars = (params.get('car') === 'all' ? [...VEHICLE_ORDER] : (params.get('car') ?? '86_coupe').split(',')) as CarModelId[];
const views = (params.get('view') ?? (params.has('from') ? 'custom' : 'front34')).split(',');
const cells = cars.flatMap((id) => loadouts().map((mods) => build(id, mods))).flatMap((built) => views.map((view) => ({ built, view: VIEWS[view] ?? VIEWS['front34']!, name: view })));

// ---------------------------------------------------------------- drawing

const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 500);

function draw(): void {
  const [w, h] = [innerWidth, innerHeight];
  const wanted = Number(params.get('cols') ?? 0);
  const cols = wanted || Math.ceil(Math.sqrt(cells.length));
  const rows = Math.ceil(cells.length / cols);
  renderer.setScissorTest(true);
  cells.forEach(({ built, view, name }, i) => {
    const [vw, vh] = [Math.floor(w / cols), Math.floor(h / rows)];
    const [x, y] = [(i % cols) * vw, h - (Math.floor(i / cols) + 1) * vh];
    renderer.setViewport(x, y, vw, vh);
    renderer.setScissor(x, y, vw, vh);
    camera.aspect = vw / vh;
    camera.fov = (view.fov ?? 26) / Number(params.get('zoom') ?? 1);
    const { spec, config } = built.vehicle;
    const middle = spec.halfExtents.y + config.rideHeight;
    camera.position.set(view.from[0], view.from[1] + middle, view.from[2]);
    const at = view.at ?? [0, 0, 0];
    camera.lookAt(at[0], at[1] + middle, at[2]);
    camera.updateProjectionMatrix();
    ground.visible = name !== 'under';
    built.group.visible = true;
    renderer.render(scene, camera);
    built.group.visible = false;
  });
}

/** Draw calls and triangles for one car alone, without ground or shadows. */
function measure(built: Build): { calls: number; triangles: number } {
  renderer.setScissorTest(false);
  renderer.shadowMap.autoUpdate = false;
  ground.visible = false;
  built.group.visible = true;
  renderer.render(scene, camera);
  built.group.visible = false;
  renderer.shadowMap.autoUpdate = true;
  return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
}

let frames = 0;
function loop(): void {
  draw();
  if (++frames === 3) {
    const { built } = cells[0]!;
    const all = measure(built);
    draw();
    Object.assign(window, {
      __ready: {
        ...all,
        addedMeshes: built.meshes.size,
        addedTriangles: Math.round(built.triangles),
        buildMs: Math.round(built.buildMs * 10) / 10,
        parts: Object.fromEntries([...built.meshes].map(([name, mesh]) => [name, mesh.geometry.index!.count / 3])),
      },
    });
  }
  if (frames < 3 || params.has('live')) requestAnimationFrame(loop);
}
loop();
