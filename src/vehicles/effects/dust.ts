import type { SurfaceKind } from '../../shared/contract.ts';

type Dust = Readonly<Record<SurfaceKind, readonly [number, number, number]>>;

/** What each surface throws up, linear RGB. */
const DRY: Dust = {
  asphalt: [0.42, 0.42, 0.43],
  ramp: [0.62, 0.62, 0.63],
  bump: [0.56, 0.53, 0.45],
  grass: [0.42, 0.34, 0.2],
  rock: [0.52, 0.41, 0.29],
  concrete: [0.6, 0.58, 0.53],
  metal: [0.42, 0.42, 0.43],
  prop: [0.52, 0.42, 0.29],
};

const POWDER = [0.84, 0.89, 0.98] as const;

/** In winter it is all under snow, and the columns are ice. */
const SNOWY: Dust = { ...DRY, asphalt: POWDER, ramp: POWDER, bump: POWDER, grass: POWDER, rock: POWDER, concrete: [0.66, 0.84, 0.95] };

/** Off a spinning tire on a hard road: rubber smoke, or powder. */
const TIRE_SMOKE = [0.73, 0.73, 0.76] as const;

export const dustOf = (surface: SurfaceKind, isSnowy: boolean): readonly [number, number, number] => (isSnowy ? SNOWY : DRY)[surface];
export const tireSmoke = (isSnowy: boolean): readonly [number, number, number] => (isSnowy ? POWDER : TIRE_SMOKE);
