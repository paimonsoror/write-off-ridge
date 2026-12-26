/** Node-safe side of the mods: no three, no DOM. Meshes live in ./visual. */
export { findMod, MODS, modsFor, SLOT_LABELS } from './catalog.ts';
export { resolveAtHeight, resolveVehicle, runningLoads, sanitizeMods } from './resolve.ts';
export { RIDE_SOUNDS } from './engine-sounds.ts';
export { BreakOff } from './break-off.ts';
export type { CastSegment, PartStrike } from './break-off.ts';
export { blastFrom, BOOST, boostPitch, NitrousSystem, VOLATILE_GAS } from './nitrous.ts';
export type { FittedPart, ModSpec, Outlet, ResolvedVehicle, RunningLoads } from './types.ts';
