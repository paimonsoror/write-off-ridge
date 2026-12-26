/**
 * A drawing table on the real course: the game's own cars, mods, riders and scenery, posed by hand
 * and drawn once, large and sharp, by the same inked look the game uses. Motion is brush strokes,
 * not blur. Pictures repeat exactly.
 */
import * as THREE from 'three';
import type {
  DamageState,
  DamageZone,
  ImpactEvent,
  ModLoadout,
  Pose,
  RideModelId,
  SurfaceKind,
  Vec3,
  VehicleModelId,
  VehicleState,
  WheelState,
} from '../src/shared/contract.ts';
import { createLook, STYLES } from '../src/look/index.ts';
import type { InkStyle, Look } from '../src/look/index.ts';
import { resolveVehicle } from '../src/mods/index.ts';
import { RIDE_CATALOG } from '../src/shared/ride-catalog.ts';
import { restHubY, stockConfig } from '../src/shared/vehicle-catalog.ts';
import type { VehicleView } from '../src/shared/view-contract.ts';
import { createTrackLayout, createTrackView } from '../src/track/index.ts';
import { SUN_DIRECTION } from '../src/track/sky.ts';
import { createVehicleView } from '../src/vehicles/index.ts';
import { createRideView } from '../src/vehicles/rides/index.ts';
import { canvasOf, cutOut, drawStreaks } from './key-art-strokes.ts';
import type { Point, Streaks } from './key-art-strokes.ts';

export type Triple = readonly [number, number, number];

export interface HitPlan {
  /** Seconds before the picture. */
  ago: number;
  zone: DamageZone;
  points: number;
  /** Fractions of the chassis half extents: +x right, +y up, -z front. */
  at: Triple;
  severity?: number;
  surface?: SurfaceKind;
  kind?: ImpactEvent['kind'];
}

export interface CarPlan {
  model: VehicleModelId | RideModelId;
  mods?: ModLoadout;
  /** Bolt-ons that tear off: which, seconds before the picture, and metres per second right, up, forward. */
  torn?: readonly (readonly [part: string, ago: number, velocity: Triple])[];
  boost?: boolean;
  /** Speed lines trailing behind. */
  streaks?: Streaks;
  /** Metres right, up and forward of the anchor, at the moment of the picture. Up is measured to the middle of the body, or from the road if grounded. */
  at: Triple;
  /** Degrees: nose up, nose left, right side up. */
  turn: Triple;
  /** Metres per second right, up, forward. */
  velocity?: Triple;
  /** Degrees per second about the car's own right, up and back axes. */
  spin?: Triple;
  hits?: readonly HitPlan[];
  /** Wheel index and how long ago it came off. */
  lost?: readonly (readonly [number, number])[];
  /** Metres the wheels hang below their resting height. */
  droop?: number | readonly [number, number, number, number];
  steer?: number;
  ride?: number;
  /** Seconds simulated before the picture, for smoke and debris to build up. */
  lead?: number;
  grounded?: boolean;
  slip?: number;
  surface?: SurfaceKind;
  /** Alight whatever the damage adds up to. */
  burning?: boolean;
  /** Height of the ground under the car, for debris to land on. */
  floor?: number;
  brake?: number;
}

export interface CameraPlan {
  from: Triple;
  to: Triple;
  fov: number;
  /** Degrees, clockwise tilt of the picture. */
  roll?: number;
}

export interface ShotPlan {
  /** Metres along the course. */
  anchor: number;
  cars: readonly CarPlan[];
  camera: CameraPlan;
  seed?: number;
  /** Lens moved off-centre, as fractions of the frame: + = subject moves right / up. */
  shift?: readonly [number, number];
  /** Changes to the pen for this picture. */
  ink?: Partial<InkStyle>;
  /** Flip left to right. Only for cars with no lettering in view. */
  mirror?: boolean;
  /** Direction toward the sun: right, up, forward. The course default lights cars from behind. */
  sun?: Triple;
  /** Stand back along `camera.from` until the first car, or just the named pieces of it, fills the frame. */
  fit?: { only?: readonly string[] };
}

export type Layer = 'all' | 'plate' | 'cars';

const DEG = Math.PI / 180;
const NORMALS: Record<DamageZone, Triple> = {
  front: [0, 0, 1],
  rear: [0, 0, -1],
  left: [1, 0, 0],
  right: [-1, 0, 0],
  roof: [0, -1, 0],
  wheels: [0, 1, 0],
};

/** Everything random in the car effects goes through Math.random; seeding it makes pictures repeatable. */
function seedRandom(seed: number): void {
  let a = seed >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What a car and a ridden machine have in common. */
type View = Pick<VehicleView, 'root' | 'effects' | 'update' | 'applyImpact' | 'losePart' | 'dispose'> & { showStatic(ground: Pose, config: never): void };

/** A fatter pen than the game's: these are posters. */
const PRINT: InkStyle = { ...STYLES.inked, width: 1.35, weight: 1.35, punch: 0.18 };
/** Pictures are drawn this many times larger, then reduced. */
const OVERSIZE = 2;

/** Draws nothing, in the picture or in the ink. */
const NOTHING = new THREE.MeshBasicMaterial({ visible: false });

interface Actor {
  view: View;
  plan: CarPlan;
  /** Advance to `t` seconds relative to the picture. */
  stepTo(t: number): void;
}

export class Studio {
  readonly layout = createTrackLayout(1);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly track;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.25, 3000);
  private readonly sun: THREE.DirectionalLight;
  private readonly look: Look;
  private readonly usualSun = SUN_DIRECTION.clone();

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setPixelRatio(1);
    this.renderer.setClearColor(0, 0);
    container.append(this.renderer.domElement);
    this.track = createTrackView(this.layout, this.renderer);
    this.scene.add(this.track.root);
    this.scene.environment = this.track.environment;
    const { fog } = this.track;
    this.scene.fog = new THREE.Fog(fog.color, fog.near, fog.far);
    let sun: THREE.DirectionalLight | null = null;
    this.track.root.traverse((o) => {
      if (o instanceof THREE.DirectionalLight) sun = o;
    });
    if (!sun) throw new Error('The track no longer has a sun');
    this.sun = sun;
    this.look = createLook(this.renderer);
  }

  /** Local frame at a distance along the course: x right, y up, z forward. */
  private frame(s: number): { at(p: Triple): THREE.Vector3; along(p: Triple): THREE.Vector3; turn: THREE.Quaternion } {
    const f = this.layout.frameAt(s);
    const right = new THREE.Vector3().copy(f.right);
    const up = new THREE.Vector3().copy(f.up);
    const ahead = new THREE.Vector3().copy(f.tangent);
    const origin = new THREE.Vector3().copy(f.position);
    const along = (p: Triple): THREE.Vector3 =>
      new THREE.Vector3().addScaledVector(right, p[0]).addScaledVector(up, p[1]).addScaledVector(ahead, p[2]);
    const turn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, ahead.clone().negate()));
    return { along, at: (p) => along(p).add(origin), turn };
  }

  private cast(plan: CarPlan, anchor: number): Actor {
    const frame = this.frame(anchor);
    const ride = plan.model in RIDE_CATALOG ? RIDE_CATALOG[plan.model as RideModelId] : null;
    const fitted = ride ? null : resolveVehicle({ ...stockConfig(plan.model as VehicleModelId), mods: plan.mods ?? {} });
    const spec = ride ?? fitted!.spec;
    const config = ride ? ride.stock : fitted!.config;
    const height = plan.ride ?? config.rideHeight;
    const view: View = ride ? createRideView(plan.model as RideModelId, plan.mods) : createVehicleView(plan.model as VehicleModelId, plan.mods);
    this.scene.add(view.root, view.effects);
    const [right, up, forward] = plan.at;
    // Cars on the ground stand on their own wheels, however tall.
    const target = frame.at([right, plan.grounded ? up + spec.halfExtents.y + height : up, forward]);
    const velocity = frame.along(plan.velocity ?? [0, 0, 0]);
    const pose = frame.turn
      .clone()
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(plan.turn[0] * DEG, plan.turn[1] * DEG, plan.turn[2] * DEG, 'YXZ')));
    const spin = new THREE.Vector3(...(plan.spin ?? [0, 0, 0])).multiplyScalar(DEG);
    const airborne = !plan.grounded;
    // Tells the effects where the ground is.
    const floor = frame.at([plan.at[0], plan.floor ?? 0, plan.at[2]]);
    view.showStatic({ position: floor, rotation: frame.turn }, { ...config, rideHeight: height } as never);

    const hubY = restHubY(spec as Parameters<typeof restHubY>[0], height);
    const droop = (i: number): number => (typeof plan.droop === 'object' ? plan.droop[i]! : (plan.droop ?? 0));
    const lead = plan.lead ?? 1;
    const speed = velocity.length();
    const wheels = [0, 1, 2, 3].map((i): WheelState => ({
      localPosition: { x: ((i % 2 ? 1 : -1) * spec.trackWidth) / 2, y: hubY - droop(i), z: ((i < 2 ? -1 : 1) * spec.wheelbase) / 2 },
      steerAngle: i < 2 ? (plan.steer ?? 0) * DEG : 0,
      spinAngle: 0,
      isGrounded: !airborne,
      compression: airborne ? 0 : 0.5,
      slip: plan.slip ?? 0,
      health: 1,
      isDetached: false,
      contactPoint: { x: 0, y: 0, z: 0 },
      surface: plan.surface ?? 'asphalt',
    })) as [WheelState, WheelState, WheelState, WheelState];
    const state: VehicleState = {
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      linearVelocity: velocity.clone(),
      angularVelocity: spin.clone(),
      forwardSpeed: speed,
      speedKmh: speed * 3.6,
      gear: 3,
      rpm01: 0.8,
      throttle: 1,
      brake: plan.brake ?? 0,
      steer: 0,
      handbrake: false,
      brakeHeat01: 0,
      isAirborne: airborne,
      airTimeSeconds: airborne ? 1 : 0,
      isUpsideDown: false,
      isBoosting: plan.boost ?? false,
      nitrous01: 0.6,
      wheels,
      ...(ride && {
        rider: { isThrown: false, isSettled: false, parts: Array.from({ length: 11 }, () => ({ position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } })) },
      }),
    };
    const zones: Record<DamageZone, number> = { front: 0, rear: 0, left: 0, right: 0, roof: 0, wheels: 0 };
    const damage: DamageState = { totaledPercent: 0, zones, isWrecked: false, steeringPull: 0, enginePowerFactor: 1 };
    const position = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    const swing = new THREE.Quaternion();
    const pending = [...(plan.hits ?? [])].sort((a, b) => b.ago - a.ago);
    const tearing = [...(plan.torn ?? [])].sort((a, b) => b[1] - a[1]);
    let now = -lead;

    const place = (t: number): void => {
      position.copy(target).addScaledVector(velocity, t);
      if (airborne) position.y -= 4.9 * t * t;
      rotation.copy(pose);
      const w = spin.length();
      if (w > 0) rotation.multiply(swing.setFromAxisAngle(new THREE.Vector3().copy(spin).divideScalar(w), w * t));
      Object.assign(state.position, { x: position.x, y: position.y, z: position.z });
      Object.assign(state.rotation, { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w });
      wheels.forEach((wheel, i) => {
        wheel.spinAngle = -(t * speed) / spec.wheelRadius;
        const c = new THREE.Vector3(wheel.localPosition.x, wheel.localPosition.y - spec.wheelRadius, wheel.localPosition.z).applyQuaternion(rotation).add(position);
        Object.assign(wheel.contactPoint, { x: c.x, y: c.y, z: c.z });
        const lost = plan.lost?.find(([index]) => index === i);
        if (lost && t >= -lost[1]) wheel.isDetached = true;
      });
    };

    const hit = (h: HitPlan): void => {
      const e = spec.halfExtents;
      const local: Vec3 = { x: h.at[0] * e.x, y: h.at[1] * e.y, z: h.at[2] * e.z };
      const world = new THREE.Vector3().copy(local).applyQuaternion(rotation).add(position);
      const normal = new THREE.Vector3(...NORMALS[h.zone]).applyQuaternion(rotation);
      zones[h.zone] += h.points;
      damage.totaledPercent = Math.min(100, damage.totaledPercent + h.points);
      view.applyImpact({
        kind: h.kind ?? 'crash',
        zone: h.zone,
        wheelIndex: null,
        severity: h.severity ?? Math.min(1, h.points / 22 + 0.1),
        damagePoints: h.points,
        worldPoint: { x: world.x, y: world.y, z: world.z },
        worldNormal: { x: normal.x, y: normal.y, z: normal.z },
        localPoint: local,
        surface: h.surface ?? 'concrete',
      });
    };

    return {
      view,
      plan,
      stepTo: (t) => {
        while (now < t - 1e-6) {
          const dt = Math.min(1 / 60, t - now);
          now += dt;
          place(now);
          while (pending[0] && now >= -pending[0].ago) hit(pending.shift()!);
          while (tearing[0] && now >= -tearing[0][1]) {
            const [partId, , push] = tearing.shift()!;
            const names = fitted?.parts.map((p) => p.id) ?? [];
            if (!names.includes(partId)) throw new Error(`${plan.model} has no part ${partId}, only ${names.join(', ')}`);
            view.losePart({ partId, worldPoint: { x: position.x, y: position.y, z: position.z }, velocity: frame.along(push).add(velocity) });
          }
          damage.isWrecked = plan.burning ?? damage.totaledPercent >= 99.9;
          if (plan.burning) damage.totaledPercent = Math.max(damage.totaledPercent, 92);
          view.update(dt, state, damage);
        }
      },
    };
  }

  /** The finished picture. `cars` is a cut-out on clear paper, speed lines included; `plate` is everything else. */
  shoot(shot: ShotPlan, width: number, height: number, layer: Layer = 'all'): HTMLCanvasElement {
    seedRandom(shot.seed ?? 7);
    const { renderer, camera, scene, sun, look, track } = this;
    renderer.setSize(width * OVERSIZE, height * OVERSIZE, false);
    look.setStyle({ ...PRINT, ...shot.ink });
    const frame = this.frame(shot.anchor);
    const cars = shot.cars.map((plan) => this.cast(plan, shot.anchor));
    const first = shot.cars[0]!;
    for (const car of cars) car.stepTo(0);
    const fitted = shot.fit && this.fit(cars[0]!.view, shot.fit.only, frame.along(shot.camera.from), shot.camera.fov, width / height);

    camera.fov = shot.camera.fov;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    camera.up.set(0, 1, 0);
    camera.position.copy(fitted?.from ?? frame.at(shot.camera.from));
    camera.lookAt(fitted?.to ?? frame.at(shot.camera.to));
    camera.rotateZ(-(shot.camera.roll ?? 0) * DEG);
    camera.updateMatrixWorld();
    const p = camera.projectionMatrix;
    p.elements[8] -= (shot.shift?.[0] ?? 0) * 2;
    p.elements[9] -= (shot.shift?.[1] ?? 0) * 2;
    camera.projectionMatrixInverse.copy(p).invert();

    const focus = frame.at([first.at[0], 0, first.at[2]]);
    track.update(0.6, focus, shot.anchor);
    // The game spreads its shadow map over 140 m of road; a picture only needs the set.
    Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 44, bottom: -30 });
    sun.shadow.camera.updateProjectionMatrix();
    if (sun.shadow.mapSize.x !== 4096) {
      sun.shadow.mapSize.set(4096, 4096);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    const sunDirection = shot.sun ? frame.along(shot.sun).normalize() : this.usualSun.clone();
    // The painted sun and the glints on the sea follow.
    SUN_DIRECTION.copy(sunDirection);
    sun.target.position.copy(focus);
    sun.position.copy(sunDirection).multiplyScalar(130).add(focus);
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();

    const draw = (): HTMLCanvasElement => {
      look.render(scene, camera);
      const [canvas, ctx] = canvasOf(width, height);
      ctx.drawImage(renderer.domElement, 0, 0, width, height);
      return canvas;
    };
    const show = (course: boolean, actors: boolean): void => {
      track.root.traverse((o) => {
        if (o instanceof THREE.Mesh) o.layers.set(course ? 0 : 3);
      });
      for (const { view } of cars) {
        view.root.visible = actors;
        view.effects.visible = actors && !fitted;
      }
    };
    const cars2d = (): HTMLCanvasElement => {
      show(false, true);
      const [onBlack, onWhite] = [0x000000, 0xffffff].map((paper) => {
        renderer.setClearColor(paper, 0);
        return draw();
      }) as [HTMLCanvasElement, HTMLCanvasElement];
      renderer.setClearColor(0x000000, 0);
      return cutOut(onBlack, onWhite);
    };

    const [out, ctx] = canvasOf(width, height);
    if (layer === 'plate') {
      show(true, false);
      ctx.drawImage(draw(), 0, 0);
    } else {
      const cutout = cars2d();
      this.streak(ctx, cars, shot.anchor);
      if (layer === 'cars') ctx.drawImage(cutout, 0, 0);
      else {
        // Behind the cars, in front of everything else.
        ctx.globalCompositeOperation = 'destination-out';
        ctx.drawImage(cutout, 0, 0);
        ctx.globalCompositeOperation = 'destination-over';
        show(true, true);
        ctx.drawImage(draw(), 0, 0);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    for (const { view } of cars) {
      scene.remove(view.root, view.effects);
      view.dispose();
    }
    return out;
  }

  /** Hides everything but the named pieces, and finds where to stand to see the rest whole. */
  private fit(view: View, only: readonly string[] | undefined, direction: THREE.Vector3, fov: number, aspect: number): { from: THREE.Vector3; to: THREE.Vector3 } {
    const box = new THREE.Box3();
    view.effects.visible = false;
    view.root.updateMatrixWorld(true);
    view.root.traverseVisible((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      if (only && !only.includes(o.name)) {
        // Still there for anything that hangs from it.
        o.material = NOTHING;
        return;
      }
      if (o instanceof THREE.InstancedMesh) {
        // One wheel is enough of a picture.
        if (only) o.count = 1;
        const matrix = new THREE.Matrix4();
        o.geometry.computeBoundingBox();
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, matrix);
          if (matrix.determinant() !== 0) box.union(o.geometry.boundingBox!.clone().applyMatrix4(matrix).applyMatrix4(o.matrixWorld));
        }
      } else box.expandByObject(o);
    });
    const ball = box.getBoundingSphere(new THREE.Sphere());
    const half = Math.atan(Math.tan((fov * DEG) / 2) * Math.min(1, aspect));
    return { to: ball.center, from: ball.center.clone().addScaledVector(direction.normalize(), ball.radius / Math.sin(half)) };
  }

  private streak(ctx: CanvasRenderingContext2D, cars: readonly Actor[], anchor: number): void {
    const frame = this.frame(anchor);
    const { width, height } = ctx.canvas;
    const onPaper = (v: THREE.Vector3): Point => {
      v.project(this.camera);
      return [((v.x + 1) / 2) * width, ((1 - v.y) / 2) * height];
    };
    for (const { streaks, at, velocity } of cars.map((car) => car.plan)) {
      if (!streaks) continue;
      const back = frame.along(velocity ?? [0, 0, 1]).normalize().negate();
      const middle = frame.at(at);
      const side = new THREE.Vector3().crossVectors(back, new THREE.Vector3(0, 1, 0)).normalize();
      const up = new THREE.Vector3().crossVectors(side, back);
      const lines = Array.from({ length: streaks.count }, (_, i): readonly [Point, Point] => {
        // Evenly spread over the tube, never quite regular.
        const angle = i * 2.39996 + Math.random() * 0.5;
        const out = Math.sqrt((i + 0.6) / streaks.count);
        const from = middle
          .clone()
          .addScaledVector(side, Math.cos(angle) * out * streaks.spread[0])
          .addScaledVector(up, Math.sin(angle) * out * streaks.spread[1])
          .addScaledVector(back, (streaks.gap ?? 2) + Math.random() * 1.6);
        const to = from.clone().addScaledVector(back, streaks.length * (0.45 + 0.55 * Math.random()));
        return [onPaper(from), onPaper(to)];
      });
      drawStreaks(ctx, lines, streaks.weight ?? 1);
    }
  }
}
