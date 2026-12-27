import type { ColliderSpec, Vec3 } from '../shared/contract.ts';
import { yawRotation } from './centerline.ts';
import type { Centerline } from './centerline.ts';

/** A suspension bridge along an open stretch of road. Distances along the course; colours are sRGB hex. */
export interface BridgeSpec {
  /** A bus stop on the far side, with people at it. */
  queueAt?: number;
  /** Where the crew stand: giants in the sea, one leg on either side of the road, holding the cables up. */
  readonly towers: readonly number[];
  /** Where a rope has let go: distance, and 1 for the right side or -1 for the left. */
  readonly snapped?: readonly (readonly [number, number])[];
  /** Where the main cables come down to the deck, before the first tower and after the last. */
  readonly anchors: readonly [number, number];
  /** Middle of the toll plaza. */
  readonly tollAt?: number;
  readonly paint: BridgePaint;
}

export interface BridgePaint {
  /** The crew's jerseys: broad stripes of these two. */
  readonly jersey: number;
  readonly stripe: number;
  readonly skin: number;
  /** Hats, boots and mittens. */
  readonly oilskin: number;
  readonly beard: number;
  readonly cable: number;
  readonly girder: number;
  readonly truss: number;
  readonly concrete: number;
  readonly pier: number;
  readonly rust: number;
  readonly lamp: number;
}

/** Heights are above the road on the centreline, laterals from it. */
export const TOWER = { lateral: 12.9, top: 55, halfWidth: 1.6 } as const;
/** The belt they all hold on to, across the road. Out of reach of anything that has kept its wits. */
export const BELT = { bottom: 17.5, top: 20 } as const;
/** Shoulders, and a head between the raised arms, looking up the course. `ahead` is metres down the course. */
export const HEAD = {
  shoulders: [29.5, 32.4],
  up: 41,
  half: [8.6, 8.4, 6.6],
  eye: { lateral: 3.5, up: 42.4, ahead: -5.4, radius: 3.2 },
} as const;
export const TOLL = {
  halfLength: 13,
  /** The two islands: middle and half width, with a booth on each. */
  islands: [-2.8, 2.8],
  islandHalf: 0.84,
  booth: { halfWidth: 0.6, halfLength: 1.7, height: 2.7 },
  roof: { bottom: 6.3, top: 7.3, halfWidth: 11.4, halfLength: 6 },
} as const;

/** A point beside the road that ignores its banking: `up` metres over the centreline. */
export function besideRoad(line: Centerline, s: number, lateral: number, up: number): Vec3 {
  const { position } = line.frame(s);
  const h = line.heading(s);
  return { x: position.x + Math.cos(h) * lateral, y: position.y + up, z: position.z + Math.sin(h) * lateral };
}

/** What a car can hit, besides the deck and its rails. */
export function bridgeColliders(line: Centerline, { towers, tollAt }: BridgeSpec): ColliderSpec[] {
  const out: ColliderSpec[] = [];
  const box = (s: number, lateral: number, bottom: number, top: number, halfWidth: number, halfLength: number, surface: 'metal' | 'concrete'): void => {
    out.push({
      shape: { type: 'box', halfExtents: { x: halfWidth, y: (top - bottom) / 2, z: halfLength } },
      position: besideRoad(line, s, lateral, (top + bottom) / 2),
      rotation: yawRotation(-line.heading(s)),
      surface,
      friction: surface === 'metal' ? 0.35 : 0.65,
      restitution: surface === 'metal' ? 0.1 : 0,
    });
  };
  for (const s of towers) {
    for (const side of [-1, 1]) box(s, side * TOWER.lateral, -10, TOWER.top, TOWER.halfWidth * 0.92, TOWER.halfWidth * 0.92, 'metal');
    box(s, 0, BELT.bottom, BELT.top, TOWER.lateral, 1.1, 'metal');
  }
  if (tollAt !== undefined) {
    const { islands, booth, roof } = TOLL;
    for (const lateral of islands) box(tollAt, lateral, 0, booth.height, booth.halfWidth, booth.halfLength, 'metal');
    box(tollAt, 0, roof.bottom, roof.top, roof.halfWidth, roof.halfLength, 'metal');
  }
  return out;
}
