/**
 * A photo studio on the real course. Each picture averages many renders, each with the lens, sun,
 * sky and shutter moved a little, which gives real depth of field, panning blur, soft shadows and
 * sky occlusion from the game's own cars and scenery.
 */
import * as THREE from 'three';
import type {
  DamageState,
  DamageZone,
  ImpactEvent,
  SurfaceKind,
  Vec3,
  VehicleModelId,
  VehicleState,
  WheelState,
} from '../src/shared/contract.ts';
import { restHubY, stockConfig, VEHICLE_CATALOG } from '../src/shared/vehicle-catalog.ts';
import type { VehicleView } from '../src/shared/view-contract.ts';
import { createTrackLayout, createTrackView } from '../src/track/index.ts';
import { createVehicleView } from '../src/vehicles/index.ts';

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
  model: VehicleModelId;
  /** Metres right, up and forward of the anchor, at the moment of the picture. */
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
  /** Aperture radius in metres. */
  lens?: number;
  /** Point that is sharp; the first car if absent. */
  focus?: Triple;
}

export interface ShotPlan {
  /** Metres along the course. */
  anchor: number;
  cars: readonly CarPlan[];
  camera: CameraPlan;
  /** Seconds the shutter is open. */
  shutter?: number;
  /** 0 = camera stands still, 1 = camera pans with the first car. */
  pan?: number;
  seed?: number;
  /** Lens moved off-centre, as fractions of the frame: + = subject moves right / up. */
  shift?: readonly [number, number];
  exposure?: number;
  /** Flip left to right. Only for cars with no lettering in view. */
  mirror?: boolean;
  /** Direction toward the sun: right, up, forward. The course default lights cars from behind. */
  sun?: Triple;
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

const NO_DAMAGE: DamageState['zones'] = { front: 0, rear: 0, left: 0, right: 0, roof: 0, wheels: 0 };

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

const halton = (i: number, base: number): number => {
  let f = 1;
  let r = 0;
  for (let n = i; n > 0; n = Math.floor(n / base)) {
    f /= base;
    r += f * (n % base);
  }
  return r;
};

interface Actor {
  view: VehicleView;
  twin: VehicleView | null;
  glow: THREE.PointLight | null;
  /** Advance to `t` seconds relative to the picture. */
  stepTo(t: number): void;
}

export class Studio {
  readonly layout = createTrackLayout(1);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly track;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 3000);
  private readonly sun: THREE.DirectionalLight;
  private readonly fill: THREE.HemisphereLight;
  private readonly dome = new THREE.DirectionalLight(0xe4f0ff, 1);

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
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
    let sun: THREE.DirectionalLight | null = null;
    let fill: THREE.HemisphereLight | null = null;
    this.track.root.traverse((o) => {
      if (o instanceof THREE.DirectionalLight) sun = o;
      if (o instanceof THREE.HemisphereLight) fill = o;
    });
    if (!sun || !fill) throw new Error('The track no longer has a sun and a sky light');
    this.sun = sun;
    this.fill = fill;
    this.dome.castShadow = true;
    this.dome.shadow.mapSize.set(2048, 2048);
    this.dome.shadow.normalBias = 0.05;
    Object.assign(this.dome.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 160 });
    this.scene.add(this.dome, this.dome.target);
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
    const spec = VEHICLE_CATALOG[plan.model];
    const config = stockConfig(plan.model);
    const ride = plan.ride ?? config.rideHeight;
    const view = createVehicleView(plan.model);
    this.scene.add(view.root, view.effects);
    const target = frame.at(plan.at);
    const velocity = frame.along(plan.velocity ?? [0, 0, 0]);
    const pose = frame.turn
      .clone()
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(plan.turn[0] * DEG, plan.turn[1] * DEG, plan.turn[2] * DEG, 'YXZ')));
    const spin = new THREE.Vector3(...(plan.spin ?? [0, 0, 0])).multiplyScalar(DEG);
    const airborne = !plan.grounded;
    // Tells the effects where the ground is.
    const floor = frame.at([plan.at[0], plan.floor ?? 0, plan.at[2]]);
    view.showStatic({ position: floor, rotation: frame.turn }, { ...config, rideHeight: ride });

    const hubY = restHubY(spec, ride);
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
      wheels,
    };
    const zones: Record<DamageZone, number> = { front: 0, rear: 0, left: 0, right: 0, roof: 0, wheels: 0 };
    const damage: DamageState = { totaledPercent: 0, zones, isWrecked: false, steeringPull: 0, enginePowerFactor: 1 };
    // Fire lights what is around it; the game leaves that out.
    const glow = plan.burning ? new THREE.PointLight(0xff8a2a, 15, 7, 1.8) : null;
    if (glow) this.scene.add(glow);
    // A still catches far less fire than a moving picture seems to, so an unseen twin adds its flames.
    const twin = plan.burning ? createVehicleView(plan.model) : null;
    if (twin) {
      twin.root.visible = false;
      this.scene.add(twin.root, twin.effects);
    }
    const nose = new THREE.Vector3();
    const position = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    const swing = new THREE.Quaternion();
    const pending = [...(plan.hits ?? [])].sort((a, b) => b.ago - a.ago);
    let now = -lead;

    const place = (t: number): void => {
      position.copy(target).addScaledVector(velocity, t);
      if (airborne) position.y -= 4.9 * t * t;
      rotation.copy(pose);
      const w = spin.length();
      if (w > 0) rotation.multiply(swing.setFromAxisAngle(new THREE.Vector3().copy(spin).divideScalar(w), w * t));
      glow?.position.copy(nose.set(0, spec.halfExtents.y + 0.5, -spec.halfExtents.z * 0.75).applyQuaternion(rotation)).add(position);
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
      twin,
      glow,
      stepTo: (t) => {
        while (now < t - 1e-6) {
          const dt = Math.min(1 / 60, t - now);
          now += dt;
          place(now);
          while (pending[0] && now >= -pending[0].ago) hit(pending.shift()!);
          damage.isWrecked = plan.burning ?? damage.totaledPercent >= 99.9;
          if (plan.burning) damage.totaledPercent = Math.max(damage.totaledPercent, 92);
          view.update(dt, state, damage);
          const whole = wheels.map((w) => ({ ...w, isDetached: false })) as unknown as VehicleState['wheels'];
          twin?.update(dt, { ...state, wheels: whole }, { ...damage, zones: { ...NO_DAMAGE } });
        }
      },
    };
  }

  /** Four floats a pixel: linear light, or for `cars` the premultiplied display values. */
  shoot(shot: ShotPlan, width: number, height: number, samples: number, layer: Layer = 'all'): Float32Array {
    seedRandom(shot.seed ?? 7);
    const { renderer, camera, scene, sun, dome } = this;
    renderer.setSize(width, height, false);
    const frame = this.frame(shot.anchor);
    const shutter = shot.shutter ?? 0;
    const cars = shot.cars.map((plan) => this.cast(plan, shot.anchor));
    const first = shot.cars[0]!;
    const focusAt = frame.at(shot.camera.focus ?? first.at);
    const panVelocity = frame.along(first.velocity ?? [0, 0, 0]).multiplyScalar(shot.pan ?? 0);
    const from = frame.at(shot.camera.from);
    const to = frame.at(shot.camera.to);

    camera.fov = shot.camera.fov;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const pristine = camera.projectionMatrix.clone();
    const focus = frame.at([first.at[0], 0, first.at[2]]);
    this.track.update(0.6, focus, shot.anchor);

    // The game spreads its shadow map over 140 m of road; the studio only needs the set.
    Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 44, bottom: -30 });
    sun.shadow.camera.updateProjectionMatrix();
    if (sun.shadow.mapSize.x !== 4096) {
      sun.shadow.mapSize.set(4096, 4096);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    const sunDirection = shot.sun ? frame.along(shot.sun).normalize() : sun.position.clone().sub(sun.target.position).normalize();
    sun.target.position.copy(focus);
    this.fill.intensity = 0.95;

    for (const car of cars) {
      const visible = layer !== 'plate';
      car.view.root.visible = visible;
      car.view.effects.visible = visible;
      if (car.twin) car.twin.effects.visible = visible;
      car.stepTo(-shutter / 2);
    }
    this.track.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.layers.set(layer === 'cars' ? 3 : 0);
    });
    renderer.toneMappingExposure = shot.exposure ?? 1;

    const total = new Float32Array(width * height * 4);
    const bytes = new Uint8Array(width * height * 4);
    const toLinear = new Float32Array(256).map((_, i) => {
      const c = i / 255;
      // Soft edges and smoke are blended as displayed, so a cut-out is averaged that way too.
      if (layer === 'cars') return c;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const gl = renderer.getContext();
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    const direction = new THREE.Vector3();
    const shiftX = shot.shift?.[0] ?? 0;
    const shiftY = shot.shift?.[1] ?? 0;
    const lens = shot.camera.lens ?? 0;

    for (let i = 0; i < samples; i++) {
      const t = ((i + 0.5) / samples - 0.5) * shutter;
      for (const car of cars) car.stepTo(t);

      camera.up.set(0, 1, 0);
      camera.position.copy(from).addScaledVector(panVelocity, t);
      camera.lookAt(direction.copy(to).addScaledVector(panVelocity, t));
      camera.rotateZ(-(shot.camera.roll ?? 0) * DEG);
      camera.updateMatrixWorld();
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1);
      direction.setFromMatrixColumn(camera.matrixWorld, 2).negate();
      const depth = direction.dot(from.clone().negate().add(focusAt));

      // A point on a round aperture; the shear keeps the focal plane still.
      const radius = lens * Math.sqrt(halton(i + 1, 2));
      const angle = halton(i + 1, 3) * Math.PI * 2;
      const lx = Math.cos(angle) * radius;
      const ly = Math.sin(angle) * radius;
      camera.position.addScaledVector(right, lx).addScaledVector(up, ly);
      camera.updateMatrixWorld();
      const jx = (halton(i + 1, 5) - 0.5) / width;
      const jy = (halton(i + 1, 7) - 0.5) / height;
      const p = camera.projectionMatrix.copy(pristine);
      p.elements[8] = (p.elements[8] ?? 0) - lx * (p.elements[0]! / depth) - (shiftX + jx) * 2;
      p.elements[9] = (p.elements[9] ?? 0) - ly * (p.elements[5]! / depth) - (shiftY + jy) * 2;
      camera.projectionMatrixInverse.copy(p).invert();

      // Half-degree sun, and one direction of open sky per sample.
      sun.position
        .copy(sunDirection)
        .add(right.set(halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5, halton(i + 1, 5) - 0.5).multiplyScalar(0.02))
        .normalize()
        .multiplyScalar(130)
        .add(focus);
      const sin = Math.sqrt(halton(i + 1, 3) * 0.92);
      const spinAround = halton(i + 1, 2) * Math.PI * 2;
      dome.target.position.copy(focus);
      dome.position.set(Math.cos(spinAround) * sin, Math.sqrt(1 - sin * sin), Math.sin(spinAround) * sin).multiplyScalar(80).add(focus);
      for (const light of [sun, dome]) {
        light.target.updateMatrixWorld();
        light.updateMatrixWorld();
      }

      camera.layers.set(0);
      renderer.render(scene, camera);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      for (let k = 0; k < bytes.length; k += 4) {
        total[k] = total[k]! + toLinear[bytes[k]!]!;
        total[k + 1] = total[k + 1]! + toLinear[bytes[k + 1]!]!;
        total[k + 2] = total[k + 2]! + toLinear[bytes[k + 2]!]!;
        total[k + 3] = total[k + 3]! + bytes[k + 3]! / 255;
      }
    }
    for (let k = 0; k < total.length; k++) total[k] = total[k]! / samples;
    for (const car of cars) {
      car.view.dispose();
      car.twin?.dispose();
      car.glow?.removeFromParent();
    }
    return total;
  }
}
