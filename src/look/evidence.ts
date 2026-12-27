/** Evidence photographs: goes back through the recording of a run and shoots its best moments again. */
import * as THREE from 'three';
import { ReplayPlayer } from '../core/replay.ts';
import type { ReplayRecorder, ReplaySink } from '../core/replay.ts';
import type { DamageState, RunSummary, Vec3, VehicleState } from '../shared/contract.ts';
import { isRide, reachOf, specOf } from '../shared/vehicle-catalog.ts';
import { SUN_DIRECTION } from '../track/sky.ts';

/** What there was to see at one moment of a run. */
export interface Evidence {
  /** Seconds into the run. */
  at: number;
  /** `stunt`: one of the run's stunts. `hit`: a costly one. `flight` and `landing`: of the jump. `air`: longest off the ground. `fast`: at top speed. `start`: before any of it. */
  kind: 'stunt' | 'hit' | 'flight' | 'landing' | 'air' | 'fast' | 'start';
  /** Totaled % when it was taken. */
  totaledPercent: number;
  /** Its place in `summary.stunts`. */
  stunt?: number;
  /** Totaled-% points of a hit. */
  points?: number;
  /** Seconds off the ground, or km/h. */
  amount?: number;
  picture: HTMLCanvasElement;
}

/** The parts of the game this needs. */
export interface Darkroom {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  /** `look.render`, or the renderer's own. */
  draw(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  recorder: ReplayRecorder;
  /** How the run left them. */
  vehicle: VehicleState;
  damage: DamageState;
  view: { repair(): void; update(dt: number, vehicle: VehicleState, damage: DamageState): void };
  /** The course without the car: what can get in the way. */
  scenery: THREE.Object3D;
  /** When the car left the ramp and when it came down, on a survival stage. */
  jump: { lipS: number | null; touchS: number | null } | null;
  /** Toward the course's sun. The coast's if left out. */
  toSun?: Vec3;
  /** Puts everything knocked over back up. */
  resetProps(): void;
  /** Puts moving weather where it was this far into the run. */
  seek(runSeconds: number): void;
  /** Brings car and course up to date with the recording, silently. */
  sink: ReplaySink;
}

const PHOTOS = 3;
/** Seconds of dust and sparks to let build up before the shutter. */
const RUN_UP_S = 0.5;
const [WIDTH, HEIGHT] = [640, 340];
const STEP_S = 1 / 30;
/** Around from where it is heading. */
const SIDES = [0.6, -0.6, 1.2, -1.2, 2.2, -2.2] as const;
/** `radius` in lengths of the vehicle, `height` in metres above it, `tilt` of the horizon. */
const SETUPS = [
  { radius: 1.75, height: 0.5, tilt: 0.14 },
  { radius: 2, height: 1.3, tilt: -0.1 },
  { radius: 1.6, height: 0.2, tilt: -0.18 },
] as const;

type Moment = Omit<Evidence, 'picture' | 'totaledPercent'>;

const SILENT: ReplaySink = { onImpact() {}, onLostPart() {}, onProps() {} };

/** The longest time off the ground and the fastest moment. */
function quietMoments(recorder: ReplayRecorder): Moment[] {
  const air = { at: 0, amount: 0.5 };
  const fast = { at: 0, amount: 60 };
  for (let at = 0.4; at < recorder.duration; at += 0.25) {
    const player = new ReplayPlayer(recorder, at, at);
    player.catchUp(SILENT);
    const { airTimeSeconds, speedKmh } = player.state.vehicle;
    if (airTimeSeconds > air.amount) Object.assign(air, { at, amount: airTimeSeconds });
    if (speedKmh > fast.amount) Object.assign(fast, { at, amount: speedKmh });
  }
  const moments: Moment[] = [
    { kind: 'air', at: air.at - air.amount * 0.4, amount: air.amount },
    { kind: 'fast', ...fast },
  ];
  return moments.filter(({ at }) => at > 0);
}

function pickMoments({ recorder, jump }: Darkroom, summary: RunSummary): Moment[] {
  const picked: Moment[] = [];
  const add = (moment: Moment, apart = 0.7): void => {
    if (picked.length < PHOTOS && moment.at > 0.2 && picked.every(({ at }) => Math.abs(at - moment.at) > apart)) picked.push(moment);
  };
  if (jump?.lipS != null) {
    const land = jump.touchS ?? recorder.duration;
    add({ at: jump.lipS + (land - jump.lipS) * 0.4, kind: 'flight' });
    add({ at: land + 0.12, kind: 'landing' });
  }
  summary.stunts.forEach((stunt, i) => {
    // A crash is best just after the first bang, a trick when it is half way round.
    const at = stunt.kind === 'crash' ? stunt.startS + Math.min(0.9, (stunt.endS - stunt.startS) * 0.4) : (stunt.startS + stunt.endS) / 2;
    add({ at, kind: 'stunt', stunt: i });
  });
  const hits = recorder.impacts.toSorted((a, b) => b.event.damagePoints - a.event.damagePoints).slice(0, 12);
  for (const { time, event } of hits) if (event.damagePoints >= 0.5) add({ at: time + 0.1, kind: 'hit', points: event.damagePoints });
  // A run that went well still has its moments.
  if (picked.length < PHOTOS) for (const moment of quietMoments(recorder)) add(moment, 0.5);
  add({ at: 0.3, kind: 'start' }, 0.3);
  return picked.toSorted((a, b) => a.at - b.at);
}

const ray = new THREE.Ray();
const to = new THREE.Vector3();
const hit = new THREE.Vector3();
const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const box = new THREE.Box3();
const ball = new THREE.Sphere();
const local = new THREE.Sphere();
const world = new THREE.Matrix4();
const inverse = new THREE.Matrix4();

/**
 * Corners of every triangle within reach, nine numbers each. A mountain is a lot of triangles to throw a
 * ray at; the few around one car are quick.
 */
function surroundings(scenery: THREE.Object3D, center: THREE.Vector3, reach: number): number[] {
  const near: number[] = [];
  ball.set(center, reach);
  const scan = (geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): void => {
    local.copy(ball).applyMatrix4(inverse.copy(matrix).invert());
    if (!local.intersectsSphere(geometry.boundingSphere!)) return;
    const at = geometry.getAttribute('position');
    const { index } = geometry;
    const count = index?.count ?? at.count;
    for (let i = 0; i < count; i += 3) {
      a.fromBufferAttribute(at, index ? index.getX(i) : i);
      b.fromBufferAttribute(at, index ? index.getX(i + 1) : i + 1);
      c.fromBufferAttribute(at, index ? index.getX(i + 2) : i + 2);
      box.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c);
      if (!local.intersectsBox(box)) continue;
      for (const corner of [a, b, c]) near.push(...corner.applyMatrix4(matrix).toArray());
    }
  };
  scenery.traverseVisible((o) => {
    if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return;
    const geometry = o.geometry as THREE.BufferGeometry;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    if (!(o instanceof THREE.InstancedMesh)) return scan(geometry, o.matrixWorld);
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, world);
      // Grass, cones and spectators hide nothing.
      if (geometry.boundingSphere!.radius * world.getMaxScaleOnAxis() < 0.8) continue;
      scan(geometry, world.premultiply(o.matrixWorld));
    }
  });
  return near;
}

/** Metres to the first thing in the way, at most `reach`. */
function clearance(near: readonly number[], start: THREE.Vector3, direction: THREE.Vector3, reach: number): number {
  ray.set(start, direction);
  let free = reach;
  for (let i = 0; i < near.length; i += 9) {
    if (ray.intersectTriangle(a.fromArray(near, i), b.fromArray(near, i + 3), c.fromArray(near, i + 6), false, hit)) free = Math.min(free, start.distanceTo(hit));
  }
  return free;
}

/** What is being looked at, and how far it reaches to either side of the middle. */
interface Subject {
  at: THREE.Vector3;
  reach: THREE.Vector3;
  /** Metres of air under the middle of it, at most 1. */
  under: number;
}

interface Viewpoint {
  angle: number;
  radius: number;
  height: number;
}

/** Air between the lens and whatever is behind it. */
const MARGIN = 0.6;
const from = new THREE.Vector3();
const lens = new THREE.Vector3();
const sight = new THREE.Vector3();

/** Metres of clear view from one side: once past the roof and once past the wheels, where the guard rails are. */
function room(near: readonly number[], { at, under }: Subject, { angle, radius, height }: Viewpoint): number {
  // Never from under the road, which is where the wheels of a flat wreck would be.
  const wheels = -Math.min(0.45, under - 0.2);
  return Math.min(...[Math.max(0, wheels), wheels].map((low) => {
    from.copy(at).setY(at.y + low);
    to.set(Math.sin(angle) * radius, height - low, Math.cos(angle) * radius).normalize();
    return clearance(near, from, to, radius + MARGIN);
  }));
}

const airUnder = (near: readonly number[], at: THREE.Vector3): number => clearance(near, at, to.set(0, -1, 0), 1);

/** How much of it shows from there: both ends and the middle. */
function shown(near: readonly number[], { at, reach }: Subject, { angle, radius, height }: Viewpoint): number {
  lens.set(at.x + Math.sin(angle) * radius, at.y + height, at.z + Math.cos(angle) * radius);
  let count = 0;
  for (const end of [-1, 0, 1]) {
    from.copy(at).addScaledVector(reach, end).setY(at.y + 0.25);
    const far = sight.subVectors(lens, from).length();
    if (clearance(near, from, sight.normalize(), far) >= far - 0.05) count++;
  }
  return count / 3;
}

/**
 * The best of some places to look from. A clear view beats any other, whatever the light; if there is
 * none, the longest one, from closer by. `spread`: how far the camera will wander to the sides.
 */
function clearest(near: readonly number[], subject: Subject, places: readonly Viewpoint[], bonus: (index: number) => number, spread: readonly number[], sun: Vec3 = SUN_DIRECTION): Viewpoint {
  let best = places[0]!;
  let bestScore = -Infinity;
  places.forEach((place, i) => {
    const around = spread.map((aside) => ({ ...place, angle: place.angle + aside }));
    const free = Math.min(...around.map((view) => room(near, subject, view)));
    const isClear = free >= place.radius + MARGIN - 0.01;
    const seen = Math.min(...around.map((view) => shown(near, subject, view)));
    const light = (Math.sin(place.angle) * sun.x + Math.cos(place.angle) * sun.z) * 2;
    const score = isClear ? 100 + seen * 30 + light + bonus(i) : (free / place.radius) * 60 + seen * 10 + bonus(i);
    if (score <= bestScore) return;
    bestScore = score;
    best = isClear ? place : { ...place, radius: Math.max(place.radius * 0.6, free - MARGIN) };
  });
  return best;
}

const lengthOf = ({ config: { modelId } }: RunSummary): number => (isRide(modelId) ? 2.4 : reachOf(specOf(modelId)).length);

/**
 * Takes up to three pictures of a run, in the order things happened, and leaves the scene as the run
 * left it. Draws on the game's own canvas: call it where `render` follows before the browser gets a turn.
 */
export function takeEvidence(darkroom: Darkroom, summary: RunSummary): Evidence[] {
  const { scene, renderer, recorder, view, sink } = darkroom;
  if (recorder.duration < 0.5) return [];
  const { width, height } = renderer.domElement;
  const camera = new THREE.PerspectiveCamera(38, width / height, 0.25, 4000);
  const car = new THREE.Vector3();
  const heading = new THREE.Vector3();
  const length = lengthOf(summary);
  let lastSide = -1;
  const evidence = pickMoments(darkroom, summary).map((moment, i): Evidence => {
    view.repair();
    darkroom.resetProps();
    const player = new ReplayPlayer(recorder, moment.at - RUN_UP_S, moment.at);
    player.catchUp(sink);
    const { vehicle, damage } = player.state;
    for (let n = 0; n < 60 && !player.isOver; n++) {
      player.advance(STEP_S, sink);
      view.update(player.rate * STEP_S, vehicle, damage);
    }
    darkroom.seek(moment.at);
    car.copy((vehicle.rider?.isThrown ? vehicle.rider.parts[1]!.position : vehicle.position) as THREE.Vector3);
    heading.copy(vehicle.linearVelocity as THREE.Vector3).setY(0);
    if (heading.lengthSq() < 1) heading.set(0, 0, -1).applyQuaternion(vehicle.rotation as THREE.Quaternion);
    const ahead = Math.atan2(heading.x, heading.z);
    const setup = SETUPS[i % SETUPS.length]!;
    const radius = setup.radius * length;
    const near = surroundings(darkroom.scenery, car, radius + 3);
    const subject = { at: car, reach: heading.clone().setLength(length * 0.4), under: airUnder(near, car) };
    const places = SIDES.map((side) => ({ angle: ahead + side, radius, height: setup.height }));
    const { angle, radius: back } = clearest(near, subject, places, (side) => (side === lastSide ? -3 : 0) - side * 0.2, [0], darkroom.toSun);
    lastSide = places.findIndex((place) => place.angle === angle);
    camera.position.set(car.x + Math.sin(angle) * back, car.y + setup.height, car.z + Math.cos(angle) * back);
    // Not from under the road.
    const above = 3;
    const drop = clearance(near, camera.position.clone().setY(camera.position.y + above), to.set(0, -1, 0), above + 0.45);
    camera.position.y += above + 0.45 - drop;
    camera.up.set(Math.cos(angle) * setup.tilt, 1, -Math.sin(angle) * setup.tilt).normalize();
    // A rider counts for more than what he is sitting on.
    camera.lookAt(car.x, car.y + (vehicle.rider && !vehicle.rider.isThrown ? 0.4 : 0), car.z);
    camera.updateMatrixWorld();
    darkroom.draw(scene, camera);
    // Copied in the same breath, before the browser can show it or throw it away.
    const picture = document.createElement('canvas');
    [picture.width, picture.height] = [WIDTH, HEIGHT];
    const h = Math.min(height, (width * HEIGHT) / WIDTH);
    const w = (h * WIDTH) / HEIGHT;
    picture.getContext('2d')!.drawImage(renderer.domElement, (width - w) / 2, (height - h) / 2, w, h, 0, 0, WIDTH, HEIGHT);
    return { ...moment, picture, totaledPercent: damage.totaledPercent };
  });
  view.repair();
  darkroom.resetProps();
  new ReplayPlayer(recorder, 0, 0).finish(sink);
  darkroom.seek(recorder.duration);
  view.update(0, darkroom.vehicle, darkroom.damage);
  return evidence;
}

/** How the orbit camera should look at what is left. `subject`: the car, or the rider once thrown. */
export function frameWreck(scenery: THREE.Object3D, summary: RunSummary, subject: VehicleState, vehicle: VehicleState, toSun?: Vec3): Viewpoint & { behind: number } {
  const isThrown = vehicle.rider?.isThrown ?? false;
  const length = lengthOf(summary);
  const radius = isThrown ? 4.4 : Math.max(5.4, length * 1.35);
  const turn = (isThrown ? vehicle.rider!.parts[1]!.rotation : vehicle.rotation) as THREE.Quaternion;
  const facing = new THREE.Vector3(0, 0, -1).applyQuaternion(turn);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(turn);
  const front = Math.atan2(facing.x, facing.z);
  const behind = vehicle.trailer?.isHitched ? reachOf(specOf(summary.config.modelId)).middle : 0;
  const at = new THREE.Vector3().copy(subject.position as THREE.Vector3).addScaledVector(facing, -behind);
  const near = surroundings(scenery, at, radius + 3);
  // Low for a wreck on its roof, or there is nothing to see but its underside.
  const low = isThrown ? 0.6 : up.y < -0.3 ? 0.7 : 1.5;
  const sides = [0.5, -0.5, 0.9, -0.9, 1.5, -1.5, 2.3, -2.3];
  const places = [low, 3.2, 5].flatMap((height) => sides.map((side) => ({ angle: front + side, radius, height })));
  // Somebody sitting up is seen from the front. A wreck is seen from wherever there is room, roof side first,
  // and from higher up only if something is in the way down here.
  const bonus = (i: number): number => {
    const angle = places[i]!.angle;
    const roof = isThrown ? 0 : (Math.sin(angle) * up.x + Math.cos(angle) * up.z) * 5;
    return roof - (i % sides.length) * (isThrown ? 0.8 : 0.35) - Math.floor(i / sides.length) * 12;
  };
  const reach = facing.setY(0).setLength(isThrown ? 0.4 : length * 0.4);
  return { ...clearest(near, { at, reach, under: airUnder(near, at) }, places, bonus, [-0.3, 0, 0.3], toSun), behind };
}
