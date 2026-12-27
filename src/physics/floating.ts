import type { DeepWater, Vec3 } from '../shared/contract.ts';
import { clamp, smoothstep } from './math.ts';
import * as T from './tuning.ts';
import type { Vehicle } from './vehicle.ts';

/**
 * Water under one body: four floats, one near each corner, halfway up the bodywork. With the weight
 * hung lower than they are and the corners apart, it rides level and rights itself, or stays on its
 * roof if that is how it came in.
 */
export class Floats {
  /** How much of what it takes to float it is under water, 0..1. */
  share = 0;
  /** Where the surface was over each corner a step ago. */
  private readonly levels = [-Infinity, -Infinity, -Infinity, -Infinity];
  private readonly at: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly current: Vec3 = { x: 0, y: 0, z: 0 };

  reset(): void {
    this.share = 0;
    this.levels.fill(-Infinity);
  }

  /** Adds to the `force` and `torque` of the coming step. `isSteered`: somebody is at the wheel. */
  update(dt: number, sim: Vehicle, water: DeepWater, isSteered: boolean, force: Vec3, torque: Vec3): void {
    const { params: p, com, up: u, right: r, back: b, linvel: v, angvel: w } = sim;
    const { x: hx, y: hy, z: hz } = p.spec.halfExtents;
    const { at } = this;
    const tall = hy + p.config.rideHeight;
    const draft = clamp(tall, T.FLOAT_DRAFT[0], T.FLOAT_DRAFT[1]) - T.FLOAT_WADE;
    const spread = Math.max(hx * T.FLOAT_SPREAD, T.FLOAT_LEAST_SPREAD);
    // From a float down to the lowest thing under it: the axles, the roof, or not far when on its side.
    const below = (u.y > 0 ? tall - T.FLOAT_WADE : hy) * Math.abs(u.y) + hx * (1 - T.FLOAT_SPREAD) * Math.abs(r.y) + hz * (1 - T.FLOAT_LENGTH) * Math.abs(b.y);
    let share = 0;
    for (let i = 0; i < 4; i++) {
      sim.localToWorld(i % 2 === 0 ? -spread : spread, 0, (i < 2 ? -hz : hz) * T.FLOAT_LENGTH, at);
      const level = water.surfaceAt(at);
      const last = this.levels[i]!;
      this.levels[i] = level;
      const depth = level - at.y + below;
      if (depth <= 0 || level === -Infinity) continue;
      const wet = Math.min(1, depth / draft);
      share += wet / 4;
      // Water that is itself going up or down, or running downhill, takes the car along.
      const rising = last === -Infinity ? 0 : clamp((level - last) / dt, -T.FLOAT_MOST_RISE, T.FLOAT_MOST_RISE);
      const x = at.x - com.x, z = at.z - com.z;
      const speed = v.y + w.z * x - w.x * z - rising;
      const lift = T.GRAVITY * Math.min(depth / draft, T.FLOAT_MOST_LIFT) - wet * speed * (T.FLOAT_DAMPING + T.FLOAT_SLAP * Math.abs(speed));
      const push = (p.mass / 4) * Math.max(lift, -T.GRAVITY * T.FLOAT_HOLD);
      force.y += push;
      torque.x -= z * push;
      torque.z += x * push;
    }
    this.share = share;
    if (share > 0) this.drift(sim, water, smoothstep(T.FLOAT_GRIP[0], T.FLOAT_GRIP[1], share), isSteered, force, torque);
  }

  /** The current takes the body along, turns its nose downstream, and leaves the driver a little say. */
  private drift(sim: Vehicle, water: DeepWater, hold: number, isSteered: boolean, force: Vec3, torque: Vec3): void {
    if (hold === 0) return;
    const { params: p, com, right: r, back: b, linvel: v, angvel: w } = sim;
    const { current: c } = this;
    water.currentAt(com, c);
    const steer = isSteered ? sim.steer : 0;
    const pedal = isSteered ? sim.throttle - sim.brake : 0;

    let ax = (c.x - v.x) / T.FLOAT_CARRY_SECONDS, az = (c.z - v.z) / T.FLOAT_CARRY_SECONDS;
    const pull = Math.hypot(ax, az);
    if (pull > T.FLOAT_MOST_PULL) {
      ax *= T.FLOAT_MOST_PULL / pull;
      az *= T.FLOAT_MOST_PULL / pull;
    }
    // Which way the driver is looking: downstream when it runs, otherwise over the bonnet.
    const run = Math.hypot(c.x, c.z);
    const isRunning = run > T.FLOAT_RUNNING;
    const flat = Math.max(0.05, Math.hypot(b.x, b.z));
    const nx = -b.x / flat, nz = -b.z / flat;
    const dx = isRunning ? c.x / run : nx, dz = isRunning ? c.z / run : nz;
    ax += (dx * pedal - dz * steer) * T.FLOAT_NUDGE;
    az += (dz * pedal + dx * steer) * T.FLOAT_NUDGE;
    force.x += p.mass * ax * hold;
    force.z += p.mass * az * hold;

    const off = isRunning ? Math.atan2(nz * dx - nx * dz, nx * dx + nz * dz) : 0;
    const want = clamp((off - steer * T.FLOAT_STEER_ANGLE) * T.FLOAT_TURN, -T.FLOAT_TURN_RATE, T.FLOAT_TURN_RATE);
    torque.y += p.inertia.y * (want - w.y) * T.FLOAT_TURN_DAMPING * hold;
    const pitch = (w.x * r.x + w.y * r.y + w.z * r.z) * p.inertia.x * T.FLOAT_ROCK_DAMPING * hold;
    const roll = (w.x * b.x + w.y * b.y + w.z * b.z) * p.inertia.z * T.FLOAT_ROCK_DAMPING * hold;
    torque.x -= r.x * pitch + b.x * roll;
    torque.z -= r.z * pitch + b.z * roll;
  }
}
