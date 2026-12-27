import { DAMAGE_ZONES, MOD_SLOTS } from '../shared/contract.ts';
import type { DamageZone, EngineSound, ModLoadout, ModSlot, Vec3, VehicleConfig } from '../shared/contract.ts';
import { isRide, isRoller, restHubY, specOf } from '../shared/vehicle-catalog.ts';
import type { VehicleSpec } from '../shared/vehicle-catalog.ts';
import { BODY_FIT } from './body-fit.ts';
import type { BodyFit } from './body-fit.ts';
import { findMod } from './catalog.ts';
import { ENGINE_SOUNDS, openSound, reshapeSound, RIDE_SOUNDS, ROLLER_SOUNDS } from './engine-sounds.ts';
import { exhaustOutlets, fitParts, FLARE_DEPTH } from './parts.ts';
import type { PartChoice } from './parts.ts';
import { fixturesFor } from './fixtures.ts';
import type { FittedPart, ResolvedVehicle, RunningLoads, SuspensionEffect, TireEffect } from './types.ts';

/** Least ground clearance any combination can end up with, metres. */
export const MIN_RIDE_HEIGHT = 0.07;
/** Share of the car (axles, hubs, brakes) that stays down at wheel height when the body is lifted. */
const AXLE_SHARE = 0.1;
/** Rim and tread mass sits near the outside, so a spinning wheel resists almost like a hoop. */
const SPIN_SHARE = 0.75;
const WIDEBODY_TRACK = 0.13;
const WIDEBODY_TIRE = 1.12;

const SAME = { asphalt: 1, ramp: 1, bump: 1, grass: 1, rock: 1, concrete: 1, metal: 1, prop: 1 } as const;

/** Keep only mods that exist, in their own slot. Safe on anything a browser may have saved. */
export function sanitizeMods(input: unknown): ModLoadout {
  const out: ModLoadout = {};
  if (typeof input !== 'object' || input === null) return out;
  for (const slot of MOD_SLOTS) {
    if (!Object.hasOwn(input, slot)) continue;
    const mod = findMod(slot, (input as Record<ModSlot, unknown>)[slot]);
    if (mod) out[slot] = mod.id;
  }
  return out;
}

/** Weight of a complete wheel of ordinary build, kg. */
const wheelKg = (radius: number, width: number): number => 620 * radius * radius * width;

interface Stance {
  radius: number;
  width: number;
  track: number;
  rideHeight: number;
}

/** Wheel size, track and ride height that fit together on this body. */
function stanceFor(
  spec: VehicleSpec,
  fit: BodyFit,
  slider: number,
  tire: TireEffect | null,
  suspension: SuspensionEffect | null,
  isWide: boolean,
): Stance {
  const isBalloon = tire?.style === 'balloon';
  const isSlammed = suspension !== null && suspension.rideScale < 1;
  const radius = (spec.wheelRadius * (tire?.radiusScale ?? 1) + (tire?.radiusAdd ?? 0)) * (suspension?.tireScale ?? 1);
  const width = spec.wheelWidth * (tire?.widthScale ?? 1) * (isWide ? WIDEBODY_TIRE : 1);

  // Extra width goes outward, so the inner sidewall stays clear of the springs.
  let track = spec.trackWidth + Math.max(0, width - spec.wheelWidth) + (suspension?.track ?? 0) + (isWide ? WIDEBODY_TRACK : 0);
  const flare = isWide ? FLARE_DEPTH : 0;
  if (isBalloon) track = Math.max(track, 2 * (Math.max(fit.front.x, fit.rear.x) + flare + 0.03) + width);
  else if (isSlammed) track = Math.min(track, 2 * (Math.min(fit.front.x, fit.rear.x) + flare - 0.012) - width);

  // The hub stays where it is on the body while the tyre grows downward.
  const growth = (radius - spec.wheelRadius) * (isBalloon ? 1.2 : 1);
  let rideHeight = slider * (suspension?.rideScale ?? 1) + (suspension?.lift ?? 0) + growth;
  if (tire || suspension) {
    // Tyres outside the body clear everything. Slammed ones may tuck up under the wing but not through it.
    const clearance = 2 * radius - spec.halfExtents.y;
    const { front, rear } = fit;
    if (!isBalloon && isSlammed) rideHeight = Math.max(rideHeight, clearance - Math.min(front.top, rear.top) + 0.02);
    else if (!isBalloon && growth > 0) {
      rideHeight = Math.max(rideHeight, clearance - Math.min(front.y + front.r, rear.y + rear.r) + 0.012);
    }
    rideHeight = Math.max(rideHeight, MIN_RIDE_HEIGHT);
  }
  return { radius, width, track, rideHeight };
}

/** Nothing bolts on to a bike or a wheel, so it is exactly what the sliders say. */
function resolveRide(config: VehicleConfig, sound: EngineSound): ResolvedVehicle {
  const base: VehicleConfig = { ...config };
  delete base.mods;
  const spec = { ...specOf(config.modelId) };
  return {
    base,
    config: { ...base },
    spec,
    bare: { massKg: config.massKg, centerOfMass: { ...spec.centerOfMass } },
    tires: { grip: SAME, slipAngle: 1, rolling: 1, softDrag: 1, gearing: 1, extraWheelKg: 0, spinMassKg: 0 },
    camber: 0,
    rollSupport: 1,
    parts: [],
    sound: { ...sound },
    soundOpen: { ...sound },
    outlets: [],
    outletsOpen: [],
    nitrous: null,
    purge: null,
  };
}

/**
 * The vehicle as built: sliders plus mods. Pure. With no mods every number comes straight from the
 * catalogue and the config. `config` should already be inside the slider limits.
 */
export function resolveVehicle(config: VehicleConfig): ResolvedVehicle {
  const { modelId } = config;
  if (isRide(modelId)) return resolveRide(config, RIDE_SOUNDS[modelId]);
  if (isRoller(modelId)) return resolveRide(config, ROLLER_SOUNDS[modelId]);
  const stock = specOf(modelId);
  const fit = BODY_FIT[modelId];
  const mods = sanitizeMods(config.mods);
  const base: VehicleConfig = { ...config };
  if (config.mods) base.mods = mods;

  const tire = findMod('tires', mods.tires)?.tire ?? null;
  const suspension = findMod('suspension', mods.suspension)?.suspension ?? null;
  const exhaust = findMod('exhaust', mods.exhaust)?.exhaust ?? null;
  const nitrous = findMod('nitrous', mods.nitrous)?.nitrous ?? null;
  const choice: PartChoice = {
    aero: findMod('aero', mods.aero)?.aero ?? null,
    body: findMod('body', mods.body)?.body ?? null,
    exhaust: exhaust?.style ?? null,
    nitrous,
  };

  const stance = stanceFor(stock, fit, config.rideHeight, tire, suspension, choice.body === 'wide');
  const spec: VehicleSpec = {
    ...stock,
    wheelRadius: stance.radius,
    wheelWidth: stance.width,
    trackWidth: stance.track,
    enginePowerKw: stock.enginePowerKw * (exhaust?.power ?? 1),
  };
  // The factory weight includes what the vehicle came with, whether or not it is still on.
  const fixtures = fixturesFor(modelId, mods);
  const parts = [...fitParts(choice, spec, stance.rideHeight, fit), ...fixtures.fitted];

  const extraWheelKg = wheelKg(stance.radius, stance.width) * (tire?.density ?? 1) - wheelKg(stock.wheelRadius, stock.wheelWidth);
  const hubY = restHubY(spec, stance.rideHeight);
  const hubMoved = hubY - restHubY(stock, config.rideHeight);
  const own = without({ massKg: config.massKg, centerOfMass: stock.centerOfMass }, fixtures.all);
  const bare = {
    massKg: own.massKg + 4 * extraWheelKg + (suspension?.massKg ?? 0),
    centerOfMass: blend(
      { ...own.centerOfMass, y: own.centerOfMass.y + AXLE_SHARE * hubMoved },
      own.massKg,
      [{ massKg: 4 * extraWheelKg + (suspension?.massKg ?? 0), position: { x: 0, y: hubY, z: 0 } }],
    ),
  };
  const total = addParts(bare, parts, 0);
  // Taking the fixtures off and putting them back again must not leave a rounding error behind.
  const isStock = Object.keys(mods).length === 0;
  spec.centerOfMass = isStock ? { ...stock.centerOfMass } : total.centerOfMass;

  const sound = exhaust ? reshapeSound(ENGINE_SOUNDS[modelId], exhaust.sound) : { ...ENGINE_SOUNDS[modelId] };
  return {
    base,
    config: {
      ...base,
      massKg: isStock ? config.massKg : total.massKg,
      suspensionStiffness: config.suspensionStiffness * (tire?.stiffness ?? 1) * (suspension?.stiffness ?? 1),
      suspensionDamping: config.suspensionDamping * (tire?.damping ?? 1) * (suspension?.damping ?? 1),
      rideHeight: stance.rideHeight,
      downforce: config.downforce + total.downforce,
    },
    spec,
    bare,
    tires: {
      grip: tire?.grip ?? SAME,
      slipAngle: tire?.slipAngle ?? 1,
      rolling: tire?.rolling ?? 1,
      softDrag: tire?.softDrag ?? 1,
      gearing: stance.radius / stock.wheelRadius,
      extraWheelKg,
      spinMassKg: 4 * SPIN_SHARE * extraWheelKg,
    },
    camber: suspension?.camber ?? 0,
    rollSupport: suspension?.rollSupport ?? 1,
    parts,
    sound,
    soundOpen: openSound(sound),
    outlets: exhaustOutlets(choice, fit),
    outletsOpen: exhaustOutlets({ ...choice, exhaust: null }, fit),
    nitrous: nitrous && {
      seconds: nitrous.seconds,
      thrust: nitrous.thrust,
      ruptureSpeed: nitrous.ruptureSpeed,
      blastSpeed: nitrous.blastSpeed,
    },
    purge: nitrous && {
      position: { x: fit.purge[0], y: fit.purge[1], z: fit.purge[2] },
      direction: { x: 0.45, y: 0.89, z: 0.08 },
    },
  };
}

/** The same car standing at a given finished ride height, mods included, instead of a slider setting. */
export function resolveAtHeight(config: VehicleConfig, rideHeight: number): ResolvedVehicle {
  const at = (slider: number): ResolvedVehicle => resolveVehicle({ ...config, rideHeight: slider });
  // Finished height never falls as the slider goes up, so close in on it.
  let lo = 0;
  let hi = 2;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (at(mid).config.rideHeight < rideHeight) lo = mid;
    else hi = mid;
  }
  return at(hi);
}

/** Totals for the parts still attached. Bit i of `lostMask` set means `parts[i]` is gone. */
export function runningLoads(vehicle: ResolvedVehicle, lostMask: number): RunningLoads {
  return addParts(vehicle.bare, vehicle.parts, lostMask);
}

function addParts(bare: ResolvedVehicle['bare'], parts: readonly FittedPart[], lostMask: number): RunningLoads {
  const on = parts.filter((_, i) => (lostMask & (1 << i)) === 0);
  const centerOfMass = blend(bare.centerOfMass, bare.massKg, on);
  const armor = Object.fromEntries(DAMAGE_ZONES.map((zone) => [zone, 1])) as Record<DamageZone, number>;
  let downforce = 0;
  let moment = 0;
  let drag = 0;
  let massKg = bare.massKg;
  for (const p of on) {
    massKg += p.massKg;
    downforce += p.downforce;
    moment += p.downforce * (p.position.z - centerOfMass.z);
    drag += p.drag;
    for (const zone of DAMAGE_ZONES) armor[zone] *= p.armor?.[zone] ?? 1;
  }
  return {
    massKg,
    centerOfMass,
    downforce,
    downforceArm: downforce > 0 ? moment / downforce : 0,
    drag,
    armor,
    hasExhaust: on.some((p) => p.slot === 'exhaust') || !parts.some((p) => p.slot === 'exhaust'),
  };
}

/** What is left of a weight when some of the pieces that make it up are taken away. */
function without(whole: ResolvedVehicle['bare'], pieces: readonly FittedPart[]): ResolvedVehicle['bare'] {
  if (pieces.length === 0) return whole;
  const massKg = whole.massKg - pieces.reduce((sum, p) => sum + p.massKg, 0);
  const at = (axis: keyof Vec3): number =>
    (whole.centerOfMass[axis] * whole.massKg - pieces.reduce((sum, p) => sum + p.massKg * p.position[axis], 0)) / massKg;
  return { massKg, centerOfMass: { x: at('x'), y: at('y'), z: at('z') } };
}

function blend(center: Vec3, massKg: number, extras: readonly { massKg: number; position: Vec3 }[]): Vec3 {
  const out = { ...center };
  let total = massKg;
  for (const { massKg: m, position: p } of extras) {
    if (m === 0) continue;
    total += m;
    const k = m / total;
    out.x += (p.x - out.x) * k;
    out.y += (p.y - out.y) * k;
    out.z += (p.z - out.z) * k;
  }
  return out;
}
