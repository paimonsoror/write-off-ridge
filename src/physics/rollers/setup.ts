import { AIR_CONTROLS } from '../../shared/contract.ts';
import type { NitrousSpec } from '../../shared/contract.ts';
import { ROLLER_CATALOG, ROLLER_LIMITS, ROLLER_SLIDERS, ROLLER_STOCK, ROLLER_UNUSED } from '../../shared/roller-catalog.ts';
import type { RollerConfig, RollerSpec } from '../../shared/roller-catalog.ts';
import { findMod } from '../../mods/index.ts';
import { clamp, lerp } from '../math.ts';
import * as T from './tuning.ts';

export function clampRollerConfig(config: RollerConfig): RollerConfig {
  const base = ROLLER_STOCK[config.modelId];
  const out = { ...config, ...ROLLER_UNUSED };
  for (const key of ROLLER_SLIDERS) {
    const [min, max] = ROLLER_LIMITS[config.modelId][key];
    const value = Number(config[key]);
    out[key] = Number.isFinite(value) ? clamp(value, min, max) : base[key];
  }
  if (!AIR_CONTROLS.includes(out.airControl)) out.airControl = 'assist';
  return out;
}

/** Everything a run needs to know, worked out once from the settings. */
export interface RollerParams {
  spec: RollerSpec;
  config: RollerConfig;
  tune: T.RollerTuning;
  isBall: boolean;
  radius: number;
  halfWidth: number;
  /** Turning weight per kg about the axle and across it, m^2. */
  spinK: number;
  tiltK: number;
  /** Extra weight takes the edge off gas and brakes, which stay as strong as they were. */
  effort: number;
  grip: number;
  /** Hardest cornering, m/s^2, and the m/s sideways that trip it. Grip helps the one and not the other. */
  corner: number;
  trip: number;
  bounce: number;
  /** Multiplies every point of damage. */
  frailty: number;
  nitrous: NitrousSpec | null;
}

export function deriveRollerParams(config: RollerConfig): RollerParams {
  const spec = ROLLER_CATALOG[config.modelId];
  const tune = T.ROLLER_TUNING[config.modelId];
  const { radius, width } = spec;
  const isBall = config.modelId === 'hamster_ball';
  const heavier = config.massKg / spec.massKg;
  const grip = T.MU_BASE + T.MU_PER_GRIP * config.tireGrip;
  const stickier = grip / (T.MU_BASE + T.MU_PER_GRIP * ROLLER_STOCK[config.modelId].tireGrip);
  const nitrous = findMod('nitrous', config.mods?.nitrous)?.nitrous ?? null;
  return {
    spec,
    config,
    tune,
    isBall,
    radius,
    halfWidth: isBall ? radius : width / 2,
    spinK: tune.spinInertia * radius * radius,
    tiltK: tune.tiltInertia * radius * radius,
    effort: Math.pow(heavier, -0.7),
    grip,
    corner: tune.corner * Math.pow(stickier, T.GRIP_CORNER_POWER),
    trip: tune.trip / Math.pow(stickier, T.GRIP_TRIP_POWER),
    bounce: lerp(tune.bounce[0], tune.bounce[1], config.crashBounce),
    frailty: (tune.scale * lerp(T.BOUNCE_DAMAGE[0], T.BOUNCE_DAMAGE[1], config.crashBounce) * Math.pow(heavier, T.MASS_DAMAGE_POWER)) / config.chassisDurability,
    nitrous,
  };
}
