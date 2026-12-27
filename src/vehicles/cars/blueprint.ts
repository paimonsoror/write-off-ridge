import type { LoadDef } from '../effects/load.ts';
import type { Bend } from '../damage/dents.ts';
import type { Livery } from '../materials.ts';
import type { CabinFrame } from '../mesh/cabin.ts';
import type { V3 } from '../mesh/geo.ts';
import { PART_NAMES } from '../mesh/kit.ts';
import type { CarKit, PartName } from '../mesh/kit.ts';
import type { PartData } from '../mesh/part-builder.ts';

/** Everything the view needs to stand a car up: geometry, hinges and effect anchors. */
export interface CarBlueprint {
  parts: Partial<Record<PartName, PartData>>;
  glassFixed: PartData | null;
  glassDoorR: PartData | null;
  glassDoorL: PartData | null;
  /** Right half of the cabin seen from inside, for the detailed interior to fit against. */
  frame: CabinFrame;
  wheel: PartData;
  strut: PartData;
  livery: Livery;
  /** Hinge lines: bonnet (rear edge, unless front-hinged), boot (front edge), right door (front edge). */
  hinge: { hood: V3; trunk: V3; doorR: V3 };
  /** The tailgate is a door hung on its right-hand edge. */
  gateSwings?: boolean;
  hoodOpensForward?: boolean;
  /** Smoke and fire come from here. */
  engine: V3;
  exhausts: V3[];
  /** Upper spring mount and inner arm pivot for the right-hand side. */
  suspension: { mountX: number; mountY: number; armX: number; armY: number; springRadius: number };
  /** Paint colours for flying chips, sRGB. */
  chipColors: number[];
  /** Meshes for the vehicle's fixtures, by part id, and which of them ride on a moving panel. */
  fixtures?: Readonly<Record<string, PartData>>;
  fixtureOn?: Readonly<Record<string, PartName>>;
  /** What falls out, and of where. */
  loads?: readonly LoadDef[];
  /** The body gives way in the middle, a little more with every so many points of solid hits. */
  fold?: Bend & { drop: number; points: number };
  /** Every wheel drawn, for vehicles with twin tyres or a second axle. Missing means one for each of the four. */
  wheelSet?: readonly WheelPlace[];
}

/** Copies wheel `of` of the four that physics has, `dx` further in and `dz` further back. */
export interface WheelPlace {
  of: 0 | 1 | 2 | 3;
  dx: number;
  dz: number;
}

const SINGLES: readonly WheelPlace[] = ([0, 1, 2, 3] as const).map((of) => ({ of, dx: 0, dz: 0 }));

export const wheelsOf = (bp: CarBlueprint): readonly WheelPlace[] => bp.wheelSet ?? SINGLES;

export function bakeParts(kit: CarKit): Pick<CarBlueprint, 'parts' | 'glassFixed' | 'glassDoorR' | 'glassDoorL' | 'frame' | 'fixtures'> {
  const parts: Partial<Record<PartName, PartData>> = {};
  for (const name of PART_NAMES) if (!kit.parts[name].isEmpty) parts[name] = kit.parts[name].build();
  const glass = (b: CarKit['glassFixed']): PartData | null => (b.isEmpty ? null : b.build());
  return {
    parts,
    glassFixed: glass(kit.glassFixed),
    glassDoorR: glass(kit.glassDoorR),
    glassDoorL: glass(kit.glassDoorL),
    frame: kit.frame!,
    fixtures: Object.fromEntries(Object.entries(kit.fixtures).map(([id, b]) => [id, b.build()])),
  };
}
