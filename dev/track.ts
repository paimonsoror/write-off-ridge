import * as THREE from 'three';
import { createRenderer } from '../src/core/renderer.ts';
import { STYLES, createLook } from '../src/look/index.ts';
import type { StyleName } from '../src/look/index.ts';
import type { ColliderSpec } from '../src/shared/contract.ts';
import { COURSES, createTrackLayout, createTrackView } from '../src/track/index.ts';
import { LOOKS } from './track-looks.ts';

/**
 * Track viewer. URL parameters:
 *   d      distance along the course (default 0)
 *   x      lateral offset of the camera, + = right
 *   back   metres behind d (6), h: camera height above the road (2.5), pitch/yaw in degrees
 *   fov    vertical field of view (62)
 *   course id of the course (coast), or the name of a look being tried out (dev/track-looks.ts)
 *   seed   course seed
 *   over   overview: camera this many metres up and behind, looking down the course
 *   side   overview from the valley side, this many metres out
 *   col    1 = overlay every nearby collider as wireframe
 *   car    1 = show a car-sized box for scale
 *   drive  km/h: fly the camera along the course and report frame times
 *   hud    0 = hide the read-out
 *   look   0 = plain render, without the ink; or a style: film, inked, refined...
 *   still  1 = draw only when `window.__track.show({ d, x, ... })` is called, with the clock stopped
 * Arrow keys / WASD move, drag looks around, C toggles colliders.
 */
const params = new URLSearchParams(location.search);
const num = (key: string, fallback: number): number => (params.has(key) ? Number(params.get(key)) : fallback);

const container = document.querySelector<HTMLDivElement>('#app');
const info = document.querySelector<HTMLDivElement>('#info');
if (!container || !info) throw new Error('missing page elements');
if (params.get('hud') === '0') info.style.display = 'none';

const renderer = createRenderer(container);
const look = params.get('look') === '0' ? null : createLook(renderer);
const style = STYLES[params.get('look') as StyleName] as (typeof STYLES)[StyleName] | undefined;
if (style) look?.setStyle(style);
const buildStart = performance.now();
const wanted = params.get('course') ?? 'coast';
const spec = [...COURSES, ...LOOKS].find((course) => course.id === wanted);
if (!spec) throw new Error(`no course called ${wanted}`);
const layout = createTrackLayout(num('seed', 1), spec);
const layoutMs = performance.now() - buildStart;
const view = createTrackView(layout, renderer);
const viewMs = performance.now() - buildStart - layoutMs;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(view.fog.color, view.fog.near, view.fog.far);
scene.environment = view.environment;
scene.add(view.root);
look?.setSun(view.toSun);
const camera = new THREE.PerspectiveCamera(num('fov', 62), container.clientWidth / container.clientHeight, 0.1, 3000);

let distance = num('d', 0);
let lateral = num('x', 0);
let height = num('h', 2.5);
let yaw = num('yaw', 0);
let pitch = num('pitch', -4);
let back = num('back', 6);
let over = num('over', 0);
let side = num('side', 0);
const drive = num('drive', 0);

const car = new THREE.Mesh(new THREE.BoxGeometry(1.96, 1.1, 4.4), new THREE.MeshStandardMaterial({ color: 0x1f8fff, metalness: 0.4, roughness: 0.35 }));
car.castShadow = true;
car.visible = params.get('car') === '1';
scene.add(car);

const COLORS: Record<string, number> = { asphalt: 0x00ffff, grass: 0x00ff00, rock: 0xff8800, ramp: 0xff00ff, bump: 0xffff00, concrete: 0xff2244, metal: 0xffffff, prop: 0xff99ff };
const overlay = new THREE.Group();
overlay.visible = params.get('col') === '1';
scene.add(overlay);
function colliderGeometry(c: ColliderSpec): THREE.BufferGeometry {
  const { shape } = c;
  if (shape.type === 'box') return new THREE.BoxGeometry(shape.halfExtents.x * 2, shape.halfExtents.y * 2, shape.halfExtents.z * 2);
  if (shape.type === 'cylinder') return new THREE.CylinderGeometry(shape.radius, shape.radius, shape.halfHeight * 2, 16);
  const g = new THREE.BufferGeometry();
  if (shape.type === 'trimesh') {
    g.setAttribute('position', new THREE.BufferAttribute(shape.vertices, 3));
    g.setIndex(new THREE.BufferAttribute(shape.indices, 1));
    return g;
  }
  // Hulls: join every pair of points; crude, but it shows the extent exactly.
  const points = shape.points;
  const lines: number[] = [];
  const n = points.length / 3;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (n <= 8 || j - i <= 2 || j - i === n / 2) lines.push(...points.slice(i * 3, i * 3 + 3), ...points.slice(j * 3, j * 3 + 3));
  g.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  return g;
}
function buildOverlay(): void {
  for (const c of layout.colliders) {
    const s = layout.locate(c.position).distance;
    // Terrain and rails are meshes covering long stretches, whatever their origin.
    if (c.shape.type !== 'trimesh' && (s < distance - 130 || s > distance + 200)) continue;
    const g = colliderGeometry(c);
    const color = COLORS[c.surface];
    const object = c.shape.type === 'hull'
      ? new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color }))
      : new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, wireframe: true }));
    object.position.copy(c.position);
    object.quaternion.copy(c.rotation);
    overlay.add(object);
  }
}
if (overlay.visible) buildOverlay();

const basis = new THREE.Matrix4();
const target = new THREE.Vector3();
function placeCamera(): void {
  const f = layout.frameAt(distance);
  const b = layout.frameAt(distance - back);
  const up = new THREE.Vector3(0, 1, 0);
  if (over > 0 || side > 0) {
    camera.position.set(f.position.x + f.right.x * (side || lateral), f.position.y + (over || 40), f.position.z + f.right.z * (side || lateral) + (over ? over * 0.9 : 0));
    const ahead = layout.frameAt(distance + (over ? over * 0.8 : 0));
    target.set(ahead.position.x, ahead.position.y, ahead.position.z);
    camera.lookAt(target);
    return;
  }
  camera.position.set(b.position.x + b.right.x * lateral, b.position.y + b.right.y * lateral + height, b.position.z + b.right.z * lateral);
  basis.lookAt(new THREE.Vector3(), new THREE.Vector3(f.tangent.x, f.tangent.y, f.tangent.z), up);
  camera.quaternion.setFromRotationMatrix(basis);
  camera.rotateY((yaw * Math.PI) / 180);
  camera.rotateX((pitch * Math.PI) / 180);
}

const keys = new Set<string>();
addEventListener('keydown', (e) => {
  keys.add(e.key.toLowerCase());
  if (e.key.toLowerCase() === 'c') {
    if (overlay.children.length === 0) buildOverlay();
    overlay.visible = !overlay.visible;
  }
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('pointermove', (e) => {
  if (e.buttons !== 1) return;
  yaw -= e.movementX * 0.2;
  pitch -= e.movementY * 0.2;
});
addEventListener('resize', () => {
  camera.aspect = container.clientWidth / container.clientHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(container.clientWidth, container.clientHeight);
  look?.resize(container.clientWidth, container.clientHeight, renderer.getPixelRatio());
});

function draw(): void {
  if (look) look.render(scene, camera);
  else renderer.render(scene, camera);
}

/** One picture from a fixed spot, for scripts. */
function show(spot: Partial<Record<'d' | 'x' | 'h' | 'yaw' | 'pitch' | 'back' | 'over' | 'side' | 'fov' | 'seconds' | 'speed', number>>): { calls: number; triangles: number } {
  distance = spot.d ?? 0;
  lateral = spot.x ?? 0;
  height = spot.h ?? 2.5;
  yaw = spot.yaw ?? 0;
  pitch = spot.pitch ?? -4;
  back = spot.back ?? 6;
  over = spot.over ?? 0;
  side = spot.side ?? 0;
  camera.fov = spot.fov ?? 62;
  camera.updateProjectionMatrix();
  // Run up to the spot, so that rain is streaked and whatever is set off by speed has gone off.
  const frames = Math.round((spot.seconds ?? 0) * 60);
  const step = (spot.speed ?? 0) / 60;
  distance -= step * frames;
  for (let i = 0; i < frames; i++) {
    distance += step;
    view.update(1 / 60, layout.frameAt(distance).position, distance);
    if (i < frames - 2) continue;
    placeCamera();
    draw();
  }
  view.update(0, layout.frameAt(distance).position, distance);
  placeCamera();
  renderer.info.reset();
  const { autoReset } = renderer.info;
  renderer.info.autoReset = false;
  draw();
  renderer.info.autoReset = autoReset;
  const { calls, triangles } = renderer.info.render;
  return { calls, triangles };
}

let last = performance.now();
let frames = 0;
const times: number[] = [];
function frame(now: number): void {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  if (drive > 0) {
    distance += (drive / 3.6) * dt;
    if (distance > layout.lengthMeters + 180) distance = 0;
  }
  const speed = keys.has('shift') ? 160 : 45;
  if (keys.has('w') || keys.has('arrowup')) distance += speed * dt;
  if (keys.has('s') || keys.has('arrowdown')) distance -= speed * dt;
  if (keys.has('a') || keys.has('arrowleft')) lateral -= 12 * dt;
  if (keys.has('d') || keys.has('arrowright')) lateral += 12 * dt;
  if (keys.has('e')) height += 12 * dt;
  if (keys.has('q')) height -= 12 * dt;
  placeCamera();
  const f = layout.frameAt(distance);
  if (car.visible) {
    car.position.set(f.position.x + f.up.x * 0.85 + f.right.x * lateral, f.position.y + 0.85, f.position.z + f.right.z * lateral);
    car.quaternion.setFromRotationMatrix(basis.lookAt(new THREE.Vector3(), new THREE.Vector3(f.tangent.x, f.tangent.y, f.tangent.z), new THREE.Vector3(f.up.x, f.up.y, f.up.z)));
  }
  view.update(dt, f.position, distance);
  draw();
  frames++;
  times.push(dt * 1000);
  if (times.length > 240) times.shift();
  if (frames >= 3) {
    const sorted = [...times].sort((a, b) => a - b);
    const { calls, triangles } = renderer.info.render;
    const stats = {
      d: Math.round(distance), zone: layout.zoneAt(distance).name, calls, triangles,
      msMedian: Number(sorted[sorted.length >> 1].toFixed(1)), ms95: Number(sorted[Math.floor(sorted.length * 0.95)].toFixed(1)),
      layoutMs: Math.round(layoutMs), viewMs: Math.round(viewMs), colliders: layout.colliders.length,
      textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries,
    };
    (window as unknown as { __ready: unknown }).__ready = stats;
    if (info && frames % 10 === 3) info.textContent = `${stats.zone}  ${stats.d} m   ${calls} calls  ${triangles} tris  ${stats.msMedian} ms`;
  }
  requestAnimationFrame(frame);
}
Object.assign(window, { __track: { layout, view, scene, camera, renderer, look, show, layoutMs, viewMs } });
if (params.get('still') === '1') Object.assign(window, { __ready: show({}) });
else requestAnimationFrame(frame);
