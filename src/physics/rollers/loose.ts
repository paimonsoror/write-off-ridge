import RAPIER from '@dimforge/rapier3d-compat';
import { RIDER_PARTS } from '../../shared/contract.ts';
import type { Pose, Quat, RiderState, Vec3 } from '../../shared/contract.ts';
import type { RollerModelId } from '../../shared/roller-catalog.ts';
import { mix, mixRotation } from '../world.ts';
import { GRAVITY } from '../tuning.ts';
import * as T from './tuning.ts';
import { copy, copyQuat, length, quat, set, vec } from './vectors.ts';

/** Whoever was inside, once the shell has given up: they roll on down the road by themselves. */
export class LooseRider {
  /**
   * Told as a thrown rider, so that the cameras, the distance and the end of the run follow them as
   * they would a biker. Every limb is in the same place; who draws them only needs `pose`.
   */
  readonly state: { -readonly [K in keyof RiderState]: RiderState[K] };
  readonly pose: Pose = { position: vec(), rotation: quat() };
  private body: RAPIER.RigidBody | null = null;
  private readonly previous = vec();
  private readonly position = vec();
  private readonly previousTurn: Quat = quat();
  private readonly rotation: Quat = quat();
  private readonly velocity = vec();
  private readonly spin = vec();
  private who: T.LooseBody | null = null;
  private fell = 0;
  private outFor = 0;
  private stillFor = 0;

  constructor() {
    const { pose } = this;
    this.state = { isThrown: false, isSettled: false, parts: RIDER_PARTS.map(() => pose) };
  }

  reset(): void {
    this.body = null;
    this.state.isThrown = this.state.isSettled = false;
    this.outFor = this.stillFor = 0;
  }

  get isOut(): boolean {
    return this.body !== null;
  }

  /** They leave the shell the way it was going, up, and out of its open side: its own +X. */
  leave(world: RAPIER.World, who: RollerModelId, position: Vec3, rotation: Quat, shell: Quat, velocity: Vec3): void {
    const { radius, massKg, bounce, friction, drag, spinDrag, popsUp, popsOut } = (this.who = T.LOOSE_BODY[who]);
    const { x, y, z, w } = shell;
    // Lying on that side, it has to be the other one.
    const outX = popsOut * (1 - 2 * (y * y + z * z)), outY = popsUp + popsOut * Math.abs(2 * (x * y + w * z)), outZ = popsOut * 2 * (x * z - w * y);
    this.fell = velocity.y + outY;
    copy(position, this.position);
    copyQuat(rotation, this.rotation);
    copy(position, this.previous);
    copyQuat(rotation, this.previousTurn);
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(position.x, position.y, position.z)
        .setRotation(rotation)
        .setLinvel(velocity.x + outX, velocity.y + outY, velocity.z + outZ)
        .setAngvel({ x: velocity.z / radius, y: 0, z: -velocity.x / radius })
        .setLinearDamping(drag)
        .setAngularDamping(spinDrag),
    );
    world.createCollider(
      RAPIER.ColliderDesc.ball(radius).setMass(massKg).setFriction(friction).setRestitution(bounce).setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max).setCollisionGroups(T.LOOSE_GROUPS),
      this.body,
    );
    this.state.isThrown = true;
  }

  /** After a fixed step. */
  /** Off the ground again, if they are out. */
  toss(gain: Vec3): void {
    const { body, velocity: v } = this;
    if (!body) return;
    body.linvel(v);
    set(v, v.x + gain.x, Math.max(0, v.y) + gain.y, v.z + gain.z);
    body.setLinvel(v, true);
    this.fell = v.y;
    this.outFor = this.stillFor = 0;
    this.state.isSettled = false;
  }

  sync(dt: number): void {
    const { body, state } = this;
    if (!body) return;
    copy(this.position, this.previous);
    copyQuat(this.rotation, this.previousTurn);
    body.translation(this.position);
    body.rotation(this.rotation);
    body.linvel(this.velocity);
    this.outFor += dt;
    this.digIn(dt, body);
    this.stillFor = length(this.velocity) < T.LOOSE_REST_SPEED ? this.stillFor + dt : 0;
    if (this.stillFor > T.LOOSE_REST_SECONDS || this.outFor > T.LOOSE_MOST_SECONDS) state.isSettled = true;
  }

  /** People aren't balls: on the ground, once they are slow enough, they stop and stay put, on a slope too. */
  private digIn(dt: number, body: RAPIER.RigidBody): void {
    const { velocity: v, spin, who, outFor } = this;
    // In the air they fall exactly as fast as everything does.
    const isFlying = Math.abs(v.y - this.fell + GRAVITY * dt) < 0.3 * GRAVITY * dt;
    this.fell = v.y;
    if (isFlying || body.isSleeping()) return;
    const speed = length(v);
    if (speed > who!.digsInBelow + Math.max(0, outFor - T.LOOSE_PATIENCE) * T.LOOSE_ENOUGH) return;
    const left = Math.max(0, 1 - (who!.digsIn * dt) / Math.max(1e-6, speed));
    body.angvel(spin);
    set(v, v.x * left, v.y * left, v.z * left);
    set(spin, spin.x * left, spin.y * left, spin.z * left);
    body.setLinvel(v, true);
    body.setAngvel(spin, true);
    this.fell = v.y;
    // Asleep it stays where it is until something runs into it.
    if (left === 0) body.sleep();
  }

  publish(alpha: number): void {
    if (!this.body) return;
    mix(this.previous, this.position, alpha, this.pose.position);
    mixRotation(this.previousTurn, this.rotation, alpha, this.pose.rotation);
  }
}
