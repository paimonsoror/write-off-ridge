import * as THREE from 'three';
import { createAutopilot } from '../src/core/autopilot.ts';
import { CameraRig } from '../src/core/camera-rig.ts';
import { createRenderer } from '../src/core/renderer.ts';
import { RunJudge } from '../src/core/run-judge.ts';
import { STYLES, createLook } from '../src/look/index.ts';
import type { StyleName } from '../src/look/index.ts';
import { createPhysics } from '../src/physics/index.ts';
import type { DriverInput, VehicleModelId } from '../src/shared/contract.ts';
import { clampConfig, stockConfig } from '../src/shared/vehicle-catalog.ts';
import { COURSES, createTrackLayout, createTrackView } from '../src/track/index.ts';
import { createVehicleView } from '../src/vehicles/index.ts';
import { LOOKS } from './track-looks.ts';

/**
 * Drive a course in its own weather, with the real physics and chase camera. URL parameters:
 *   course  id (cold_shoulder); car: model id (muscle_gt)
 *   from    metres down the course to start at, `at` metres right of the middle, already doing `kmh`
 *   auto    cruising speed in km/h: let the robot drive. Otherwise arrow keys or WASD, space for the handbrake
 *   look    0 = plain render, without the ink; or a style: film, inked, refined...
 *   still   1 = stopped clock; `window.__drive.show({ from, at, kmh, auto, seconds })` runs ahead and draws one picture
 * R starts over.
 */
const params = new URLSearchParams(location.search);
const num = (key: string, fallback: number): number => (params.has(key) ? Number(params.get(key)) : fallback);
const container = document.querySelector<HTMLDivElement>('#app')!;
const info = document.querySelector<HTMLDivElement>('#info')!;
if (params.get('hud') === '0') info.style.display = 'none';

const wanted = params.get('course') ?? 'cold_shoulder';
const spec = [...COURSES, ...LOOKS].find((course) => course.id === wanted);
if (!spec) throw new Error(`no course called ${wanted}`);
const renderer = createRenderer(container);
const look = params.get('look') === '0' ? null : createLook(renderer);
const style = STYLES[params.get('look') as StyleName] as (typeof STYLES)[StyleName] | undefined;
if (style) look?.setStyle(style);
const track = createTrackLayout(1, spec);
const view = createTrackView(track, renderer);
const physics = await createPhysics(track);
const config = clampConfig(stockConfig((params.get('car') ?? 'muscle_gt') as VehicleModelId));
const car = createVehicleView(config.modelId, config.mods);
const judge = new RunJudge(track);
const rig = new CameraRig(renderer.domElement, track, () => judge.cursor);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(view.fog.color, view.fog.near, view.fog.far);
scene.environment = view.environment;
scene.add(view.root, car.root, car.effects);
look?.adopt(scene);

const STEP = 1 / 60;
const input: DriverInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const keys = new Set<string>();
let auto = num('auto', 0);
let pilot = createAutopilot(track, { cruiseKmh: auto || 90, rampKmh: auto || 90 });

function reset(from = num('from', 0), lateral = num('at', 0), kmh = num('kmh', 0)): void {
  pilot = createAutopilot(track, { cruiseKmh: auto || 90, rampKmh: auto || 90 });
  physics.reset(config, from > 0 || kmh > 0 ? { distanceMeters: from, lateral, speedKmh: kmh } : undefined);
  physics.drainImpacts();
  physics.drainLostParts();
  judge.reset();
  judge.cursor = from;
  car.repair();
  view.resetProps();
  rig.startDriving('chase', physics.vehicle);
}

function drive(): DriverInput {
  if (auto > 0) return pilot.drive(physics.vehicle);
  const is = (...names: string[]): number => (names.some((name) => keys.has(name)) ? 1 : 0);
  input.throttle = is('w', 'arrowup');
  input.brake = is('s', 'arrowdown');
  input.steer += (is('d', 'arrowright') - is('a', 'arrowleft') - input.steer) * 0.12;
  input.handbrake = is(' ') === 1;
  return input;
}

function step(dt: number): void {
  physics.step(dt, drive());
  for (const hit of physics.drainImpacts()) car.applyImpact(hit);
  for (const part of physics.drainLostParts()) car.losePart(part);
  judge.update(dt, physics.vehicle, physics.damage);
  view.syncProps(physics.movedProps);
  car.update(dt, physics.vehicle, physics.damage);
  view.update(dt, physics.vehicle.position, judge.cursor, physics.vehicle);
  rig.update(dt, physics.vehicle);
}

const cost = { calls: 0, triangles: 0 };
function draw(): void {
  renderer.info.autoReset = false;
  renderer.info.reset();
  if (look) look.render(scene, rig.camera);
  else renderer.render(scene, rig.camera);
  cost.calls = renderer.info.render.calls;
  cost.triangles = renderer.info.render.triangles;
}

function show(spot: { from?: number; at?: number; kmh?: number; auto?: number; seconds?: number }): object {
  auto = spot.auto ?? 0;
  reset(spot.from ?? 0, spot.at ?? 0, spot.kmh ?? 0);
  const frames = Math.round((spot.seconds ?? 1) * 60);
  for (let i = 0; i < frames; i++) {
    step(STEP);
    if (i >= frames - 2) draw();
  }
  return { ...cost, at: Math.round(judge.cursor), kmh: Math.round(physics.vehicle.speedKmh), totaled: Math.round(physics.damage.totaledPercent) };
}

addEventListener('keydown', (e) => {
  keys.add(e.key.toLowerCase());
  if (e.key.toLowerCase() === 'r') reset();
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('resize', () => {
  rig.camera.aspect = container.clientWidth / container.clientHeight;
  rig.camera.updateProjectionMatrix();
  renderer.setSize(container.clientWidth, container.clientHeight);
  look?.resize(container.clientWidth, container.clientHeight, renderer.getPixelRatio());
});

Object.assign(window, { __track: { show, layoutMs: 0, viewMs: 0 }, __drive: { show, renderer, view, physics, cost } });
reset();
if (params.get('still') === '1') {
  Object.assign(window, { __ready: show({}) });
} else {
  let last = performance.now();
  let frames = 0;
  const times: number[] = [];
  const work: number[] = [];
  const frame = (now: number): void => {
    const dt = Math.min(0.1, (now - last) / 1000);
    times.push(now - last);
    last = now;
    const begun = performance.now();
    step(dt);
    draw();
    work.push(performance.now() - begun);
    if (times.length > 300) {
      times.shift();
      work.shift();
    }
    if (++frames % 20 === 0) {
      const middle = (list: readonly number[], q: number): number => [...list].sort((a, b) => a - b)[Math.floor(list.length * q)]!;
      const stats = {
        d: Math.round(judge.cursor), kmh: Math.round(physics.vehicle.speedKmh), totaled: Math.round(physics.damage.totaledPercent), ...cost,
        frameMs: Number(middle(times, 0.5).toFixed(1)), frame95: Number(middle(times, 0.95).toFixed(1)), workMs: Number(middle(work, 0.5).toFixed(1)),
      };
      info.textContent = `${spec.name}  ${stats.d} m  ${stats.kmh} km/h  totaled ${stats.totaled}%   ${stats.calls} calls  ${stats.triangles} tris  ${stats.frameMs} ms`;
      Object.assign(window, { __ready: stats });
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
