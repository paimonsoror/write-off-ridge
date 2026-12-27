import type { StageSpec, SurfaceKind, Vec3 } from '../shared/contract.ts';
import type { Profile, ProfilePoint } from './profile.ts';
import type { PropKind } from './prop-shapes.ts';

/** What a patch of ground looks like, and through SKIN_SURFACE how it drives. */
export type Skin = 'tarmac' | 'concrete' | 'grass' | 'sand' | 'dirt' | 'rock' | 'cliff';

export const SKIN_SURFACE: Readonly<Record<Skin, SurfaceKind>> = {
  tarmac: 'asphalt',
  concrete: 'asphalt',
  grass: 'grass',
  sand: 'grass',
  dirt: 'grass',
  rock: 'rock',
  cliff: 'rock',
};

export type SettingId = 'car_park' | 'harbour' | 'beach' | 'quarry' | 'gorge' | 'depot' | 'caravans' | 'railway';

/** One corner of the ground's cross-section, counted outward from the edge of the driving strip. */
export interface SidePoint {
  out: number;
  /** Height above the strip. */
  up: number;
  /** Skin of the ground between the previous corner and this one. */
  skin: Skin;
  /** Random height added per row, metres. */
  rough?: number;
  /** Scenery only: nothing can get here. */
  isFar?: boolean;
}

/** Ground cross-section at a distance; blended linearly to the next one. All need the same corner counts. */
export interface Section {
  s: number;
  left: readonly SidePoint[];
  right: readonly SidePoint[];
}

/** A raised roadway: the in-run, or the far half of a bridge. */
export interface Deck {
  line: Profile;
  half: number;
  /** Side rails between these distances. */
  railFrom: number;
  railTo: number;
  /** Depth of the solid slab at its near end, or 0 when nothing can run into it. */
  slab: number;
}

export interface PropPlan {
  kind: PropKind;
  s: number;
  lateral: number;
  /** Height of its underside above the ground. */
  lift: number;
  yaw: number;
}

export type SolidKind = 'wagon' | 'tanker' | 'flatbed' | 'pier' | 'garage';

/** Something that does not move. Boxes, standing upright on the ground. */
export interface SolidPlan {
  kind: SolidKind;
  s: number;
  lateral: number;
  /** Height of its underside above the ground. */
  lift: number;
  half: Vec3;
  surface: SurfaceKind;
}

export interface StagePlan {
  spec: StageSpec;
  setting: SettingId;
  inRun: Deck;
  lip: ProfilePoint;
  /** Where the car should come down when it isn't the ground itself. */
  landingDeck: Deck | null;
  ground: Profile;
  /** Half width of the level strip down the middle of the ground. */
  stripHalf: number;
  stripSkin(s: number): Skin;
  sections: readonly Section[];
  /** Far edge of each target, in order. */
  targets: readonly number[];
  /** Near edge of the first one. */
  targetsFrom: number;
  props: readonly PropPlan[];
  solids: readonly SolidPlan[];
  landing: number;
  runOut: number;
  /** Crossing this right way up is a survived stage. */
  end: number;
  seaLevel: number;
}
