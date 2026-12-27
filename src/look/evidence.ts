/** Evidence photographs: goes back through the recording of a run and shoots its best moments again. */
import * as THREE from 'three';
import { ReplayPlayer } from '../core/replay.ts';
import type { ReplayRecorder, ReplaySink } from '../core/replay.ts';
import { RIDER_PARTS } from '../shared/contract.ts';
import type { DamageState, RunSummary, Vec3, VehicleState } from '../shared/contract.ts';
import { isRide, reachOf, specOf } from '../shared/vehicle-catalog.ts';
import { SUN_DIRECTION } from '../track/sky.ts';
import { airUnder, boxSides, clearance, clearest, lensAt, shown, surroundings } from './sightlines.ts';
import type { View, Viewpoint } from './sightlines.ts';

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
  /** Totaled-% points of a hit, and its place among the run's hits: 0 is the dearest. */
  points?: number;
  rank?: number;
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

const [TORSO, HEAD] = [RIDER_PARTS.indexOf('torso'), RIDER_PARTS.indexOf('head')];
const PHOTOS = 3;
/** Moments to try before settling for fewer. Each takes about as long as two frames. */
const MOST_TRIES = 6;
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
/** With something in the way on every side: from higher up, then from further off as well. */
const STEPS_BACK = [
  { farther: 1, higher: 0 },
  { farther: 1, higher: 2.5 },
  { farther: 1.5, higher: 4.5 },
] as const;
/** A picture shows at least this much of what it is of, or it isn't taken. */
const ENOUGH = 0.8;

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

/** What to photograph, best first, with how many seconds it should be from anything else. */
function* moments({ recorder, jump }: Darkroom, summary: RunSummary): Generator<Moment & { apart: number }> {
  const apart = 0.7;
  if (jump?.lipS != null) {
    const land = jump.touchS ?? recorder.duration;
    yield { at: jump.lipS + (land - jump.lipS) * 0.4, kind: 'flight', apart };
    yield { at: land + 0.12, kind: 'landing', apart };
  }
  for (const [i, stunt] of summary.stunts.entries()) {
    // A crash is best just after the first bang, a trick when it is half way round.
    const at = stunt.kind === 'crash' ? stunt.startS + Math.min(0.9, (stunt.endS - stunt.startS) * 0.4) : (stunt.startS + stunt.endS) / 2;
    yield { at, kind: 'stunt', stunt: i, apart };
  }
  const hits = recorder.impacts.toSorted((a, b) => b.event.damagePoints - a.event.damagePoints).slice(0, 12);
  for (const [rank, { time, event }] of hits.entries()) {
    if (event.damagePoints >= 0.5) yield { at: time + 0.1, kind: 'hit', points: event.damagePoints, rank, apart };
  }
  // A run that went well still has its moments.
  for (const moment of quietMoments(recorder)) yield { ...moment, apart: 0.5 };
  yield { at: 0.3, kind: 'start', apart: 0.3 };
}

/** Is there a trailer to show? It counts until it has gone its own way. */
function hasTrailer({ config: { modelId } }: RunSummary, { position, trailer }: VehicleState): boolean {
  if (!trailer) return false;
  const apart = Math.hypot(trailer.position.x - position.x, trailer.position.y - position.y, trailer.position.z - position.z);
  return trailer.isHitched || apart < reachOf(specOf(modelId)).length * 0.7;
}

/** Metres from end to end. */
function lengthOf(summary: RunSummary, vehicle: VehicleState): number {
  const { modelId } = summary.config;
  if (isRide(modelId)) return 2.4;
  return hasTrailer(summary, vehicle) ? reachOf(specOf(modelId)).length : specOf(modelId).halfExtents.z * 2;
}

/** The box around the machine, with room for luggage, and another around its trailer. */
function machine(summary: RunSummary, vehicle: VehicleState): number[] {
  const { modelId } = summary.config;
  const { halfExtents, trailer } = specOf(modelId);
  const { x, y, z } = halfExtents;
  const box = boxSides(vehicle, isRide(modelId) ? { x: x + 0.1, y: y + 0.3, z } : halfExtents);
  return hasTrailer(summary, vehicle) ? [...box, ...boxSides(vehicle.trailer!, trailer!.halfExtents)] : box;
}

/** How much of the picture some boxes fill, across or from top to bottom, whichever is more. 1 is enough. */
function filled(at: THREE.Vector3, view: Viewpoint, box: readonly number[], wide: number, tall: number): number {
  const lens = lensAt(at, view);
  const ahead = at.clone().sub(lens).normalize();
  const right = new THREE.Vector3(-ahead.z, 0, ahead.x).normalize();
  const above = new THREE.Vector3().crossVectors(right, ahead);
  const span = new THREE.Box2();
  const corner = new THREE.Vector3();
  for (let i = 0; i < box.length; i += 3) {
    const away = corner.fromArray(box, i).sub(lens).dot(ahead);
    span.expandByPoint(new THREE.Vector2(corner.dot(right), corner.dot(above)).divideScalar(Math.max(0.5, away)));
  }
  return Math.max((span.max.x - span.min.x) / wide / 0.42, (span.max.y - span.min.y) / tall / 0.62);
}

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
  const facing = new THREE.Vector3();
  // The size of the finished picture, as seen from a metre away.
  const tall = 2 * Math.tan((camera.fov / 2) * THREE.MathUtils.DEG2RAD) * Math.min(1, (camera.aspect * HEIGHT) / WIDTH);
  const wide = (tall * WIDTH) / HEIGHT;
  let lastSide = -1;

  /** Where to stand for this one, or null if it can't be seen from anywhere. `isOfRider`: of somebody who has come off. */
  const findView = (vehicle: VehicleState, isOfRider: boolean, setup: (typeof SETUPS)[number]): View | null => {
    facing.copy(vehicle.linearVelocity as THREE.Vector3).setY(0);
    if (facing.lengthSq() < 1) facing.set(0, 0, -1).applyQuaternion(vehicle.rotation as THREE.Quaternion);
    const ahead = Math.atan2(facing.x, facing.z);
    const length = lengthOf(summary, vehicle);
    const box = isOfRider ? boxSides(vehicle.rider!.parts[TORSO]!, { x: 0.3, y: 0.85, z: 0.3 }) : machine(summary, vehicle);
    const reach = facing.set(0, 0, isOfRider ? 0.4 : length * 0.4).applyQuaternion(vehicle.rotation as THREE.Quaternion);
    for (const { farther, higher } of STEPS_BACK) {
      const [radius, up] = [setup.radius * length * farther, setup.height + higher];
      const places = SIDES.map((side) => {
        const place = { angle: ahead + side, radius, height: up };
        while (place.radius < radius * 2 && filled(car, place, box, wide, tall) > 1.35) place.radius *= 1.08;
        return place;
      });
      const near = surroundings(darkroom.scenery, car, Math.hypot(Math.max(...places.map((place) => place.radius)), up) + 1);
      // The machine can hide its rider like anything else.
      if (isOfRider) near.push(...machine(summary, vehicle));
      const target = { at: car, reach, under: airUnder(near, car) };
      const best = clearest(near, target, places, (side) => (side === lastSide ? -3 : 0) - side * 0.2, [0], darkroom.toSun ?? SUN_DIRECTION);
      // Closer, until there is enough of it in the picture.
      for (let n = 0; n < 12 && filled(car, best, box, wide, tall) < 1; n++) {
        const closer = { ...best, radius: best.radius * 0.92, height: best.height * 0.92 };
        if (shown(near, target, closer) < best.seen) break;
        Object.assign(best, closer);
      }
      // Off the ground a little, and then make sure that nothing has come in between.
      best.height += 0.45 - clearance(near, lensAt(car, best), new THREE.Vector3(0, -1, 0), 0.45);
      if (shown(near, target, best) < ENOUGH) continue;
      lastSide = places.findIndex((place) => place.angle === best.angle);
      return best;
    }
    return null;
  };

  const shoot = (moment: Moment, setup: (typeof SETUPS)[number]): Evidence | null => {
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
    // What a hit costs is the machine's, wherever its rider has got to.
    const isOfRider = vehicle.rider?.isThrown === true && moment.kind !== 'hit';
    car.copy((isOfRider ? vehicle.rider!.parts[TORSO]!.position : vehicle.position) as THREE.Vector3);
    const best = findView(vehicle, isOfRider, setup);
    if (!best) return null;
    lensAt(car, best, camera.position);
    camera.up.set(Math.cos(best.angle) * setup.tilt, 1, -Math.sin(best.angle) * setup.tilt).normalize();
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
  };

  const taken: Evidence[] = [];
  let tries = 0;
  for (const { apart, ...moment } of moments(darkroom, summary)) {
    if (moment.at <= 0.2 || taken.some(({ at }) => Math.abs(at - moment.at) <= apart)) continue;
    const photo = shoot(moment, SETUPS[taken.length]!);
    if (photo) taken.push(photo);
    if (taken.length === PHOTOS || ++tries === MOST_TRIES) break;
  }
  view.repair();
  darkroom.resetProps();
  new ReplayPlayer(recorder, 0, 0).finish(sink);
  darkroom.seek(recorder.duration);
  view.update(0, darkroom.vehicle, darkroom.damage);
  return taken.toSorted((a, b) => a.at - b.at);
}

/** How the orbit camera should look at what is left. `subject`: the car, or the rider once thrown. */
export function frameWreck(scenery: THREE.Object3D, summary: RunSummary, subject: VehicleState, vehicle: VehicleState, toSun: Vec3 = SUN_DIRECTION): View & { behind: number } {
  const isThrown = vehicle.rider?.isThrown ?? false;
  const length = lengthOf(summary, vehicle);
  const radius = isThrown ? 4.4 : Math.max(5.4, length * 1.35);
  // Of somebody lying in the grass, the face is what there is to see.
  const { position, rotation } = isThrown ? vehicle.rider!.parts[HEAD]! : vehicle;
  const facing = new THREE.Vector3(0, 0, -1).applyQuaternion(rotation as THREE.Quaternion);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(rotation as THREE.Quaternion);
  const front = Math.atan2(facing.x, facing.z);
  const behind = vehicle.trailer?.isHitched ? reachOf(specOf(summary.config.modelId)).middle : 0;
  const at = new THREE.Vector3().copy(subject.position as THREE.Vector3).addScaledVector(facing, -behind);
  // Low for a wreck on its roof, or there is nothing to see but its underside.
  const heights = isThrown ? [0.6, 1.6, 3.2] : [up.y < -0.3 ? 0.7 : 1.5, 3.2, 5];
  const sides = [0.5, -0.5, 0.9, -0.9, 1.5, -1.5, 2.3, -2.3];
  const box = machine(summary, vehicle);
  const places = heights.flatMap((height) =>
    sides.map((side) => {
      const place = { angle: front + side, radius, height };
      // Standing on its nose, or lying on a cliff, it is as tall as it is long.
      while (!isThrown && place.radius < radius * 1.7 && rise(at, place, box) > HEADLINE) place.radius *= 1.08;
      return place;
    }),
  );
  const near = surroundings(scenery, at, Math.hypot(Math.max(...places.map((place) => place.radius)), heights[2]!) + 1);
  if (isThrown) near.push(...box);
  const bonus = (i: number): number => {
    const { angle } = places[i]!;
    const [side, level] = [i % sides.length, Math.floor(i / sides.length)];
    // A wreck is seen from wherever there is room, roof side first, and from higher up only if something is in the way down here.
    if (!isThrown) return (Math.sin(angle) * up.x + Math.cos(angle) * up.z) * 5 - side * 0.35 - level * 12;
    const isFacing = lensAt(at, places[i]!).sub(position as THREE.Vector3).normalize().dot(facing);
    return isFacing * 14 - level * 2 - Math.max(0, rise(at, places[i]!, box) - HEADLINE) * 2;
  };
  const reach = isThrown ? new THREE.Vector3(0, 0.4, 0).applyQuaternion(vehicle.rider!.parts[TORSO]!.rotation as THREE.Quaternion) : facing.clone().multiplyScalar(length * 0.4);
  return { ...clearest(near, { at, reach, under: airUnder(near, at) }, places, bonus, [-0.3, 0, 0.3], toSun), behind };
}

/** Degrees above the middle of the picture where the headline's letters begin. */
const HEADLINE = 10;

/** How many degrees above the middle of the picture a box reaches, in the part where the headline is. */
function rise(at: THREE.Vector3, place: Viewpoint, box: readonly number[]): number {
  const lens = lensAt(at, place);
  const level = Math.atan2(-place.height, place.radius);
  let highest = -90;
  for (let i = 0; i < box.length; i += 3) {
    const [x, y, z] = [box[i]! - lens.x, box[i + 1]! - lens.y, box[i + 2]! - lens.z];
    const flat = Math.hypot(x, z);
    // Turned further away than this it is beside the letters.
    if (-(x * Math.sin(place.angle) + z * Math.cos(place.angle)) / flat < 0.92) continue;
    highest = Math.max(highest, (Math.atan2(y, flat) - level) * THREE.MathUtils.RAD2DEG);
  }
  return highest;
}
