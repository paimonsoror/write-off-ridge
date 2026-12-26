import RAPIER from '@dimforge/rapier3d-compat';
import { ENGINE_SOUNDS } from '../../mods/engine-sounds.ts';
import type { Quat, RideModelId, SurfaceKind, TunableKey, Vec3, VehicleConfig } from '../../shared/contract.ts';
import { CONFIG_LIMITS } from '../../shared/contract.ts';
import { RIDE_CATALOG } from '../../shared/ride-catalog.ts';
import { restHubY } from '../../shared/vehicle-catalog.ts';
import type { VehicleSpec } from '../../shared/vehicle-catalog.ts';
import { clamp, lerp, smoothstep } from '../math.ts';
import * as T from '../tuning.ts';
import type { VehicleParams } from '../vehicle.ts';
import type { CarBody } from '../world.ts';
import { MACHINE_BIT } from './ragdoll.ts';
import * as R from './tuning.ts';

export const isRide = (modelId: string): modelId is RideModelId => Object.hasOwn(RIDE_CATALOG, modelId);

/** `clampConfig` with the machine's own slider ranges. */
export function clampRideConfig(config: VehicleConfig): VehicleConfig {
  const { limits, stock } = RIDE_CATALOG[config.modelId as string as RideModelId];
  const out = { ...config };
  for (const key of Object.keys(CONFIG_LIMITS) as TunableKey[]) {
    const [min, max] = limits[key] ?? [CONFIG_LIMITS[key].min, CONFIG_LIMITS[key].max];
    const value = Number(out[key]);
    out[key] = clamp(Number.isFinite(value) ? value : stock[key], min, max);
  }
  if (!['assist', 'manual', 'off'].includes(out.airControl)) out.airControl = 'assist';
  return out;
}

const PLAIN_GRIP: Readonly<Record<SurfaceKind, number>> = { asphalt: 1, ramp: 1, bump: 1, grass: 1, rock: 1, concrete: 1, metal: 1, prop: 1 };
/** `ResolvedVehicle` wants one; physics never listens to it. */
const ANY_SOUND = ENGINE_SOUNDS['86_coupe'];

/** What `deriveParams` is for cars: everything about a machine and its rider that follows from the sliders. */
export function deriveRideParams(config: VehicleConfig): VehicleParams {
  const modelId = config.modelId as string as RideModelId;
  const plan = R.RIDES[modelId];
  const source = RIDE_CATALOG[modelId] as unknown as VehicleSpec;
  const { stock } = source;
  // Wheels drawn as one roll along one line.
  const spec: VehicleSpec = { ...source, centerOfMass: { ...source.centerOfMass }, trackWidth: plan.maxLean > 0 ? R.BIKE_TRACK : source.trackWidth };
  const massOf = (c: VehicleConfig): number => Math.max(R.MIN_KG, c.massKg + (c.chassisDurability - 1) * R.PLATING_KG);
  const mass = massOf(config);
  const stockMass = massOf(stock);
  const front = 0.5 - spec.centerOfMass.z / spec.wheelbase;
  const spring = T.SPRING_BASE + T.SPRING_PER_UNIT * config.suspensionStiffness;
  const [softest, stiffest] = RIDE_CATALOG[modelId].limits.suspensionStiffness!;
  const grip01 = (config.tireGrip - 0.5) / 2.5;
  const mu = T.MU_BASE + T.MU_PER_GRIP * config.tireGrip;
  const comHeight = config.rideHeight + spec.halfExtents.y + spec.centerOfMass.y;
  const nearAxle = spec.wheelbase / 2 - Math.abs(spec.centerOfMass.z);
  const rollCenter = plan.rollCenter * comHeight;

  const vTop = spec.topSpeedKmh / 3.6;
  const rollingOf = (grip: number): number => T.ROLLING_BASE + T.ROLLING_PER_GRIP * grip;
  const thrust = (spec.enginePowerKw * 1000 * T.DRIVETRAIN_EFFICIENCY) / vTop;
  const stockDrag = (thrust - rollingOf(stock.tireGrip) * stockMass * T.GRAVITY) / (vTop * vTop);
  const drag = Math.max(R.MIN_DRAG, stockDrag + T.DOWNFORCE_DRAG_COEFF * (config.downforce - stock.downforce));

  const n = spec.gearCount;
  const redline = vTop * T.TOP_GEAR_REDLINE_SHARE;
  const ratio = n > 1 ? Math.pow(T.FIRST_GEAR_REDLINE_SHARE / T.TOP_GEAR_REDLINE_SHARE, 1 / (n - 1)) : 1;
  const [pitch, yaw, roll] = plan.gyration;
  const loads = {
    massKg: mass, centerOfMass: spec.centerOfMass, downforce: 0, downforceArm: 0, drag: 0,
    armor: { front: 1, rear: 1, left: 1, right: 1, roof: 1, wheels: 1 }, hasExhaust: true,
  };
  return {
    config, spec, mass, stockMass,
    inertia: { x: mass * pitch * pitch, y: mass * yaw * yaw, z: mass * roll * roll },
    axleLoad: [front / 2, (1 - front) / 2],
    spring,
    damper: T.DAMPER_PER_UNIT * config.suspensionDamping,
    bumpTravel: T.BUMP_TRAVEL_BASE + T.BUMP_TRAVEL_PER_RIDE * config.rideHeight,
    rebound: lerp(T.LANDING_REBOUND[0], T.LANDING_REBOUND[1], smoothstep(R.REBOUND_DAMPING[0], R.REBOUND_DAMPING[1], config.suspensionDamping)),
    helperForce: T.HELPER_G * T.GRAVITY * stockMass * Math.sqrt(spring / (T.SPRING_BASE + T.SPRING_PER_UNIT * 40)),
    restY: restHubY(spec, config.rideHeight),
    rollCenter,
    pitchCenter: Math.max(rollCenter, comHeight - (plan.pitchShift * nearAxle) / mu),
    mu,
    peakSlip: lerp(T.PEAK_SLIP_ANGLE_LOW_GRIP, T.PEAK_SLIP_ANGLE_HIGH_GRIP, grip01),
    rolling: rollingOf(config.tireGrip),
    downforce: T.DOWNFORCE_COEFF * config.downforce,
    drag,
    gearTop: Array.from({ length: n }, (_, i) => redline * Math.pow(ratio, n - 1 - i)),
    wheelMass: T.UNSPRUNG_SHARE * stockMass,
    hopSpeed: lerp(T.HOP_SPEED_SOFT, T.HOP_SPEED_STIFF, clamp((config.suspensionStiffness - softest) / (stiffest - softest), 0, 1)),
    mods: {
      base: config, config, spec, bare: { massKg: mass, centerOfMass: spec.centerOfMass },
      tires: { grip: PLAIN_GRIP, slipAngle: 1, rolling: 1, softDrag: 1, gearing: 1, extraWheelKg: 0, spinMassKg: 0 },
      camber: 0, rollSupport: 1, parts: [], sound: ANY_SOUND, soundOpen: ANY_SOUND, outlets: [], outletsOpen: [], nitrous: null, purge: null,
    },
    loads,
    partDownforce: 0,
    wheelShare: 1,
  };
}

/** Slim at the bottom, so it can lean without grinding; as long as the wheels, so they don't sink into walls. */
export function createRideBody(world: RAPIER.World, params: VehicleParams, position: Vec3, rotation: Quat): CarBody {
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(position.x, position.y, position.z)
      .setRotation(rotation)
      .setAdditionalMassProperties(params.mass, params.spec.centerOfMass, params.inertia, { x: 0, y: 0, z: 0, w: 1 })
      .setCcdEnabled(true)
      .setSoftCcdPrediction(R.MACHINE_LOOKAHEAD)
      .setCanSleep(false)
      // As with cars, `Vehicle` applies gravity.
      .setGravityScale(0),
  );
  const car: CarBody = { body, colliders: [], offsets: [], wheelOf: [] };
  const add = (desc: RAPIER.ColliderDesc, offset: Vec3, wheel: number | null): void => {
    desc
      .setTranslation(offset.x, offset.y, offset.z)
      .setDensity(0)
      .setFriction(T.CHASSIS_FRICTION)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setRestitution(T.CHASSIS_RESTITUTION)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setCollisionGroups((MACHINE_BIT << 16) | 0xffff)
      .setContactSkin(T.CONTACT_SKIN);
    car.colliders.push(world.createCollider(desc, body));
    car.offsets.push(offset);
    car.wheelOf.push(wheel);
  };
  const { spec, config } = params;
  const h = { x: spec.halfExtents.x - T.CONTACT_SKIN, y: spec.halfExtents.y - T.CONTACT_SKIN, z: spec.halfExtents.z - T.CONTACT_SKIN };
  const hull = RAPIER.ColliderDesc.convexHull(machineHull(h, config.rideHeight, spec, R.RIDES[spec.modelId as string as RideModelId].maxLean > 0));
  add(hull ?? RAPIER.ColliderDesc.cuboid(h.x, h.y, h.z), { x: 0, y: 0, z: 0 }, null);

  // Wheels at full compression, against obstacles the frame would clear.
  const radius = spec.wheelRadius * T.WHEEL_GUARD_SHARE - T.CONTACT_SKIN;
  const y = params.restY + params.bumpTravel + 0.02;
  if (y - radius < -h.y - 0.03) {
    const sides = spec.trackWidth < 2 * radius ? [0] : [-1, 1];
    for (const [end, wheel] of [[-1, 0], [1, 2]] as const) {
      for (const side of sides) {
        add(RAPIER.ColliderDesc.ball(radius), { x: side * (spec.trackWidth / 2), y, z: (end * spec.wheelbase) / 2 }, wheel + (side > 0 ? 1 : 0));
      }
    }
  }
  return car;
}

function machineHull(h: Vec3, rideHeight: number, spec: VehicleSpec, leans: boolean): Float32Array {
  const nose = Math.max(h.z, spec.wheelbase / 2 + spec.wheelRadius - 0.04);
  /** Half width allowed at a height above the ground. */
  const widthAt = (height: number): number => (leans ? clamp(height * R.LEAN_CLEARANCE, 0.03, h.x) : h.x);
  const waist = clamp(leans ? h.x / R.LEAN_CLEARANCE - rideHeight - h.y : -h.y + 0.1, -h.y + 0.06, h.y - 0.1);
  const low = clamp(-h.y + Math.max(0.12, spec.wheelRadius - rideHeight), -h.y + 0.08, waist);
  const points: number[] = [];
  for (const side of [-1, 1]) {
    const sole = side * widthAt(rideHeight) * (leans ? 1 : 0.8);
    points.push(sole, -h.y, -h.z * 0.5, sole, -h.y, h.z * 0.5);
    points.push(side * h.x, waist, -h.z * 0.6, side * h.x, waist, h.z * 0.7);
    points.push(side * h.x * 0.3, low, -nose, side * h.x * 0.3, Math.min(waist + 0.1, h.y), -nose);
    points.push(side * h.x * 0.4, low + 0.05, h.z, side * h.x * 0.4, h.y * 0.7, h.z);
    points.push(side * h.x * 0.8, h.y, -h.z * 0.45, side * h.x * 0.6, h.y * 0.95, h.z * 0.6);
  }
  return new Float32Array(points);
}
