/**
 * The game with and without its drawn look, on a fixed set of shots.
 *   shot=<a name from SHOTS>   which picture (default chase)
 *   look=plain|on|<style>   plain render, what the game ships with, or a name from STYLES
 *   aa=0                canvas without its own anti-aliasing, as the game should run with the look
 *   ui=1                show the interface too
 *   live=1              keep running instead of freezing on the picture
 * `window.__look` stages shots, switches strengths and times the GPU from scripts.
 */
import * as THREE from 'three';
import { createAutopilot } from '../src/core/autopilot.ts';
import { Game } from '../src/core/game.ts';
import { createGameUi } from '../src/ui/index.ts';
import type { CameraRig } from '../src/core/camera-rig.ts';
import type { CameraMode, DriverInput, RollingStart, VehicleConfig, VehicleModelId } from '../src/shared/contract.ts';
import { createLook, STYLES } from '../src/look/index.ts';
import type { TrackView } from '../src/shared/view-contract.ts';
import type { LookStyle, StyleName } from '../src/look/index.ts';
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
  view: { root: THREE.Object3D };
  readonly trackView: TrackView;
  travel(id: string | null): Promise<void>;
  resetRun(config: VehicleConfig, start?: RollingStart): void;
  frame(now: number): void;
  useDrivingCamera(mode: CameraMode, state: unknown): void;
}

/** A camera fixed to the parked vehicle: where it is and what it looks at, in the vehicle's own metres. */
interface Portrait {
  from: [number, number, number];
  look: [number, number, number];
  fov: number;
}

interface Shot {
  car: VehicleModelId;
  tune?: Partial<VehicleConfig>;
  start?: RollingStart;
  camera: CameraMode | 'tracking' | { radius: number; height: number; angle: number } | Portrait;
  /** A survival stage to go to first. */
  course?: string;
  /** Seconds simulated before the picture. */
  seconds: number;
  wander?: number;
  /** Fixed controls instead of the test driver. */
  input?: DriverInput;
  /** Keep going until the car has been off the ground this long. */
  untilAirborne?: number;
  /** Keep going until the car is a write-off, then for `seconds` more. */
  untilWrecked?: boolean;
  /** The coast in weather it never has, as a rehearsal for courses that do. */
  air?: Air;
}

interface Air {
  /** Colour, metres to where it starts and to where nothing can be seen. */
  fog: [number, number, number];
  sun: [number, number];
  fill: [above: number, below: number, power: number];
  sky: Record<'zenith' | 'middle' | 'haze' | 'ground' | 'deep' | 'shallow', number>;
}

const NIGHT: Air = { fog: [0x1b2240, 120, 1500], sun: [0xaebfff, 0.9], fill: [0x3a4a8a, 0x2a2430, 1.1], sky: { zenith: 0x080c22, middle: 0x121a3c, haze: 0x1b2240, ground: 0x0c1020, deep: 0x060a1c, shallow: 0x12204a } };
const MOOR: Air = { fog: [0xc6cdcc, 12, 150], sun: [0xf0f0e8, 0.7], fill: [0xd4dcdc, 0x8a8f80, 2.1], sky: { zenith: 0xb8c2c4, middle: 0xc2cacb, haze: 0xc6cdcc, ground: 0xb0b8b4, deep: 0x8a9698, shallow: 0xa8b4b4 } };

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
  crash1: { car: '86_coupe', tune: { ...RECKLESS, chassisDurability: 0.5 }, start: { distanceMeters: 905, lateral: 0, speedKmh: 165 }, camera: 'tracking', seconds: 1.6, untilWrecked: true, input: { ...FLAT_OUT, steer: 0.4 } },
  crash3: { car: 'v12_wedge', tune: { ...RECKLESS, chassisDurability: 0.5 }, start: { distanceMeters: 905, lateral: 0, speedKmh: 175 }, camera: 'tracking', seconds: 1.3, untilWrecked: true, input: { ...FLAT_OUT, steer: -0.5 } },
  night: { car: 'v12_wedge', start: { distanceMeters: 470, lateral: 0, speedKmh: 170 }, camera: 'chase', seconds: 0.8, air: NIGHT },
  moor: { car: 'v12_wedge', start: { distanceMeters: 470, lateral: 0, speedKmh: 170 }, camera: 'chase', seconds: 0.8, air: MOOR },
  speed: { car: 'muscle_gt', start: { distanceMeters: 1700, lateral: 1.5, speedKmh: 190 }, camera: 'chase', seconds: 0.8 },
  bends: { car: 'v12_wedge', start: { distanceMeters: 470, lateral: 0, speedKmh: 170 }, camera: 'chase', seconds: 0.8 },
  snow: { car: 'muscle_gt', course: 'cold_shoulder', start: { distanceMeters: 250, lateral: 0, speedKmh: 120 }, camera: 'chase', seconds: 1.2 },
  snowBus: { car: 'school_bus', course: 'cold_shoulder', start: { distanceMeters: 330, lateral: -1.5, speedKmh: 95 }, camera: 'chase', seconds: 1.2 },
  avalanche: { car: 'muscle_gt', course: 'cold_shoulder', start: { distanceMeters: 860, lateral: 0, speedKmh: 130 }, camera: 'chase', seconds: 2.6 },
  bus: { car: 'school_bus', start: { distanceMeters: 860, lateral: 0, speedKmh: 105 }, camera: 'chase', seconds: 1.0 },
  bike: { car: 'sport_bike', start: { distanceMeters: 860, lateral: 0, speedKmh: 130 }, camera: 'chase', seconds: 1.0 },
  bikeSide: { car: 'moped', start: { distanceMeters: 860, lateral: 0, speedKmh: 80 }, camera: 'tracking', seconds: 1.0 },
  rider: { car: 'moped', camera: { from: [1.15, 1.05, -1.9], look: [0, 0.78, 0.05], fov: 36 }, seconds: 1.5 },
  riderBike: { car: 'sport_bike', camera: { from: [-1.3, 0.75, -2.1], look: [0, 0.62, -0.05], fov: 34 }, seconds: 1.5 },
  riderQuad: { car: 'quad', camera: { from: [0.95, 1.12, -1.75], look: [0, 0.98, 0.1], fov: 34 }, seconds: 1.5 },
  riderTrike: { car: 'tricycle', camera: { from: [1.25, 1.0, -2.1], look: [0, 0.72, 0], fov: 36 }, seconds: 1.5 },
  survival: { car: 'muscle_gt', course: 'forty_cars', start: { distanceMeters: 0, lateral: 0, speedKmh: 0 }, camera: 'chase', seconds: 0, untilAirborne: 0.9, input: FLAT_OUT },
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
const game = await Game.create(document.querySelector<HTMLElement>('#stage')!, uiRoot, { createUi: createGameUi, style: null });
const inside = game as unknown as Inside;
const { renderer } = game;
renderer.setAnimationLoop(null);

const look = createLook(renderer);
const threeRender = renderer.render.bind(renderer);
/** Wraps every pass while the GPU is being timed. */
let onPass = (draw: () => void, _name: string): void => draw();
const plainRender = (scene: THREE.Object3D, camera: THREE.Camera): void => onPass(() => threeRender(scene, camera), scene === inside.scene ? 'scene' : ((scene.children[0] as THREE.Mesh | undefined)?.material as THREE.Material | undefined)?.name ?? '?');
let isPlain = false;
let isInside = false;
/** Plain means no pass and no adopted materials: only before the first styled frame. */
/** `film:edges=2,contact=0` leaves out parts of the film look, to see what each costs. */
function setLook(value: string): void {
  const [name = '', extras] = value.split(':');
  let style: LookStyle | null = name === 'plain' ? null : (STYLES[name as StyleName] ?? STYLES.inked);
  if (style && 'film' in style && extras) style = { ...style, spare: Object.fromEntries(extras.split(',').map((e) => e.split('=')).map(([k, v]) => [k, k === 'edges' ? Number(v) : v !== '0'])) };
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

let clearAir: (() => void) | null = null;
/** Hang other weather over the course that is on, until the next shot. */
function hang({ fog, sun, fill, sky }: Air): void {
  const { scene } = inside;
  const undo: (() => void)[] = [];
  const set = (color: THREE.Color, hex: number): void => {
    const was = color.getHex();
    undo.push(() => color.setHex(was));
    color.setHex(hex);
  };
  const haze = scene.fog as THREE.Fog;
  const { near, far } = haze;
  undo.push(() => Object.assign(haze, { near, far }));
  set(haze.color, fog[0]);
  Object.assign(haze, { near: fog[1], far: fog[2] });
  const seen = new Set<THREE.Color>();
  scene.traverse((o) => {
    const light = o as THREE.HemisphereLight & THREE.DirectionalLight;
    if (light.isHemisphereLight || light.isDirectionalLight) {
      const { intensity } = light;
      undo.push(() => (light.intensity = intensity));
      set(light.color, light.isDirectionalLight ? sun[0] : fill[0]);
      if (light.isHemisphereLight) set(light.groundColor, fill[1]);
      light.intensity = light.isDirectionalLight ? sun[1] : fill[2];
    }
    const uniforms = ((o as THREE.Mesh).material as THREE.ShaderMaterial | undefined)?.uniforms;
    if (uniforms) for (const [key, hex] of Object.entries(sky)) {
      const color = uniforms[key]?.value as THREE.Color | undefined;
      if (!color?.isColor || seen.has(color)) continue;
      seen.add(color);
      set(color, hex);
    }
  });
  clearAir = () => undo.reverse().forEach((f) => f());
}

async function stage(name: string): Promise<string> {
  const shot = SHOTS[name];
  if (!shot) throw new Error(`No shot called ${name}`);
  clearAir?.();
  clearAir = null;
  seedRandom();
  now = inside.lastFrameMs || 1;
  const config = { ...stockConfig(shot.car), ...shot.tune };
  inside.config = config;
  inside.rig.drivingLift = 0;
  delete (inside.rig as Partial<CameraRig>).update;
  if (typeof shot.camera === 'object') {
    game.enterGarage();
    look.setSun(inside.trackView.toSun);
    const { camera } = shot;
    if ('radius' in camera) inside.rig.startOrbit({ ...camera, spin: 0 });
    else {
      const eye = inside.rig.camera;
      inside.rig.update = () => {
        const { root } = inside.view;
        root.updateMatrixWorld();
        eye.clearViewOffset();
        eye.near = 0.1;
        eye.fov = camera.fov;
        eye.updateProjectionMatrix();
        eye.position.set(...camera.from).applyMatrix4(root.matrixWorld);
        eye.up.set(0, 1, 0);
        eye.lookAt(eye.position.clone().set(...camera.look).applyMatrix4(root.matrixWorld));
        eye.updateMatrixWorld();
      };
    }
    run(shot.seconds);
  } else {
    if (shot.course) await inside.travel(shot.course);
    else await inside.travel(null);
    look.setSun(inside.trackView.toSun);
    inside.resetRun(config, shot.start);
    inside.phase = 'racing';
    const pilot = createAutopilot(game.track, { cruiseKmh: shot.start!.speedKmh, rampKmh: shot.start!.speedKmh, wander: shot.wander ?? 0, clearance: 0.3 });
    game.driver = () => shot.input ?? pilot.drive(game.physics.vehicle);
    if (shot.camera === 'tracking') inside.rig.startDriving('tracking', game.physics.vehicle);
    else inside.useDrivingCamera(shot.camera, game.physics.vehicle);
    for (let i = 0; shot.untilAirborne && i < 1500 && !(game.physics.vehicle.airTimeSeconds > shot.untilAirborne); i++) run(1 / 60);
    for (let i = 0; shot.untilWrecked && i < 1200 && !game.physics.damage.isWrecked; i++) run(1 / 60);
    if (shot.air) hang(shot.air);
    run(shot.seconds);
  }
  const { calls, triangles } = renderer.info.render;
  return `${name}: ${inside.phase} ${game.physics.vehicle.speedKmh.toFixed(0)} km/h ${game.physics.damage.totaledPercent.toFixed(0)}% ${calls} calls ${(triangles / 1000).toFixed(0)}k tris`;
}

/** Median GPU milliseconds for the picture on screen, whole frame and per pass, from timer queries. */
async function time(frames = 40): Promise<{ gpuMs: number; passes: Record<string, number> }> {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number } | null;
  if (!ext) throw new Error('No GPU timer here');
  const median = (values: number[]): number => values.toSorted((a, b) => a - b)[values.length >> 1] ?? NaN;
  const samples: number[][] = [];
  let names: string[] = [];
  for (let i = 0; i < frames; i++) {
    const queries: WebGLQuery[] = [];
    names = [];
    onPass = (draw, name) => {
      names.push(name);
      const query = gl.createQuery();
      queries.push(query);
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
      draw();
      gl.endQuery(ext.TIME_ELAPSED_EXT);
    };
    // The film look softens the background behind anything parked. A car being timed at speed is not.
    if (inside.phase !== 'garage') inside.view.root.position.x += i % 2 ? 0.02 : -0.02;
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
    passes: names.reduce<Record<string, number>>((sum, name, i) => {
      sum[name] = +((sum[name] ?? 0) + median(samples.map((s) => s[i]!).filter((v) => v !== undefined))).toFixed(2);
      return sum;
    }, {}),
  };
}

const redraw = (): void => renderer.render(inside.scene, inside.rig.camera);
/** What is drawn at a pixel of the vehicle: which part, and its colour and surface. */
function pick(x: number, y: number): unknown {
  const { width, height } = renderer.domElement;
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((x / width) * 2 - 1, 1 - (y / height) * 2), inside.rig.camera);
  return ray.intersectObject(inside.view.root, true).slice(0, 3).map(({ object, face, distance }) => {
    const { geometry, name } = object as THREE.Mesh<THREE.BufferGeometry>;
    const of = (key: string): number[] => {
      const a = geometry.getAttribute(key);
      return a && face ? Array.from({ length: a.itemSize }, (_, i) => +a.getComponent(face.a, i).toFixed(4)) : [];
    };
    return { name, distance: +distance.toFixed(3), color: of('color'), surf: of('aSurf'), normal: face?.normal.toArray().map((v) => +v.toFixed(2)) };
  });
}
const bench = { pick, game, look, stage, run, time, redraw, setLook, shots: Object.keys(SHOTS) };
Object.assign(window, { __look: bench });
const label = await stage(params.get('shot') ?? 'chase');
if (params.get('live') === '1') renderer.setAnimationLoop((t) => inside.frame(t));
Object.assign(window, { __ready: label });
