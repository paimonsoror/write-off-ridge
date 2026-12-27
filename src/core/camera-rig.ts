import * as THREE from 'three';
import type { CameraMode, TrackLayout, Vec3, VehicleState } from '../shared/contract.ts';
import type { CameraMount, VehicleView } from '../shared/view-contract.ts';
import { stageCameraAt, stageShot } from '../stages/index.ts';
import type { StageCamera } from '../stages/index.ts';

const BASE_FOV = 60;
const MAX_FOV = 80;
const FAR_PLANE = 3000;

const CHASE = {
  chase: { distance: 6.6, height: 2.35, lookAhead: 5, lookUp: 0.7 },
  far: { distance: 11.5, height: 4.4, lookAhead: 6, lookUp: 0.4 },
} as const;

/** Added to the chase views over a big jump: up, back and tipped down, to see what is being jumped. */
const SOAR = { distance: 3.2, height: 3.4, lookAhead: 9, lookUp: -2.6 };

/** Trackside cameras alternate between these: low by the rail, standing height, on a pole. */
const TRACKSIDE_HEIGHTS = [1.1, 2.6, 5.2];
const TRACKSIDE_LATERAL = 7.5;
/** Over the rail, looking down the mountain, for a car that went that way. */
const EDGE_LATERAL = 11.5;
const EDGE_HEIGHT = 2.4;

/** Seconds per radian of a swaying view's swing. */
const SWAY_S = 3.6;

/** Fraction to move toward a target this frame, independent of frame rate. */
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Degrees up and down that show this many across. */
const upright = (acrossDeg: number, aspect: number): number =>
  2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(acrossDeg / 2)) / aspect));

type RigView = 'orbit' | 'tracking' | CameraMode;

/** Where the tracking camera runs relative to the car: ahead, to the side and above. */
const TRACKING = { ahead: 6.2, side: 4.4, height: 1.2 } as const;

export interface OrbitOptions {
  radius: number;
  height: number;
  /** Radians per second. */
  spin: number;
  /** Radians to swing to either side instead of going all the way round. */
  sway?: number;
  /** Starting angle; omit to carry on from the current view. */
  angle?: number;
  /** Metres behind the middle of the vehicle to look at: something long is more than its cab. */
  behind?: number;
  /** Shift the subject right by this fraction of the screen width, clear of a side panel. */
  screenShift?: number;
  /** Shift the subject up by this fraction of the screen height, clear of a bottom bar. */
  screenLift?: number;
}

export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.25, FAR_PLANE);
  /** Shift driving views up by this fraction of the screen height, clear of an overlay. */
  drivingLift = 0;
  /** Set while the car is in the middle of a survival jump. */
  isSoaring = false;
  private soar = 0;
  /** Below 1 the chase views move in, for something smaller than a car. */
  closeness = 1;
  /**
   * Degrees the chase views show from side to side, at least and at most, at a standstill. A long low screen would
   * otherwise be all verge and a square one all sky. Null shows whatever the shape of the screen makes of it.
   */
  across: { readonly narrowest: number; readonly widest: number } | null = null;
  /** Set by the game whenever the car changes. */
  mounts: { readonly cockpit: CameraMount; readonly hood: CameraMount } | null = null;
  /** See `VehicleView.eye`. */
  eye: VehicleView['eye'] | null = null;

  private readonly canvas: HTMLElement;
  private track: TrackLayout;
  /** Fixed cameras to use for the trackside view, or null to set them up along the road as the car goes. */
  private tripods: readonly StageCamera[] | null = null;
  private tripod: StageCamera | null = null;
  private tripodFov = 50;
  private readonly cursor: () => number;
  private view: RigView = 'orbit';
  private orbit: Required<OrbitOptions> = { radius: 7, height: 2, spin: 0.15, sway: 0, angle: 0.7, behind: 0, screenShift: 0, screenLift: 0 };

  private readonly anchor = new THREE.Vector3();
  private readonly direction = new THREE.Vector3(0, 0, -1);
  private readonly goal = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly scratch = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly mountQuat = new THREE.Quaternion();
  private readonly matrix = new THREE.Matrix4();
  private readonly lastVelocity = new THREE.Vector3();
  private readonly sway = new THREE.Vector3();

  private spot: { distance: number; position: THREE.Vector3; isEdge: boolean } | null = null;
  private spotCount = 0;
  private trauma = 0;
  private time = 0;
  private dragX: number | null = null;
  private idleSpin = 1;
  private swayFor = 0;
  private readonly focus = new THREE.Vector3();
  /** The player has asked their computer for less motion. */
  private readonly isCalm: boolean;
  private readonly shakeScale: number;
  private readonly abort = new AbortController();

  constructor(canvas: HTMLElement, track: TrackLayout, cursor: () => number) {
    this.canvas = canvas;
    this.track = track;
    this.cursor = cursor;
    this.isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.shakeScale = this.isCalm ? 0.15 : 1;
    const { signal } = this.abort;
    canvas.addEventListener('pointerdown', (e) => {
      if (this.view !== 'orbit') return;
      this.dragX = e.clientX;
      canvas.setPointerCapture(e.pointerId);
    }, { signal });
    canvas.addEventListener('pointermove', (e) => {
      if (this.dragX === null) return;
      this.orbit.angle -= (e.clientX - this.dragX) * 0.008;
      this.dragX = e.clientX;
      this.idleSpin = 0;
    }, { signal });
    const release = () => { this.dragX = null; };
    canvas.addEventListener('pointerup', release, { signal });
    canvas.addEventListener('pointercancel', release, { signal });
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    const isWide = width > height * 1.2;
    const x = isWide && this.view === 'orbit' ? this.orbit.screenShift : 0;
    const y = this.view === 'orbit' ? (isWide ? this.orbit.screenLift : 0) : this.drivingLift;
    if (x === 0 && y === 0) this.camera.clearViewOffset();
    else this.camera.setViewOffset(width, height, -x * width, y * height, width, height);
    this.camera.updateProjectionMatrix();
  }

  /** Reframe the orbit without disturbing where it is or how it turns. */
  frameOrbit(framing: Partial<OrbitOptions>): void {
    Object.assign(this.orbit, framing);
    if (this.view === 'orbit') this.resize(this.canvas.clientWidth, this.canvas.clientHeight);
  }

  startOrbit(options: OrbitOptions): void {
    const current = Math.atan2(this.camera.position.x - this.anchor.x, this.camera.position.z - this.anchor.z);
    this.orbit = { screenShift: 0, screenLift: 0, sway: 0, behind: 0, angle: current, ...options };
    if (this.isCalm) this.orbit.spin = this.orbit.sway = 0;
    this.swayFor = 0;
    this.idleSpin = 1;
    this.trauma = 0;
    this.enter('orbit');
  }

  /** Switch to a driving view, cutting straight to it. */
  startDriving(mode: CameraMode | 'tracking', state: VehicleState): void {
    this.anchor.copy(state.position as THREE.Vector3);
    this.lastVelocity.copy(state.linearVelocity as THREE.Vector3);
    this.sway.set(0, 0, 0);
    this.direction.set(0, 0, -1).applyQuaternion(this.quat.copy(state.rotation as THREE.Quaternion));
    this.spot = null;
    this.tripod = null;
    this.soar = this.isSoaring ? 1 : 0;
    this.enter(mode);
    this.camera.fov = this.fovFor(state);
    this.camera.updateProjectionMatrix();
  }

  /** Park the trackside camera near a known point, so a replay looks straight at the action. */
  frameShot(distance: number): void {
    this.placeSpot(distance);
  }

  /** Follow a car somewhere else. */
  setCourse(track: TrackLayout, tripods: readonly StageCamera[] | null): void {
    this.track = track;
    this.tripods = tripods;
    this.tripod = null;
    this.spot = null;
  }

  /** Shake from an impact, severity 0..1. */
  kick(severity: number): void {
    this.trauma = Math.min(1, this.trauma + severity * 0.75);
  }

  update(dt: number, state: VehicleState): void {
    this.time += dt;
    switch (this.view) {
      case 'orbit':
        this.updateOrbit(dt, state);
        break;
      case 'chase':
      case 'far':
        this.updateChase(dt, state, CHASE[this.view]);
        break;
      case 'tracking':
        this.updateTracking(dt, state);
        break;
      case 'hood':
      case 'cockpit':
        this.updateMounted(dt, state, this.view);
        break;
      case 'trackside':
        this.updateTrackside(state);
        break;
    }
    this.easeFov(dt, state);
    this.shake(dt);
  }

  private enter(view: RigView): void {
    this.view = view;
    // Interiors sit centimetres from the eye; everywhere else a longer near plane keeps depth precise.
    this.camera.near = view === 'cockpit' ? 0.06 : view === 'hood' ? 0.12 : 0.25;
    this.camera.up.set(0, 1, 0);
    this.resize(this.canvas.clientWidth, this.canvas.clientHeight);
  }

  private updateOrbit(dt: number, state: VehicleState): void {
    const o = this.orbit;
    this.idleSpin = Math.min(1, this.idleSpin + dt * 0.35);
    if (this.dragX === null) o.angle += o.spin * this.idleSpin * dt;
    this.swayFor += dt;
    const angle = o.angle + o.sway * Math.sin(this.swayFor / SWAY_S);
    // From somewhere else on the mountain, cut. From the same car, glide.
    this.focus.set(0, 0, o.behind).applyQuaternion(state.rotation as THREE.Quaternion).add(state.position as THREE.Vector3);
    // Something still falling takes the view along, or it would leave the frame.
    const { linearVelocity } = state;
    this.anchor.addScaledVector(linearVelocity as THREE.Vector3, dt);
    this.camera.position.addScaledVector(linearVelocity as THREE.Vector3, dt);
    const isCut = this.anchor.distanceToSquared(this.focus) > 900;
    if (isCut) this.anchor.copy(this.focus);
    else this.anchor.lerp(this.focus, ease(8, dt));
    this.goal.set(
      this.anchor.x + Math.sin(angle) * o.radius,
      this.anchor.y + o.height,
      this.anchor.z + Math.cos(angle) * o.radius,
    );
    this.goal.y = Math.max(this.goal.y, this.groundHeight(this.goal) + 0.55);
    this.camera.position.lerp(this.goal, isCut ? 1 : ease(5, dt));
    this.camera.lookAt(this.anchor);
  }

  private updateChase(dt: number, state: VehicleState, shape: (typeof CHASE)[keyof typeof CHASE]): void {
    const v = state.linearVelocity;
    const p = state.position;
    // Velocity feed-forward keeps the lag constant at any speed, so only jolts get smoothed out.
    this.anchor.x += v.x * dt;
    this.anchor.y += v.y * dt;
    this.anchor.z += v.z * dt;
    if (this.anchor.distanceToSquared(p as THREE.Vector3) > 36) this.anchor.copy(p as THREE.Vector3);
    const k = ease(13, dt);
    this.anchor.x += (p.x - this.anchor.x) * k;
    this.anchor.z += (p.z - this.anchor.z) * k;
    this.anchor.y += (p.y - this.anchor.y) * ease(8, dt);

    const forward = this.scratch
      .set(0, 0, -1)
      .applyQuaternion(this.quat.copy(state.rotation as THREE.Quaternion));
    const speed = Math.hypot(v.x, v.y, v.z);
    // Follow travel at speed (steady through spins and tumbles), the nose when slow.
    const travel = THREE.MathUtils.smoothstep(speed, 4, 12);
    const follow = state.isAirborne || state.isUpsideDown ? 1 : 0.8;
    if (speed > 0.1) {
      forward.multiplyScalar(1 - travel * follow);
      forward.x += (v.x / speed) * travel * follow;
      forward.y += (v.y / speed) * travel * follow;
      forward.z += (v.z / speed) * travel * follow;
    }
    // A slow roll points the nose anywhere, including straight up: keep the last heading then.
    if (Math.hypot(forward.x, forward.z) > 0.25) {
      forward.normalize();
      forward.y = THREE.MathUtils.clamp(forward.y, -0.32, 0.12);
      this.direction.lerp(forward, ease(5.5, dt)).normalize();
    }

    this.soar += ((this.isSoaring ? 1 : 0) - this.soar) * ease(this.isSoaring ? 2.2 : 4, dt);
    const { soar } = this;
    this.goal.copy(this.anchor).addScaledVector(this.direction, -shape.distance * this.closeness - SOAR.distance * soar);
    this.goal.y += shape.height * this.closeness + SOAR.height * soar;
    this.goal.y = Math.max(this.goal.y, this.groundHeight(this.goal) + 1.1);
    this.camera.position.copy(this.goal);
    this.look.copy(this.anchor).addScaledVector(this.direction, shape.lookAhead + SOAR.lookAhead * soar);
    this.look.y += shape.lookUp + SOAR.lookUp * soar;
    this.camera.lookAt(this.look);
  }

  /** A camera car running alongside, looking back at the front quarter. */
  private updateTracking(dt: number, state: VehicleState): void {
    const v = state.linearVelocity;
    this.anchor.addScaledVector(v as THREE.Vector3, dt);
    this.anchor.lerp(state.position as THREE.Vector3, ease(9, dt));
    const frame = this.track.frameAt(this.cursor());
    // Stay on the open side of the road, where there is no cliff to run into.
    this.goal
      .copy(this.anchor)
      .addScaledVector(frame.tangent as THREE.Vector3, TRACKING.ahead)
      .addScaledVector(frame.right as THREE.Vector3, TRACKING.side);
    this.goal.y += TRACKING.height;
    this.goal.y = Math.max(this.goal.y, this.groundHeight(this.goal) + 0.7);
    this.camera.position.copy(this.goal);
    this.camera.lookAt(this.anchor);
  }

  /** Bolted to the car: rolls over with it. */
  private updateMounted(dt: number, state: VehicleState, view: 'hood' | 'cockpit'): void {
    if (view === 'cockpit' && this.eye) {
      this.camera.position.copy(this.eye.position as THREE.Vector3);
      this.camera.quaternion.copy(this.eye.rotation as THREE.Quaternion);
      return;
    }
    const mount = this.mounts?.[view];
    if (!mount) return;
    const rotation = this.quat.copy(state.rotation as THREE.Quaternion);

    if (view === 'cockpit' && dt > 0) {
      // The driver's head lags behind the car's acceleration by a few centimetres.
      const pull = this.scratch
        .copy(state.linearVelocity as THREE.Vector3)
        .sub(this.lastVelocity)
        .divideScalar(-dt)
        .applyQuaternion(this.mountQuat.copy(rotation).invert())
        .multiplyScalar(0.0035 * this.shakeScale)
        .clampLength(0, 0.055);
      this.sway.lerp(pull, ease(7, dt));
      this.lastVelocity.copy(state.linearVelocity as THREE.Vector3);
    }

    const eye = this.goal.copy(mount.eye as THREE.Vector3);
    this.look.copy(mount.target as THREE.Vector3);
    this.matrix.lookAt(eye, this.look, this.camera.up);
    this.mountQuat.setFromRotationMatrix(this.matrix);
    if (view === 'cockpit') eye.add(this.sway);
    this.camera.position.copy(eye.applyQuaternion(rotation)).add(state.position as THREE.Vector3);
    this.camera.quaternion.copy(rotation).multiply(this.mountQuat);
  }

  private updateTrackside(state: VehicleState): void {
    const at = this.cursor();
    if (this.tripods) return this.updateTripod(this.tripods, at, state);
    const speed = Math.max(0, state.speedKmh / 3.6);
    if (state.position.y < this.track.frameAt(at).position.y - 5) {
      if (!this.spot?.isEdge) this.placeSpot(at + THREE.MathUtils.clamp(speed * 0.8, 5, 30), true);
    } else if (!this.spot || at > this.spot.distance + 26 || at < this.spot.distance - 140) {
      this.placeSpot(at + THREE.MathUtils.clamp(speed * 1.7, 14, 75));
    }
    this.camera.position.copy(this.spot!.position);
    this.camera.lookAt(state.position.x, state.position.y + 0.2, state.position.z);
  }

  private updateTripod(tripods: readonly StageCamera[], at: number, state: VehicleState): void {
    const tripod = stageCameraAt(tripods, at);
    const shot = stageShot(tripod, state.position, this.track.groundHeight(state.position, at));
    this.camera.position.copy(shot.position as THREE.Vector3);
    this.camera.lookAt(shot.target.x, shot.target.y, shot.target.z);
    this.tripodFov = shot.fov;
    if (tripod === this.tripod) return;
    this.tripod = tripod;
    this.camera.fov = shot.fov;
    this.camera.updateProjectionMatrix();
  }

  private placeSpot(distance: number, isEdge = false): void {
    const n = this.spotCount++;
    const frame = this.track.frameAt(distance);
    const side = n % 2 === 0 ? 1 : -1;
    const position = new THREE.Vector3()
      .copy(frame.position as THREE.Vector3)
      .addScaledVector(frame.right as THREE.Vector3, isEdge ? EDGE_LATERAL : side * TRACKSIDE_LATERAL)
      .addScaledVector(frame.up as THREE.Vector3, isEdge ? EDGE_HEIGHT : TRACKSIDE_HEIGHTS[n % TRACKSIDE_HEIGHTS.length]!);
    this.spot = { distance, position, isEdge };
  }

  private fovFor(state: VehicleState): number {
    if (this.view === 'orbit' || this.view === 'tracking') return 46;
    if (this.view === 'trackside' && this.tripods) return this.tripodFov;
    if (this.view === 'trackside') {
      // Long lens far away, wide as the car goes by.
      const range = this.camera.position.distanceTo(state.position as THREE.Vector3);
      return THREE.MathUtils.clamp(2 * THREE.MathUtils.radToDeg(Math.atan(4.6 / Math.max(1, range))), 14, 62);
    }
    const rush = Math.min(1, Math.max(0, state.speedKmh - 30) / 230);
    if (this.view === 'hood' || this.view === 'cockpit') return (this.mounts?.[this.view].fov ?? 65) + rush * 7;
    const fov = BASE_FOV + (MAX_FOV - BASE_FOV) * rush;
    if (!this.across) return fov;
    const { aspect } = this.camera;
    const share = fov / BASE_FOV;
    return Math.min(Math.max(fov, upright(this.across.narrowest * share, aspect)), upright(this.across.widest * share, aspect));
  }

  private easeFov(dt: number, state: VehicleState): void {
    const next = this.camera.fov + (this.fovFor(state) - this.camera.fov) * ease(this.view === 'trackside' ? 9 : 4, dt);
    if (Math.abs(next - this.camera.fov) < 0.005) return;
    this.camera.fov = next;
    this.camera.updateProjectionMatrix();
  }

  private shake(dt: number): void {
    if (this.trauma <= 0) return;
    const reach = this.view === 'trackside' ? 0.25 : 1;
    const s = this.trauma * this.trauma * this.shakeScale * reach;
    const t = this.time * 38;
    this.camera.rotateZ(s * 0.05 * Math.sin(t * 1.13));
    this.camera.rotateX(s * 0.035 * Math.sin(t * 1.71 + 1.3));
    this.camera.rotateY(s * 0.035 * Math.sin(t * 1.37 + 4.1));
    this.trauma = Math.max(0, this.trauma - dt * 1.7);
  }

  /** Height of the land under a point, so the camera never sinks into the hill. */
  private groundHeight(p: Vec3): number {
    return this.track.groundHeight(p, this.cursor());
  }

  dispose(): void {
    this.abort.abort();
  }
}
