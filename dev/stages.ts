import * as THREE from 'three';
import { CameraRig } from '../src/core/camera-rig.ts';
import { createRenderer } from '../src/core/renderer.ts';
import { createLook } from '../src/look/index.ts';
import { createPhysics } from '../src/physics/index.ts';
import { clampConfig } from '../src/shared/contract.ts';
import type { DriverInput, VehicleModelId } from '../src/shared/contract.ts';
import { stockConfig } from '../src/shared/vehicle-catalog.ts';
import { STAGES, StageJudge, createStageLayout, createStageView, flatOut, stageCameraAt, stageCameras, stageShot } from '../src/stages/index.ts';
import { createVehicleView } from '../src/vehicles/index.ts';

/**
 * Survival stage viewer. URL parameters:
 *   stage   id (default the first); keys 1-8 switch
 *   car     model id (hyper_halo); tune: JSON of changes to the stock car, mods included
 *   burn    metres before the lip at which nitrous goes on (60)
 *   cam     start | run_in | lip | targets | landing | chase | side | over | auto (default auto: the stage's own cameras)
 *   time    seconds to simulate before the picture (0)
 *   sheet   n: a whole attempt as a contact sheet of n frames
 *   live    1 = keep running and start over when it ends
 *   look    0 = without the ink; hud 0 = no read-out; col 1 = colliders
 */
const params = new URLSearchParams(location.search);
const num = (key: string, fallback: number): number => (params.has(key) ? Number(params.get(key)) : fallback);
const container = document.querySelector<HTMLDivElement>('#app')!;
const info = document.querySelector<HTMLDivElement>('#info')!;
info.hidden = params.get('hud') === '0';

const renderer = createRenderer(container);
const id = params.get('stage') ?? STAGES[0]!.id;
const built = performance.now();
const stage = createStageLayout(id);
const layoutMs = performance.now() - built;
const view = createStageView(stage, renderer);
const viewMs = performance.now() - built - layoutMs;
const config = clampConfig({ ...stockConfig((params.get('car') ?? 'hyper_halo') as VehicleModelId), ...JSON.parse(params.get('tune') ?? '{}') });
const physics = await createPhysics(stage);
const car = createVehicleView(config.modelId, config.mods);
const judge = new StageJudge(stage);
const cameras = stageCameras(stage);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(view.fog.color, view.fog.near, view.fog.far);
scene.environment = view.environment;
scene.add(view.root, car.root, car.effects);
const camera = new THREE.PerspectiveCamera(60, container.clientWidth / container.clientHeight, 0.1, 3000);
const look = params.get('look') === '0' ? null : createLook(renderer);
look?.adopt(scene);

if (params.get('col') === '1') {
  for (const c of stage.colliders) {
    const { shape } = c;
    let g: THREE.BufferGeometry;
    if (shape.type === 'box') g = new THREE.BoxGeometry(shape.halfExtents.x * 2, shape.halfExtents.y * 2, shape.halfExtents.z * 2);
    else if (shape.type === 'trimesh') {
      g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(shape.vertices, 3));
      g.setIndex(new THREE.BufferAttribute(shape.indices, 1));
    } else continue;
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: { asphalt: 0x00ffff, grass: 0x00ff00, rock: 0xff8800, metal: 0xffffff }[c.surface as string] ?? 0xff2244, wireframe: true }));
    mesh.position.copy(c.position);
    scene.add(mesh);
  }
}

/** The game's own chase camera, to see what a player sees. */
const rig = new CameraRig(renderer.domElement, stage, () => judge.cursor);

const input: DriverInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitrous: false };
const STEP = 1 / 60;
/** Frames in which the game's chase camera was under the ground or a deck. */
let buriedFrames = 0;

function reset(): void {
  physics.reset(config);
  physics.drainImpacts();
  physics.drainLostParts();
  judge.reset();
  car.repair();
  view.resetProps();
  rig.startDriving('chase', physics.vehicle);
}

function step(): boolean {
  physics.step(STEP, flatOut(physics.vehicle, judge, input, { nitrousFrom: stage.lipMeters - num('burn', 60) }));
  for (const hit of physics.drainImpacts()) {
    judge.onImpact(hit);
    car.applyImpact(hit);
  }
  for (const part of physics.drainLostParts()) car.losePart(part);
  const isOver = judge.update(STEP, physics.vehicle, physics.damage, physics.movedProps);
  view.syncProps(physics.movedProps);
  car.update(STEP, physics.vehicle, physics.damage);
  view.update(STEP, physics.vehicle.position, judge.cursor);
  rig.update(STEP, physics.vehicle);
  const c = rig.camera.position;
  if (stage.groundHeight({ x: c.x, y: 1e4, z: c.z }) > c.y) buriedFrames++;
  return isOver;
}

const target = new THREE.Vector3();
function placeCamera(mode: string): void {
  const p = physics.vehicle.position;
  camera.fov = 60;
  if (mode === 'start') {
    const s = stage.spawn.position;
    camera.position.set(0, s.y + 3, s.z + 7.4);
    camera.lookAt(0, stage.plan.lip.y + 6, -stage.lipMeters);
    camera.fov = 64;
  } else if (mode === 'chase') {
    camera.position.copy(rig.camera.position);
    camera.quaternion.copy(rig.camera.quaternion);
    camera.fov = rig.camera.fov;
  } else if (mode === 'side') {
    camera.position.set(p.x - 9, p.y + 1.6, p.z - 2);
    camera.lookAt(p.x, p.y + 0.3, p.z);
    camera.fov = 48;
  } else if (mode === 'over') {
    const middle = (stage.lipMeters + stage.landingMeters) / 2;
    camera.position.set(-num('out', 210), stage.plan.lip.y + num('up', 120), -middle + num('back', 130));
    camera.lookAt(0, stage.plan.lip.y - 6, -middle);
    camera.fov = 52;
  } else {
    const shot = stageShot(cameras.find((c) => c.id === mode) ?? stageCameraAt(cameras, judge.cursor), p, Math.max(stage.plan.seaLevel, stage.groundHeight(p)));
    camera.position.copy(shot.position);
    camera.lookAt(target.copy(shot.target));
    camera.fov = shot.fov;
  }
  camera.updateProjectionMatrix();
}

const totals = { calls: 0, triangles: 0 };
function render(mode: string): void {
  placeCamera(mode);
  renderer.info.autoReset = false;
  renderer.info.reset();
  if (look) look.render(scene, camera);
  else renderer.render(scene, camera);
  totals.calls = Math.max(totals.calls, renderer.info.render.calls);
  totals.triangles = Math.max(totals.triangles, renderer.info.render.triangles);
}

const caption = (): string => {
  const r = judge.result();
  return `${judge.elapsed.toFixed(1)}s  ${physics.vehicle.speedKmh.toFixed(0)} km/h  ${r.cleared}/${stage.stage.count}  ${r.jumpMeters.toFixed(0)} m  ${physics.damage.totaledPercent.toFixed(0)}%  ${judge.phase}`;
};
const finish = (extra: object = {}): void => {
  const r = judge.result();
  (window as unknown as { __ready: unknown }).__ready = {
    stage: id, car: config.modelId, buriedFrames, ...totals, layoutMs: Math.round(layoutMs), viewMs: Math.round(viewMs), props: stage.props.length,
    textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries, cleared: r.cleared, jump: Math.round(r.jumpMeters), points: r.points, hasSurvived: r.hasSurvived, ...extra,
  };
  info.textContent = `${stage.stage.name}   ${totals.calls} calls  ${totals.triangles} tris\n${caption()}`;
};

reset();
const mode = params.get('cam') ?? 'auto';
const frames = num('sheet', 0);
if (frames > 0) {
  // Two passes: the first finds out how long it takes, so the frames can be spread over the good part.
  while (!step() && judge.elapsed < 45);
  const total = judge.elapsed;
  reset();
  let lipAt = 0;
  while (judge.phase === 'in_run' && judge.elapsed < total) step();
  lipAt = judge.elapsed;
  reset();
  const early = Math.max(1, Math.round(frames * 0.25));
  const end = Math.min(total, lipAt + 11);
  const late = Math.max(1, frames - early - 1);
  // Even steps down the in-run, then closer together around the take-off and the landing.
  const times = Array.from({ length: frames }, (_, i) =>
    i < early ? 0.3 + ((lipAt - 0.5) * i) / early : lipAt + 0.15 + (end - lipAt - 0.15) * ((i - early) / late) ** 1.25);
  const columns = 4;
  const [w, h] = [640, 360];
  const sheet = document.createElement('canvas');
  sheet.id = 'sheet';
  sheet.width = columns * w;
  sheet.height = Math.ceil(frames / columns) * h;
  const ctx = sheet.getContext('2d')!;
  for (const [i, t] of times.entries()) {
    while (judge.elapsed < t - 1e-6 && !step());
    render(mode);
    const [x, y] = [(i % columns) * w, Math.floor(i / columns) * h];
    ctx.drawImage(renderer.domElement, x, y, w, h);
    ctx.fillStyle = '#000b';
    ctx.fillRect(x, y, 330, 24);
    ctx.fillStyle = '#fff';
    ctx.font = '15px sans-serif';
    ctx.fillText(caption(), x + 6, y + 17);
  }
  while (!step() && judge.elapsed < 45);
  document.body.append(sheet);
  finish({ lines: judge.result().lines, seconds: judge.elapsed });
} else {
  for (let t = 0; t < num('time', 0); t += STEP) step();
  if (num('time', 0) === 0) {
    // Let it settle on its springs without setting off.
    for (let i = 0; i < 30; i++) physics.step(STEP, { throttle: 0, brake: 1, steer: 0, handbrake: true });
    car.update(STEP, physics.vehicle, physics.damage);
    view.update(STEP, physics.vehicle.position, 0);
  }
  render(mode);
  render(mode);
  finish();
  if (params.get('live') === '1') {
    let pause = 0;
    renderer.setAnimationLoop(() => {
      if (pause > 0 && --pause === 0) reset();
      if (step() && pause === 0) pause = 90;
      render(mode);
      finish();
    });
  }
}
addEventListener('keydown', (e) => {
  const next = STAGES[Number(e.key) - 1];
  if (!next) return;
  params.set('stage', next.id);
  location.search = params.toString();
});
addEventListener('resize', () => {
  camera.aspect = container.clientWidth / container.clientHeight;
  renderer.setSize(container.clientWidth, container.clientHeight);
  look?.resize(container.clientWidth, container.clientHeight, renderer.getPixelRatio());
});
Object.assign(window, { __stage: { stage, view, scene, camera, renderer, physics, judge, step, render, reset, car } });
