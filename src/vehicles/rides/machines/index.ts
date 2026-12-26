import type { RideModelId } from '../../../shared/contract.ts';
import type { Machine } from './machine.ts';
import { buildDirtBike } from './dirt-bike.ts';
import { buildKickScooter } from './kick-scooter.ts';
import { buildMoped } from './moped.ts';
import { buildQuad } from './quad.ts';
import { buildSportBike } from './sport-bike.ts';
import { buildTricycle } from './tricycle.ts';

const BUILD: Record<RideModelId, () => Machine> = {
  sport_bike: buildSportBike,
  dirt_bike: buildDirtBike,
  quad: buildQuad,
  moped: buildMoped,
  kick_scooter: buildKickScooter,
  tricycle: buildTricycle,
};

const built = new Map<RideModelId, Machine>();

/** Built once each and shared; views copy what they bend. */
export function machineFor(id: RideModelId): Machine {
  let m = built.get(id);
  if (!m) built.set(id, (m = BUILD[id]()));
  return m;
}
