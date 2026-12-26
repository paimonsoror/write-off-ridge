/**
 * The game with and without its drawn look, on a fixed set of shots.
 *   shot=<a name from SHOTS>   which picture (default chase)
 *   look=0|1|2|3|on     0 = plain render, 1..3 = strengths, on = what the game ships with
 *   aa=0                canvas without its own anti-aliasing, as the game should run with the look
 *   ui=1                show the interface too
 *   live=1              keep running instead of freezing on the picture
 * `window.__look` stages shots, switches strengths and times the GPU from scripts.
 */
import type * as THREE from 'three';
import { createAutopilot } from '../src/core/autopilot.ts';
import { Game } from '../src/core/game.ts';
import type { CameraRig } from '../src/core/camera-rig.ts';
import type { CameraMode, DriverInput, RollingStart, VehicleConfig, VehicleModelId } from '../src/shared/contract.ts';
import { createLook, STYLES } from '../src/look/index.ts';
import { stockConfig } from '../src/shared/vehicle-catalog.ts';

const params = new URLSearchParams(location.search);

/** The parts of the game a shot needs to reach into. */
interface Inside {
  phase: string;
  lastFrameMs: number;
  scene: THREE.Scene;
  rig: CameraRig;
  config: VehicleConfig;
  cameraMode: CameraMode;
  resetRun(config: VehicleConfig, start?: RollingStart): void;
  frame(now: number): void;
  useDrivingCamera(mode: CameraMode, state: unknown): void;
}

interface Shot {
  car: VehicleModelId;
  tune?: Partial<VehicleConfig>;
  start?: RollingStart;
  camera: CameraMode | 'tracking' | { radius: number; height: number; angle: number };
  /** Seconds simulated before the picture. */
  seconds: number;
  wander?: number;
  /** Fixed controls instead of the test driver. */
  input?: DriverInput;
  /** Keep going until the car is a write-off, then for `seconds` more. */
  untilWrecked?: boolean;
}

const RECKLESS: Partial<VehicleConfig> = { crashBounce: 1, suspensionDamping: 2, chassisDurability: 1.4 };
const FLAT_OUT: DriverInput = { throttle: 1, brake: 0, steer: 0, handbrake: false };

const SHOTS: Record<string, Shot> = {
  garage: { car: '86_coupe', camera: { radius: 6.4, height: 1.15, angle: Math.PI * 0.8 }, seconds: 2 },
  muscle: { car: 'muscle_gt', camera: { radius: 6.6, height: 0.9, angle: Math.PI * 1.2 }, seconds: 2 },
  chase: { car: '86_coupe', start: { distanceMeters: 860, lateral: 0, speedKmh: 150 }, camera: 'chase', seconds: 1.1 },
  pillars: { car: 'hyper_halo', start: { distanceMeters: 1590, lateral: 0, speedKmh: 200 }, camera: 'chase', seconds: 0.7 },
  jump: { car: 'v12_wedge', start: { distanceMeters: 1335, lateral: 0, speedKmh: 150 }, camera: 'tracking', seconds: 2.5 },
  wreck: { car: 'muscle_gt', tune: { ...RECKLESS, chassisDurability: 0.5 }, start: { distanceMeters: 905, lateral: 0, speedKmh: 165 }, camera: 'tracking', seconds: 1, untilWrecked: true, input: { ...FLAT_OUT, steer: -0.5 } },
  cockpit: { car: '86_coupe', start: { distanceMeters: 860, lateral: 0, speedKmh: 120 }, camera: 'cockpit', seconds: 1.1 },
  cabinMuscle: { car: 'muscle_gt', start: { distanceMeters: 1590, lateral: 0, speedKmh: 150 }, camera: 'cockpit', seconds: 0.4 },
  cabinHalo: { car: 'hyper_halo', start: { distanceMeters: 330, lateral: 0, speedKmh: 150 }, camera: 'cockpit', seconds: 0.6 },
  cabinWrecked: { car: 'baja_hauler', tune: { ...RECKLESS, chassisDurability: 0.5 }, start: { distanceMeters: 905, lateral: 0, speedKmh: 150 }, camera: 'cockpit', seconds: 2.5, untilWrecked: true, input: { ...FLAT_OUT, steer: -0.5 } },
  burning: { car: '86_coupe', tune: { ...RECKLESS, chassisDurability: 0.5 }, start: { distanceMeters: 905, lateral: 0, speedKmh: 165 }, camera: 'chase', seconds: 6, untilWrecked: true, input: { ...FLAT_OUT, steer: 0.4 } },
  vista: { car: 'micro_van', start: { distanceMeters: 330, lateral: 0, speedKmh: 90 }, camera: 'far', seconds: 1 },
};

/** Same sparks every time, so two renders can be compared. */
function seedRandom(): void {
  let seed = 20261226;
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

if (params.get('aa') === '0') {
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, options?: object) {
    return real.call(this, kind as '2d', kind === 'webgl2' ? { ...options, antialias: false } : options);
  } as typeof real;
}

localStorage.clear();
const uiRoot = document.querySelector<HTMLElement>('#ui')!;
uiRoot.hidden = params.get('ui') !== '1';
// Without its own ink, so this page can switch strengths and time the passes.
const game = await Game.create(document.querySelector<HTMLElement>('#stage')!, uiRoot, undefined, false);
const inside = game as unknown as Inside;
const { renderer } = game;
renderer.setAnimationLoop(null);

const look = createLook(renderer);
const threeRender = renderer.render.bind(renderer);
/** Wraps every pass while the GPU is being timed. */
let onPass = (draw: () => void): void => draw();
const plainRender = (scene: THREE.Object3D, camera: THREE.Camera): void => onPass(() => threeRender(scene, camera));
const LOOKS = [null, STYLES.light, STYLES.inked, STYLES.pulp] as const;
let isPlain = false;
let isInside = false;
/** 0 = no ink pass and no adopted materials: only before the first inked frame. */
function setLook(value: string): void {
  const style = value === 'on' ? STYLES.inked : LOOKS[Number(value)];
  isPlain = !style;
  if (style) look.setStyle(style);
}
setLook(params.get('look') ?? 'on');
renderer.render = (scene, camera) => {
  if (isPlain || isInside) return plainRender(scene, camera);
  isInside = true;
  look.render(scene as THREE.Scene, camera as THREE.PerspectiveCamera);
  isInside = false;
};

let now = 0;
const run = (seconds: number): void => {
  for (let i = 0; i < Math.round(seconds * 60); i++) inside.frame((now += 1000 / 60));
};

function stage(name: string): string {
  const shot = SHOTS[name];
  if (!shot) throw new Error(`No shot called ${name}`);
  seedRandom();
  now = inside.lastFrameMs || 1;
  const config = { ...stockConfig(shot.car), ...shot.tune };
  inside.config = config;
  inside.rig.drivingLift = 0;
  if (typeof shot.camera === 'object') {
    game.enterGarage();
    inside.rig.startOrbit({ ...shot.camera, spin: 0 });
    run(shot.seconds);
  } else {
    inside.resetRun(config, shot.start);
    inside.phase = 'racing';
    const pilot = createAutopilot(game.track, { cruiseKmh: shot.start!.speedKmh, rampKmh: shot.start!.speedKmh, wander: shot.wander ?? 0, clearance: 0.3 });
    game.driver = () => shot.input ?? pilot.drive(game.physics.vehicle);
    if (shot.camera === 'tracking') inside.rig.startDriving('tracking', game.physics.vehicle);
    else inside.useDrivingCamera(shot.camera, game.physics.vehicle);
    for (let i = 0; shot.untilWrecked && i < 1200 && !game.physics.damage.isWrecked; i++) run(1 / 60);
    run(shot.seconds);
  }
  const { calls, triangles } = renderer.info.render;
  return `${name}: ${inside.phase} ${game.physics.vehicle.speedKmh.toFixed(0)} km/h ${game.physics.damage.totaledPercent.toFixed(0)}% ${calls} calls ${(triangles / 1000).toFixed(0)}k tris`;
}

/** Median GPU milliseconds for the picture on screen, whole frame and per pass, from timer queries. */
async function time(frames = 40): Promise<{ gpuMs: number; passes: number[] }> {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number } | null;
  if (!ext) throw new Error('No GPU timer here');
  const median = (values: number[]): number => values.toSorted((a, b) => a - b)[values.length >> 1] ?? NaN;
  const samples: number[][] = [];
  for (let i = 0; i < frames; i++) {
    const queries: WebGLQuery[] = [];
    onPass = (draw) => {
      const query = gl.createQuery();
      queries.push(query);
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
      draw();
      gl.endQuery(ext.TIME_ELAPSED_EXT);
    };
    redraw();
    onPass = (draw) => draw();
    gl.flush();
    const last = queries.at(-1)!;
    while (!gl.getQueryParameter(last, gl.QUERY_RESULT_AVAILABLE)) await new Promise((r) => setTimeout(r, 1));
    samples.push(queries.map((q) => (gl.getQueryParameter(q, gl.QUERY_RESULT) as number) / 1e6));
    for (const q of queries) gl.deleteQuery(q);
  }
  return {
    gpuMs: median(samples.map((s) => s.reduce((a, b) => a + b, 0))),
    passes: samples[0]!.map((_, i) => median(samples.map((s) => s[i]!))),
  };
}

const redraw = (): void => renderer.render(inside.scene, inside.rig.camera);
const bench = { game, look, stage, run, time, redraw, setLook, shots: Object.keys(SHOTS) };
Object.assign(window, { __look: bench });
const label = stage(params.get('shot') ?? 'chase');
if (params.get('live') === '1') renderer.setAnimationLoop((t) => inside.frame(t));
Object.assign(window, { __ready: label });
