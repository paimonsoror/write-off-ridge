import type { CarBlueprint } from '../../vehicles/cars/blueprint.ts';
import type { PartName } from '../../vehicles/mesh/kit.ts';
import { PartBuilder } from '../../vehicles/mesh/part-builder.ts';
import type { PartData } from '../../vehicles/mesh/part-builder.ts';
import type { VehicleConfig } from '../../shared/contract.ts';
import { restHubY, specOf } from '../../shared/vehicle-catalog.ts';
import { findMod, MODS } from '../catalog.ts';
import { resolveVehicle } from '../resolve.ts';
import type { FittedPart, ResolvedVehicle } from '../types.ts';
import { ducktail, picnicTable, trackWing } from './aero.ts';
import { benchFor, boxOf } from './bench.ts';
import type { Bench, Box } from './bench.ts';
import { bullBar, diffuser, flare, rockSlider, skidPlate, skirt, splitter } from './body-kits.ts';
import { muffler, sidePipe, sportPipes, stackPipe, straightPipe } from './exhausts.ts';
import { nitrousBottles } from './nitrous-bottles.ts';
import { coilStrut, dropFrame, movedAnchors } from './suspension.ts';
import { modWheel, stretchedWheel } from './wheels.ts';

/** Meshes for one loadout, all in chassis space. Anything null is the car's own. */
export interface ModVisuals {
  /** One mesh per fitted part, by part id. */
  parts: ReadonlyMap<string, PartData>;
  wheel: PartData | null;
  strut: PartData | null;
  /** Fixed ironwork under a lifted body. Never comes off. */
  frame: PartData | null;
  suspension: CarBlueprint['suspension'];
  /** Factory parts that make way for the mods. */
  hides: readonly PartName[];
  /** False when a fitted exhaust replaces the factory tailpipes. */
  hasPipes: boolean;
}

type Maker = (b: PartBuilder, k: Bench, box: Box) => void;

const MAKERS: Readonly<Record<string, Maker>> = {
  ducktail,
  track_wing: trackWing,
  picnic_table: picnicTable,
  front_splitter: splitter,
  side_skirt: skirt,
  rear_diffuser: diffuser,
  fender_front: (b, k, box) => flare(b, k, box, true),
  fender_rear: (b, k, box) => flare(b, k, box, false),
  bull_bar: bullBar,
  skid_plate: skidPlate,
  rock_slider: rockSlider,
  muffler,
  sport_tips: sportPipes,
  straight_pipe: straightPipe,
  side_pipe: (b, k, box) => sidePipe(b, k, box, findMod('body', k.vehicle.base.mods?.body)?.body ?? null),
  stack: stackPipe,
  nitrous_bottle: (b, k) => {
    const style = findMod('nitrous', k.vehicle.base.mods?.nitrous)?.nitrous.style;
    if (style) nitrousBottles(b, k, style);
  },
};

/** Finished meshes per car, so trying a part on again in the garage costs nothing. */
const shelves = new WeakMap<CarBlueprint, Map<string, PartData>>();
const SHELF_SIZE = 160;

function shelfOf(bp: CarBlueprint): Map<string, PartData> {
  let shelf = shelves.get(bp);
  if (!shelf) shelves.set(bp, (shelf = new Map()));
  return shelf;
}

function put(shelf: Map<string, PartData>, key: string, data: PartData): PartData {
  shelf.set(key, data);
  // Oldest out first; only a long session with the ride height slider gets this far.
  if (shelf.size > SHELF_SIZE) shelf.delete(shelf.keys().next().value!);
  return data;
}

const take = (shelf: Map<string, PartData>, key: string, make: () => PartData): PartData => shelf.get(key) ?? put(shelf, key, make());

/** Everything a part's shape depends on: its box, and the other mods it is built around. */
function keyOf(part: FittedPart, { base }: ResolvedVehicle): string {
  const { position: p, halfExtents: h } = part;
  const { body, nitrous } = base.mods ?? {};
  return [part.id, body, nitrous, ...[p.x, p.y, p.z, h.x, h.y, h.z].map((v) => (v * 1000).toFixed(0))].join();
}

function makePart(shelf: Map<string, PartData>, k: Bench, part: FittedPart): PartData {
  const key = keyOf(part, k.vehicle);
  const made = shelf.get(key);
  if (made) return made;
  const b = new PartBuilder();
  const side = part.id.slice(-2);
  if (side !== '_r' && side !== '_l') {
    MAKERS[part.id]!(b, k, boxOf(part));
    return put(shelf, key, b.build());
  }
  // Pairs are modelled on the right and made together.
  const name = part.id.slice(0, -2);
  const right = side === '_r' ? part : k.vehicle.parts.find((p) => p.id === `${name}_r`)!;
  const left = side === '_l' ? part : k.vehicle.parts.find((p) => p.id === `${name}_l`)!;
  const mirror = new PartBuilder();
  b.mirrored(() => MAKERS[name]!(b, k, boxOf(right)), mirror);
  put(shelf, keyOf(right, k.vehicle), b.build());
  put(shelf, keyOf(left, k.vehicle), mirror.build());
  return shelf.get(key)!;
}

function makeWheel(shelf: Map<string, PartData>, { spec, base }: ResolvedVehicle, stock: PartData): PartData | null {
  const was = specOf(base.modelId);
  const size = { radius: spec.wheelRadius, width: spec.wheelWidth };
  const from = { radius: was.wheelRadius, width: was.wheelWidth };
  const style = findMod('tires', base.mods?.tires)?.tire.style;
  if (!style && size.radius === from.radius && size.width === from.width) return null;
  return take(shelf, `wheel,${style},${size.radius.toFixed(4)},${size.width.toFixed(4)}`, () =>
    style ? modWheel(style, size, stock, from) : stretchedWheel(stock, size, from),
  );
}

const COILS: Readonly<Record<string, readonly [color: number, turns: number]>> = {
  slammed: [0x1f63d6, 5],
  lift: [0xe2382c, 10],
  stilts: [0xf2b51d, 12],
};

function fixtureOf(bp: CarBlueprint, { id }: FittedPart): PartData {
  const data = bp.fixtures?.[id];
  if (!data) throw new Error(`No mesh for fixture ${id}`);
  return data;
}

export function buildModVisuals(vehicle: ResolvedVehicle, bp: CarBlueprint): ModVisuals {
  const { spec, base, config } = vehicle;
  const mods = base.mods ?? {};
  if (Object.keys(mods).length === 0) {
    return { parts: new Map(vehicle.parts.map((part) => [part.id, fixtureOf(bp, part)])), wheel: null, strut: null, frame: null, suspension: bp.suspension, hides: [], hasPipes: true };
  }
  const shelf = shelfOf(bp);
  const k = benchFor(vehicle, bp);
  const hubDrop = restHubY(specOf(base.modelId), base.rideHeight) - restHubY(spec, config.rideHeight);
  const suspension = movedAnchors(k, bp.suspension, hubDrop);
  const coil = COILS[mods.suspension ?? ''];
  return {
    parts: new Map(vehicle.parts.map((part) => [part.id, part.slot === 'fixture' ? fixtureOf(bp, part) : makePart(shelf, k, part)])),
    wheel: makeWheel(shelf, vehicle, bp.wheel),
    strut: coil ? take(shelf, `strut,${mods.suspension}`, () => coilStrut(...coil)) : null,
    frame: hubDrop >= 0.1 ? take(shelf, `frame,${suspension.armY.toFixed(3)}`, () => dropFrame(k, suspension)) : null,
    suspension,
    hides: mods.aero ? ['spoiler'] : [],
    hasPipes: !mods.exhaust,
  };
}

/**
 * Makes, one piece per step, whatever one more click in the garage could ask for. Run it in idle
 * moments and changing parts never has to wait for the workshop.
 */
export function* stockUp(config: VehicleConfig, bp: CarBlueprint): Generator<void> {
  const shelf = shelfOf(bp);
  for (const mod of MODS) {
    const vehicle = resolveVehicle({ ...config, mods: { ...config.mods, [mod.slot]: mod.id } });
    const k = benchFor(vehicle, bp);
    yield;
    for (const part of vehicle.parts) {
      if (part.slot === 'fixture' || shelf.has(keyOf(part, vehicle))) continue;
      makePart(shelf, k, part);
      yield;
    }
    if (mod.slot === 'tires' || mod.slot === 'suspension') {
      buildModVisuals(vehicle, bp);
      yield;
    }
  }
}
