import type { DamageZone, RideModelId } from '../../../shared/contract.ts';
import { RIDE_CATALOG } from '../../../shared/ride-catalog.ts';
import type { RideSpec } from '../../../shared/ride-catalog.ts';
import type { V3 } from '../../mesh/geo.ts';
import { PartBuilder } from '../../mesh/part-builder.ts';
import type { Livery } from '../../materials.ts';
import type { DialPlan } from '../instruments.ts';
import { joinParts } from '../skin.ts';
import type { SkinData } from '../skin.ts';

/**
 * Machines are modelled where they stand in the garage: ground at y = 0, stock ride height, wheels
 * on their hubs. `MachineKit.finish` moves everything down into chassis space.
 */

/** A point that moves with a bone. */
export interface Hold {
  on: string;
  at: V3;
}

/** Stretched between two holds: springs, arms, chain runs. */
export interface LinkPlan {
  bone: string;
  from: Hold;
  to: Hold;
  /** Slides along itself with the back wheel, repeating every so many metres: a chain. Negative for the lower run. */
  pitch?: number;
}

/** Bodywork that works loose, dangles and leaves. */
export interface PiecePlan {
  bone: string;
  on: string;
  zone: DamageZone;
  /** How much of the zone's running total also wears on its fixings. */
  share: number;
  /** Totaled-% points before it works loose, and before it goes. */
  loose: number;
  gone: number;
  pivot: V3;
  axis: V3;
  /** Radians it droops once loose; it may swing to about twice that. */
  sag: number;
}

export interface WheelPlan {
  bone: string;
  /** Which of the four physics wheels it stands for. */
  from: readonly number[];
  hub: V3;
  radius: number;
  width: number;
  /** What holds it: the fork, the swingarm, or arms of its own that follow the hub exactly. */
  by: 'fork' | 'swing' | 'free';
}

export interface HandPlan {
  /** Middle of the grip, and the way along it from the middle of the bars. */
  at: V3;
  out: V3;
}

export interface CarryPlan {
  /** Where the fist is held, and which way its palm and fingers point. */
  at: V3;
  palm: V3;
  fingers: V3;
  /** Kept upright in the world while the machine leans. */
  isLevel: boolean;
}

export interface FootPlan {
  /** Where the ball of the foot rests, and on what. */
  at: V3;
  on: string;
  /** Radians, toes down. */
  pitch: number;
  /** Radians, toes out. */
  yaw: number;
}

export interface SeatPlan {
  /** Middle of the pelvis at a steady pace. */
  hips: V3;
  /** Forward lean of the back, radians, at a steady pace and flat out. */
  lean: number;
  tuck: number;
  /** How the hips move when tucked, and when standing. */
  tuckShift: V3;
  standShift: V3;
  standLean: number;
  /** Side-saddle turn of the hips, radians, for somebody standing on a plank. */
  turn: number;
  hands: readonly [left: HandPlan, right: HandPlan];
  /** What the left hand does when it is full. The bars get it back when things go wrong. */
  carry: CarryPlan | null;
  feet: readonly [left: FootPlan, right: FootPlan];
  /** Where knees point: out to the side, and up. */
  knees: readonly [out: number, up: number];
  elbows: readonly [out: number, up: number];
  /** Metres the hips move into a corner per radian of lean; negative leaves the rider upright over it. */
  hang: number;
  /** How far the inside knee comes out in a corner, 0..1. */
  knee: number;
  /** Share of time in the air spent standing. */
  stands: number;
}

export interface Machine {
  id: RideModelId;
  spec: RideSpec;
  /** Height of the chassis origin above the ground when standing at stock ride height. */
  lift: number;
  skin: SkinData;
  bones: ReadonlyMap<string, number>;
  /** Vertices of each bone's own part, as [first, end). */
  ranges: ReadonlyMap<string, readonly [number, number]>;
  steering: { pivot: V3; axis: V3 };
  bars: V3;
  swing: V3;
  wheels: readonly WheelPlan[];
  links: readonly LinkPlan[];
  pieces: readonly PiecePlan[];
  /** Pedals that turn. */
  crank: V3 | null;
  seat: SeatPlan;
  eye: { at: V3; pitch: number; fov: number };
  hood: { at: V3; pitch: number; fov: number };
  outlets: readonly V3[];
  engine: V3;
  /** Drawn in garage heights. */
  livery: Livery;
  chips: readonly number[];
  dials: DialPlan;
}

type Plans = Omit<Machine, 'id' | 'spec' | 'lift' | 'skin' | 'bones' | 'ranges' | 'links' | 'pieces'>;

/** Collects a machine's parts under the bones that move them. */
export class MachineKit {
  readonly spec: RideSpec;
  private readonly parts = new Map<string, PartBuilder>();
  private readonly links: LinkPlan[] = [];
  private readonly pieces: PiecePlan[] = [];

  constructor(id: RideModelId) {
    this.spec = RIDE_CATALOG[id];
    for (const bone of ['chassis', 'steer', 'bars', 'slider', 'swing']) this.on(bone);
  }

  on(bone: string): PartBuilder {
    let b = this.parts.get(bone);
    if (!b) this.parts.set(bone, (b = new PartBuilder()));
    return b;
  }

  piece(plan: PiecePlan): PartBuilder {
    this.pieces.push(plan);
    return this.on(plan.bone);
  }

  link(plan: LinkPlan): PartBuilder {
    this.links.push(plan);
    return this.on(plan.bone);
  }

  finish(plans: Plans): Machine {
    const { spec } = this;
    const lift = spec.halfExtents.y + spec.stock.rideHeight;
    const low = (p: V3): V3 => [p[0], p[1] - lift, p[2]];
    const lowHold = (h: Hold): Hold => ({ on: h.on, at: low(h.at) });
    const bones = new Map<string, number>();
    const ranges = new Map<string, readonly [number, number]>();
    let first = 0;
    const parts = [...this.parts].map(([bone, builder], i) => {
      const data = builder.build();
      for (let k = 1; k < data.position.length; k += 3) data.position[k] = data.position[k]! - lift;
      bones.set(bone, i);
      ranges.set(bone, [first, first + data.position.length / 3]);
      first += data.position.length / 3;
      return { data, bone: i };
    });
    const { seat } = plans;
    const hand = (h: HandPlan): HandPlan => ({ at: low(h.at), out: h.out });
    return {
      ...plans,
      id: spec.modelId,
      spec,
      skin: joinParts(parts),
      bones,
      ranges,
      steering: { pivot: low(plans.steering.pivot), axis: plans.steering.axis },
      bars: low(plans.bars),
      swing: low(plans.swing),
      wheels: plans.wheels.map((w) => ({ ...w, hub: low(w.hub) })),
      links: this.links.map((l) => ({ ...l, from: lowHold(l.from), to: lowHold(l.to) })),
      pieces: this.pieces.map((p) => ({ ...p, pivot: low(p.pivot) })),
      crank: plans.crank && low(plans.crank),
      seat: {
        ...seat,
        hips: low(seat.hips),
        hands: [hand(seat.hands[0]), hand(seat.hands[1])],
        carry: seat.carry && { ...seat.carry, at: low(seat.carry.at) },
        feet: [{ ...seat.feet[0], at: low(seat.feet[0].at) }, { ...seat.feet[1], at: low(seat.feet[1].at) }],
      },
      eye: { ...plans.eye, at: low(plans.eye.at) },
      hood: { ...plans.hood, at: low(plans.hood.at) },
      outlets: plans.outlets.map(low),
      engine: low(plans.engine),
      lift,
      dials: { ...plans.dials, at: low(plans.dials.at) },
    };
  }
}

/** The same foot or hand on the other side. */
export const mirrorFoot = (f: FootPlan): FootPlan => ({ ...f, at: [-f.at[0], f.at[1], f.at[2]], yaw: f.yaw });
export const mirrorHand = (h: HandPlan): HandPlan => ({ at: [-h.at[0], h.at[1], h.at[2]], out: [-h.out[0], h.out[1], h.out[2]] });
