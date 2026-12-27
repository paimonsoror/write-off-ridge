import type { DriverInput } from '../shared/contract.ts';

/**
 * Driving with two thumbs on a phone held sideways. Nothing here knows about the page or the game, so it can be tested
 * and tried without either. All positions are CSS pixels from the top left.
 */
export type SchemeId = 'slide' | 'sides';

export const SCHEMES: readonly { id: SchemeId; label: string; hint: string }[] = [
  { id: 'slide', label: 'Slide', hint: 'Left thumb slides to steer. Right thumb brakes.' },
  { id: 'sides', label: 'Two sides', hint: 'Hold a side to go there. Hold both to brake.' },
];

export const schemeInfo = (id: SchemeId): (typeof SCHEMES)[number] => SCHEMES.find((scheme) => scheme.id === id)!;

export interface Glass {
  readonly width: number;
  readonly height: number;
}

/** What has to be known about the car to decide what a thumb means. */
export interface Moment {
  readonly isAirborne: boolean;
  readonly speedKmh: number;
}

export interface Pad {
  readonly id: 'left' | 'right' | 'brake' | 'boost';
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  isHeld: boolean;
}

export interface TouchScheme {
  readonly id: SchemeId;
  /** The gas works itself up to this speed and leaves the rest to the hill. Infinity is flat out. */
  paceKmh: number;
  /** Whether there is nitrous to set off. */
  hasBoost: boolean;
  /** Whether the machine is nothing but a wheel: one of those is wound up in the air, not thrown about. */
  isRoller: boolean;
  readonly pads: readonly Pad[];
  /** Where the steering thumb is and what it is measured from, for drawing. Null with nothing to slide. */
  readonly stick: { readonly x: number; readonly y: number; readonly homeX: number; readonly isDown: boolean } | null;
  /** True once the car has been off the ground for longer than a bump takes. */
  readonly isFlying: boolean;
  resize(glass: Glass): void;
  press(id: number, x: number, y: number): void;
  drag(id: number, x: number, y: number): void;
  lift(id: number): void;
  /** Once a frame. The answer is the same object every time. */
  read(dtSeconds: number, moment: Moment): DriverInput;
  /** Forget every finger: the run is over, or the screen has changed under them. */
  clear(): void;
}

/** About a centimetre: as far as a thumb goes without the hand moving. */
export const REACH_PX = 60;
/** The middle of the steering never comes nearer to the edge than this: swiping in from there means "back" to the phone. */
export const HOME_MIN_PX = 96;
const DEAD_PX = 3;
/** Above 1 the middle is calmer than the edge. */
const CURVE = 1.2;
/** The throwing thumb has to mean it: this far before the car starts to flip. */
export const TRICK_PX = 26;
const TRICK_FULL_PX = 70;
/** The strip along the top belongs to the pause button. */
export const TOP_PX = 56;
/** Off the ground for less than this is a bump. */
export const HOP_S = 0.18;
/** A flick is a whole flip: once begun it goes on this long, whatever the thumb does. Holding on makes it two. */
export const THROW_S = 0.85;
/** A little gas in the air. All of it would lift the nose. */
const AIR_THROTTLE = 0.3;
/** Fingers land beside what they aim at. */
const PAD_SLACK = 1.15;

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
const isOn = (pad: Pad, x: number, y: number): boolean => Math.hypot(x - pad.x, y - pad.y) < pad.radius * PAD_SLACK;

abstract class Scheme implements TouchScheme {
  abstract readonly id: SchemeId;
  abstract readonly pads: readonly Pad[];
  paceKmh = Infinity;
  hasBoost = false;
  isRoller = false;
  readonly stick: TouchScheme['stick'] = null;
  protected glass: Glass;
  protected readonly fingers = new Map<number, { x: number; y: number }>();
  protected readonly input: DriverInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitrous: false };
  protected boost: Pad;
  private airFor = 0;

  constructor(glass: Glass) {
    this.glass = glass;
    this.boost = this.placeBoost();
  }

  get isFlying(): boolean {
    return this.airFor > HOP_S;
  }

  resize(glass: Glass): void {
    this.glass = glass;
    this.boost = this.placeBoost();
    this.clear();
  }

  press(id: number, x: number, y: number): void {
    if (y >= TOP_PX) this.fingers.set(id, { x, y });
  }

  drag(id: number, x: number, y: number): void {
    const finger = this.fingers.get(id);
    if (finger) Object.assign(finger, { x, y });
  }

  lift(id: number): void {
    this.fingers.delete(id);
  }

  clear(): void {
    this.fingers.clear();
    for (const pad of this.pads) pad.isHeld = false;
  }

  read(dtSeconds: number, moment: Moment): DriverInput {
    this.airFor = moment.isAirborne ? this.airFor + dtSeconds : 0;
    const { boost } = this;
    boost.isHeld = this.hasBoost && [...this.fingers.values()].some(({ x, y }) => isOn(boost, x, y));
    this.input.nitrous = boost.isHeld;
    return this.input;
  }

  private placeBoost(): Pad {
    const { width, height } = this.glass;
    return { id: 'boost', x: width - 214, y: height - 70, radius: 42, isHeld: false };
  }

  /** Gas by itself, unless the brake is on. */
  protected drive({ speedKmh, isAirborne }: Moment, isBraking: boolean): void {
    const { input } = this;
    input.throttle = isBraking ? 0 : isAirborne ? AIR_THROTTLE : clamp(0.25 + (this.paceKmh - speedKmh) / 12, 0, 1);
    input.brake = isBraking && !isAirborne ? 1 : 0;
    input.handbrake = false;
  }
}

/**
 * Left thumb steers, right thumb brakes on the road and throws the car about in the air. Each has half the screen and
 * starts wherever it lands, so nobody has to look for a button. Only nitrous is one.
 */
class Slide extends Scheme {
  readonly id = 'slide';
  override readonly stick = { x: 0, y: 0, homeX: 0, isDown: false };
  private stickId: number | null = null;
  /** The right thumb, and where a throw is measured from: where it came down, or was when the car took off. */
  private grip: { id: number; x: number; y: number; fromX: number; fromY: number } | null = null;
  /** Seconds left of a throw that has begun, and which way it goes, -1..1 each. */
  private throwLeft = 0;
  private readonly thrown = { x: 0, y: 0 };
  private brake: Pad = this.placeBrake();

  get pads(): readonly Pad[] {
    return [this.brake, this.boost];
  }

  private placeBrake(): Pad {
    const { width, height } = this.glass;
    return { id: 'brake', x: width - 92, y: height - 84, radius: 54, isHeld: false };
  }

  override resize(glass: Glass): void {
    super.resize(glass);
    this.brake = this.placeBrake();
  }

  override press(id: number, x: number, y: number): void {
    super.press(id, x, y);
    if (!this.fingers.has(id)) return;
    if (x > this.glass.width / 2) {
      if (!this.hasBoost || !isOn(this.boost, x, y)) this.grip = { id, x, y, fromX: x, fromY: y };
    } else if (this.stickId === null) {
      this.stickId = id;
      Object.assign(this.stick, { x, y, homeX: Math.max(HOME_MIN_PX, x), isDown: true });
    }
  }

  override drag(id: number, x: number, y: number): void {
    super.drag(id, x, y);
    if (id === this.grip?.id) Object.assign(this.grip, { x, y });
    if (id !== this.stickId) return;
    const { stick } = this;
    stick.x = x;
    stick.y = y;
    // Home follows on a leash, so turning back works at once however far the thumb has gone.
    stick.homeX = Math.max(HOME_MIN_PX, clamp(stick.homeX, x - REACH_PX, x + REACH_PX));
  }

  override lift(id: number): void {
    super.lift(id);
    if (id === this.grip?.id) this.grip = null;
    if (id === this.stickId) this.letGoOfStick();
  }

  override clear(): void {
    super.clear();
    this.letGoOfStick();
    this.grip = null;
    this.throwLeft = 0;
  }

  private letGoOfStick(): void {
    this.stickId = null;
    this.stick.isDown = false;
  }

  override read(dtSeconds: number, moment: Moment): DriverInput {
    const wasFlying = this.isFlying;
    const input = super.read(dtSeconds, moment);
    const { stick, grip, thrown, isFlying } = this;
    // A thumb on the brake at the lip is not a throw. It has to move first.
    if (grip && isFlying && !wasFlying) Object.assign(grip, { fromX: grip.x, fromY: grip.y });
    this.brake.isHeld = grip !== null;
    this.drive(moment, grip !== null);

    const dx = stick.isDown ? stick.x - stick.homeX : 0;
    const far = Math.max(0, Math.abs(dx) - DEAD_PX) / (REACH_PX - DEAD_PX);
    input.steer = Math.sign(dx) * Math.min(1, far) ** CURVE;

    if (!isFlying) {
      this.throwLeft = 0;
      return input;
    }
    input.throttle = input.brake = 0;
    this.throwLeft -= dtSeconds;
    const [gx, gy] = grip ? [grip.x - grip.fromX, grip.y - grip.fromY] : [0, 0];
    if (Math.hypot(gx, gy) >= TRICK_PX) {
      if (this.throwLeft <= 0) this.throwLeft = THROW_S;
      thrown.x = lean(gx);
      thrown.y = lean(gy);
    } else if (this.throwLeft <= 0) return input;
    if (this.isRoller && Math.abs(thrown.y) >= Math.abs(thrown.x)) {
      // Away from you is the way it rolls: that winds it up. Towards you is backspin.
      input.steer = 0;
      input.throttle = Math.max(0, -thrown.y);
      input.brake = Math.max(0, thrown.y);
      return input;
    }
    input.handbrake = true;
    input.steer = thrown.x;
    // Pushing the thumb away throws the nose down, pulling it back brings the nose up.
    input.brake = Math.max(0, -thrown.y);
    input.throttle = Math.max(0, thrown.y);
    return input;
  }
}

function lean(px: number): number {
  const beyond = Math.abs(px) - TRICK_PX * 0.6;
  return beyond <= 0 ? 0 : Math.sign(px) * Math.min(1, beyond / (TRICK_FULL_PX - TRICK_PX * 0.6));
}

/** Hold the left of the screen to go left, the right to go right, both to brake. */
class Sides extends Scheme {
  readonly id = 'sides';
  private sides: readonly [left: Pad, right: Pad] = this.placeSides();

  get pads(): readonly Pad[] {
    return [...this.sides, this.boost];
  }

  private placeSides(): [Pad, Pad] {
    const { width, height } = this.glass;
    const y = height - 84;
    return [{ id: 'left', x: 92, y, radius: 54, isHeld: false }, { id: 'right', x: width - 92, y, radius: 54, isHeld: false }];
  }

  override resize(glass: Glass): void {
    super.resize(glass);
    this.sides = this.placeSides();
  }

  override read(dtSeconds: number, moment: Moment): DriverInput {
    const input = super.read(dtSeconds, moment);
    const [left, right] = this.sides;
    left.isHeld = right.isHeld = false;
    for (const { x, y } of this.fingers.values()) {
      if (this.hasBoost && isOn(this.boost, x, y)) continue;
      (x < this.glass.width / 2 ? left : right).isHeld = true;
    }
    this.drive(moment, left.isHeld && right.isHeld);
    input.steer = Number(right.isHeld) - Number(left.isHeld);
    return input;
  }
}

export function createScheme(id: SchemeId, glass: Glass): TouchScheme {
  return id === 'slide' ? new Slide(glass) : new Sides(glass);
}
