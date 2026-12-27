import type {
  DamageState,
  ImpactEvent,
  LostPartEvent,
  Pose,
  PropState,
  Quat,
  RiderState,
  SurfaceKind,
  TrailerState,
  Vec3,
  VehicleState,
  WheelState,
} from '../shared/contract.ts';
import type { RollerMotion } from '../shared/roller-catalog.ts';
import { DAMAGE_ZONES, RIDER_PARTS } from '../shared/contract.ts';

const SURFACES: readonly SurfaceKind[] = ['asphalt', 'ramp', 'bump', 'grass', 'rock', 'concrete', 'metal', 'prop'];
const WHEEL_FLOATS = 13;
const BODY_FLOATS = 27;
const DAMAGE_FLOATS = 4 + DAMAGE_ZONES.length;
const FRAME_FLOATS = 1 + BODY_FLOATS + 4 * WHEEL_FLOATS + DAMAGE_FLOATS;
const RIDER_FLOATS = 7 * RIDER_PARTS.length;
const TRAILER_FLOATS = 14 + 2 * WHEEL_FLOATS;
const ROLLER_FLOATS = 9;
const PASSENGERS: readonly RollerMotion['passenger'][] = ['running', 'tumbling', 'wedged', 'out'];
const SLOW_MOTION = 0.38;
/** Impacts at least this severe get slow motion around them. */
const HIGHLIGHT_SEVERITY = 0.45;

interface TimedImpact {
  time: number;
  event: ImpactEvent;
}

interface TimedPart {
  time: number;
  event: LostPartEvent;
}

/** Where the recorded events go as playback passes them. */
export interface ReplaySink {
  onImpact(event: ImpactEvent): void;
  onLostPart(event: LostPartEvent): void;
  onProps(props: PropState[]): void;
}

interface TimedProp {
  time: number;
  state: PropState;
}

/** Records a whole run: about 85 floats per frame, so a few megabytes for two minutes. */
export class ReplayRecorder {
  private frames = new Float32Array(FRAME_FLOATS * 4096);
  private count = 0;
  private hasRider = false;
  /** A thrown rider's limbs, one block a frame from the throw on. Seated riders need none: the view poses them. */
  private limbs = new Float32Array(0);
  private thrownFrom = Infinity;
  /** One block a frame, for vehicles that tow something. */
  private towed = new Float32Array(0);
  private hasTrailer = false;
  /** Likewise, for machines that are nothing but a wheel. */
  private rolled = new Float32Array(0);
  private hasRoller = false;
  readonly impacts: TimedImpact[] = [];
  readonly props: TimedProp[] = [];
  readonly lostParts: TimedPart[] = [];

  reset(): void {
    this.count = 0;
    this.hasRider = false;
    this.hasTrailer = false;
    this.hasRoller = false;
    this.thrownFrom = Infinity;
    this.impacts.length = 0;
    this.props.length = 0;
    this.lostParts.length = 0;
  }

  get duration(): number {
    return this.count === 0 ? 0 : this.frames[(this.count - 1) * FRAME_FLOATS]!;
  }

  record(time: number, v: VehicleState, damage: DamageState, movedProps: readonly PropState[]): void {
    if (v.rider) this.recordRider(v.rider);
    if (v.trailer) this.recordTrailer(v.trailer);
    if (v.roller) this.recordRoller(v.roller);
    this.frames = withRoom(this.frames, (this.count + 1) * FRAME_FLOATS);
    const f = this.frames;
    let i = this.count++ * FRAME_FLOATS;
    f[i++] = time;
    i = put3(f, i, v.position);
    i = put4(f, i, v.rotation);
    i = put3(f, i, v.linearVelocity);
    i = put3(f, i, v.angularVelocity);
    for (const n of [v.forwardSpeed, v.speedKmh, v.gear, v.rpm01, v.throttle, v.brake, v.steer, v.brakeHeat01, v.airTimeSeconds]) f[i++] = n;
    f[i++] = +v.handbrake;
    f[i++] = +v.isAirborne;
    f[i++] = +v.isUpsideDown;
    f[i++] = v.nitrous01 ?? -1;
    f[i++] = +(v.isBoosting ?? false);
    for (const w of v.wheels) i = putWheel(f, i, w);
    f[i++] = damage.totaledPercent;
    f[i++] = +damage.isWrecked;
    f[i++] = damage.steeringPull;
    f[i++] = damage.enginePowerFactor;
    for (const zone of DAMAGE_ZONES) f[i++] = damage.zones[zone];

    for (const p of movedProps) {
      this.props.push({ time, state: { id: p.id, position: { ...p.position }, rotation: { ...p.rotation } } });
    }
  }

  private recordTrailer(trailer: TrailerState): void {
    this.hasTrailer = true;
    let i = this.count * TRAILER_FLOATS;
    this.towed = withRoom(this.towed, i + TRAILER_FLOATS);
    const f = this.towed;
    i = put4(f, put3(f, i, trailer.position), trailer.rotation);
    i = put3(f, put3(f, i, trailer.linearVelocity), trailer.angularVelocity);
    f[i++] = +trailer.isHitched;
    for (const w of trailer.wheels) i = putWheel(f, i, w);
  }

  /** Its place and its carriage are the vehicle's own pose, and whoever is outside is the thrown rider. */
  private recordRoller(roller: RollerMotion): void {
    this.hasRoller = true;
    let i = this.count * ROLLER_FLOATS;
    this.rolled = withRoom(this.rolled, i + ROLLER_FLOATS);
    const f = this.rolled;
    i = put4(f, i, roller.shell.rotation);
    for (const n of [roller.roll, roller.spin, roller.passengerAngle, PASSENGERS.indexOf(roller.passenger), roller.toppled01]) f[i++] = n;
  }

  private sampleRoller(lo: number, hi: number, t: number, { vehicle: v, roller, rider }: ReplayState): void {
    const { mix, step, mix4 } = between(this.rolled, lo * ROLLER_FLOATS, hi * ROLLER_FLOATS, t);
    mix4(roller.shell.rotation);
    roller.roll = mix();
    roller.spin = mix();
    // The short way round: it goes from half a turn ahead to half a turn behind.
    const from = this.rolled[lo * ROLLER_FLOATS + 6]!, by = mix() - from;
    roller.passengerAngle = from + (Math.abs(by) > Math.PI * t ? by - Math.sign(by) * Math.PI * 2 * t : by);
    roller.passenger = PASSENGERS[step()] ?? 'running';
    roller.toppled01 = mix();
    for (const pose of [roller.shell, roller.carriage]) Object.assign(pose.position, v.position);
    Object.assign(roller.carriage.rotation, v.rotation);
    roller.outside = v.rider?.isThrown ? rider.parts[0] : undefined;
  }

  private recordRider(rider: RiderState): void {
    this.hasRider = true;
    if (!rider.isThrown) return;
    this.thrownFrom = Math.min(this.thrownFrom, this.count);
    let i = (this.count - this.thrownFrom) * RIDER_FLOATS;
    this.limbs = withRoom(this.limbs, i + RIDER_FLOATS);
    for (const part of rider.parts) i = put4(this.limbs, put3(this.limbs, i, part.position), part.rotation);
  }

  private sampleRider(lo: number, hi: number, t: number, rider: RiderState): void {
    rider.isThrown = lo >= this.thrownFrom;
    if (!rider.isThrown) return;
    const f = this.limbs;
    let a = (lo - this.thrownFrom) * RIDER_FLOATS;
    let b = (hi - this.thrownFrom) * RIDER_FLOATS;
    for (const { position, rotation } of rider.parts) {
      position.x = f[a]! + (f[b]! - f[a]!) * t;
      position.y = f[a + 1]! + (f[b + 1]! - f[a + 1]!) * t;
      position.z = f[a + 2]! + (f[b + 2]! - f[a + 2]!) * t;
      mixQuat(f, a + 3, b + 3, t, rotation);
      a += 7;
      b += 7;
    }
  }

  recordImpact(time: number, event: ImpactEvent): void {
    this.impacts.push({ time, event });
  }

  recordLostPart(time: number, event: LostPartEvent): void {
    this.lostParts.push({ time, event });
  }

  /** Fill `out` with the interpolated state at a time. */
  sample(time: number, out: ReplayState): void {
    if (this.count === 0) return;
    let lo = 0;
    let hi = this.count - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.frames[mid * FRAME_FLOATS]! <= time) lo = mid;
      else hi = mid;
    }
    const f = this.frames;
    const a = lo * FRAME_FLOATS;
    const b = hi * FRAME_FLOATS;
    const span = f[b]! - f[a]!;
    const t = span > 0 ? Math.min(1, Math.max(0, (time - f[a]!) / span)) : 0;
    const { mix, step, mix3, mix4, wheel } = between(f, a + 1, b + 1, t);

    const { vehicle: v, damage: d } = out;
    v.rider = this.hasRider ? out.rider : undefined;
    if (v.rider) this.sampleRider(lo, hi, t, v.rider);
    v.trailer = this.hasTrailer ? out.trailer : undefined;
    if (v.trailer) {
      const { trailer } = out;
      const at = between(this.towed, lo * TRAILER_FLOATS, hi * TRAILER_FLOATS, t);
      at.mix3(trailer.position);
      at.mix4(trailer.rotation);
      at.mix3(trailer.linearVelocity);
      at.mix3(trailer.angularVelocity);
      trailer.isHitched = at.step() > 0;
      trailer.wheels.forEach(at.wheel);
    }
    mix3(v.position);
    mix4(v.rotation);
    mix3(v.linearVelocity);
    mix3(v.angularVelocity);
    v.roller = this.hasRoller ? out.roller : undefined;
    if (v.roller) this.sampleRoller(lo, hi, t, out);
    v.forwardSpeed = mix();
    v.speedKmh = mix();
    v.gear = step();
    v.rpm01 = mix();
    v.throttle = mix();
    v.brake = mix();
    v.steer = mix();
    v.brakeHeat01 = mix();
    v.airTimeSeconds = step();
    v.handbrake = step() > 0;
    v.isAirborne = step() > 0;
    v.isUpsideDown = step() > 0;
    const gas = step();
    v.nitrous01 = gas < 0 ? undefined : gas;
    v.isBoosting = step() > 0;
    v.wheels.forEach(wheel);
    d.totaledPercent = step();
    d.isWrecked = step() > 0;
    d.steeringPull = step();
    d.enginePowerFactor = step();
    for (const zone of DAMAGE_ZONES) d.zones[zone] = step();
  }
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

export interface ReplayState {
  vehicle: VehicleState;
  /** Handed to the vehicle whenever the recording has somebody on it. */
  rider: RiderState;
  /** Likewise, for a recording of something that tows. */
  trailer: TrailerState;
  /** Likewise, for a recording of something that is nothing but a wheel. */
  roller: RollerMotion;
  damage: Mutable<DamageState> & { zones: Record<(typeof DAMAGE_ZONES)[number], number> };
}

export function createReplayState(): ReplayState {
  const zero = (): Vec3 => ({ x: 0, y: 0, z: 0 });
  const wheel = (): WheelState => ({
    localPosition: zero(), steerAngle: 0, spinAngle: 0, isGrounded: false, compression: 0, slip: 0,
    health: 1, isDetached: false, contactPoint: zero(), surface: 'asphalt',
  });
  return {
    rider: { isThrown: false, isSettled: false, parts: RIDER_PARTS.map((): Pose => ({ position: zero(), rotation: { x: 0, y: 0, z: 0, w: 1 } })) },
    roller: {
      shell: { position: zero(), rotation: { x: 0, y: 0, z: 0, w: 1 } }, carriage: { position: zero(), rotation: { x: 0, y: 0, z: 0, w: 1 } },
      roll: 0, spin: 0, passengerAngle: 0, passenger: 'running', toppled01: 0,
    },
    trailer: {
      position: zero(), rotation: { x: 0, y: 0, z: 0, w: 1 }, linearVelocity: zero(), angularVelocity: zero(),
      isHitched: true, wheels: [wheel(), wheel()],
    },
    vehicle: {
      position: zero(), rotation: { x: 0, y: 0, z: 0, w: 1 }, linearVelocity: zero(), angularVelocity: zero(),
      forwardSpeed: 0, speedKmh: 0, gear: 1, rpm01: 0, throttle: 0, brake: 0, steer: 0, handbrake: false,
      brakeHeat01: 0, isAirborne: false, airTimeSeconds: 0, isUpsideDown: false,
      wheels: [wheel(), wheel(), wheel(), wheel()],
    },
    damage: {
      totaledPercent: 0, isWrecked: false, steeringPull: 0, enginePowerFactor: 1,
      zones: { front: 0, rear: 0, left: 0, right: 0, roof: 0, wheels: 0 },
    },
  };
}

/** Plays one stretch of a recording, slowing down around the big hits. */
export class ReplayPlayer {
  readonly state = createReplayState();
  time: number;
  /** Playback speed right now, for sound and effects. */
  rate = 1;
  private nextImpact = 0;
  private nextProp = 0;
  private nextPart = 0;
  private readonly recorder: ReplayRecorder;
  private readonly end: number;
  private readonly highlights: number[];

  constructor(recorder: ReplayRecorder, start: number, end: number) {
    this.recorder = recorder;
    this.time = Math.max(0, start);
    this.end = Math.min(recorder.duration, end);
    this.highlights = recorder.impacts
      .filter((i) => i.event.severity >= HIGHLIGHT_SEVERITY && i.time >= start && i.time <= end)
      .map((i) => i.time)
      .concat(recorder.lostParts.filter((p) => p.event.blast01 && p.time >= start && p.time <= end).map((p) => p.time));
    recorder.sample(this.time, this.state);
  }

  get isOver(): boolean {
    return this.time >= this.end;
  }

  /** Everything that happened before the clip, so the car starts with the right dents. */
  catchUp(sink: ReplaySink): void {
    const { impacts } = this.recorder;
    while (this.nextImpact < impacts.length && impacts[this.nextImpact]!.time < this.time) {
      const { event } = impacts[this.nextImpact++]!;
      if (event.damagePoints > 0.05) sink.onImpact(event);
    }
    this.playParts(sink);
    sink.onProps(this.takeProps());
  }

  advance(dt: number, sink: ReplaySink): void {
    const isNearHit = this.highlights.some((t) => this.time > t - 0.3 && this.time < t + 0.4);
    this.rate += ((isNearHit ? SLOW_MOTION : 1) - this.rate) * (1 - Math.exp(-9 * dt));
    this.time = Math.min(this.end, this.time + dt * this.rate);
    this.recorder.sample(this.time, this.state);
    const { impacts } = this.recorder;
    while (this.nextImpact < impacts.length && impacts[this.nextImpact]!.time <= this.time) {
      sink.onImpact(impacts[this.nextImpact++]!.event);
    }
    this.playParts(sink);
    const props = this.takeProps();
    if (props.length) sink.onProps(props);
  }

  /** Jump to the end of the recording, so the wreck looks the way the run left it. */
  finish(sink: ReplaySink): void {
    this.time = this.recorder.duration + 1;
    this.catchUp(sink);
  }

  private playParts(sink: ReplaySink): void {
    const { lostParts } = this.recorder;
    while (this.nextPart < lostParts.length && lostParts[this.nextPart]!.time <= this.time) {
      sink.onLostPart(lostParts[this.nextPart++]!.event);
    }
  }

  /** Latest pose per prop up to the current time. */
  private takeProps(): PropState[] {
    const { props } = this.recorder;
    const latest = new Map<number, PropState>();
    while (this.nextProp < props.length && props[this.nextProp]!.time <= this.time) {
      const { state } = props[this.nextProp++]!;
      latest.set(state.id, state);
    }
    return [...latest.values()];
  }
}

function withRoom(f: Float32Array<ArrayBuffer>, length: number): Float32Array<ArrayBuffer> {
  if (length <= f.length) return f;
  const grown = new Float32Array(Math.max(length, f.length * 2, RIDER_FLOATS * 600));
  grown.set(f);
  return grown;
}

/** Reads one block in step with the next one, blending the two. */
function between(f: Float32Array, a: number, b: number, t: number) {
  const mix = (): number => f[a]! + (f[b++]! - f[a++]!) * t;
  const step = (): number => (b++, f[a++]!);
  const mix3 = (v: Vec3): void => { v.x = mix(); v.y = mix(); v.z = mix(); };
  const mix4 = (q: Quat): void => { mixQuat(f, a, b, t, q); a += 4; b += 4; };
  const wheel = (w: WheelState): void => {
    mix3(w.localPosition);
    mix3(w.contactPoint);
    w.steerAngle = mix();
    w.spinAngle = mix();
    w.compression = mix();
    w.slip = mix();
    w.health = step();
    const flags = step();
    w.isGrounded = (flags & 1) > 0;
    w.isDetached = (flags & 2) > 0;
    w.surface = SURFACES[step()] ?? 'asphalt';
  };
  return { mix, step, mix3, mix4, wheel };
}

function putWheel(f: Float32Array, at: number, w: WheelState): number {
  let i = put3(f, put3(f, at, w.localPosition), w.contactPoint);
  for (const n of [w.steerAngle, w.spinAngle, w.compression, w.slip, w.health]) f[i++] = n;
  f[i++] = +w.isGrounded + 2 * +w.isDetached;
  f[i++] = SURFACES.indexOf(w.surface);
  return i;
}

function put3(f: Float32Array, i: number, v: Vec3): number {
  f[i] = v.x;
  f[i + 1] = v.y;
  f[i + 2] = v.z;
  return i + 3;
}

function put4(f: Float32Array, i: number, q: Quat): number {
  f[i] = q.x;
  f[i + 1] = q.y;
  f[i + 2] = q.z;
  f[i + 3] = q.w;
  return i + 4;
}

/** Normalised lerp; frames are 1/60 s apart, so the difference from slerp is invisible. */
function mixQuat(f: Float32Array, a: number, b: number, t: number, out: Quat): void {
  const dot = f[a]! * f[b]! + f[a + 1]! * f[b + 1]! + f[a + 2]! * f[b + 2]! + f[a + 3]! * f[b + 3]!;
  const s = dot < 0 ? -t : t;
  const k = 1 - t;
  const x = f[a]! * k + f[b]! * s;
  const y = f[a + 1]! * k + f[b + 1]! * s;
  const z = f[a + 2]! * k + f[b + 2]! * s;
  const w = f[a + 3]! * k + f[b + 3]! * s;
  const n = 1 / Math.hypot(x, y, z, w);
  out.x = x * n;
  out.y = y * n;
  out.z = z * n;
  out.w = w * n;
}
