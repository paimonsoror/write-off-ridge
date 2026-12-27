import { FLASH_APART_S } from './flash.ts';
import type { Lightning } from './lightning.ts';
import type { StrikeClock } from './strike-clock.ts';

/** How far off a bolt sounds that hits the sign you are about to drive under. */
const STRUCK_M = 80;

/** All the lightning of a course, in one place, so that no two of its flashes ever come within a second of each other. */
export class Storm {
  /** 0..1: how far lightning in the distance lights up the world, from everywhere at once. */
  glow = 0;
  /** The same for a bolt right here: one hard light from one side. */
  glare = 0;
  /** Something struck, so many metres off. Never in a replay. */
  onThunder?: (distanceMeters: number) => void;
  private readonly far: Lightning | null;
  private readonly near: readonly StrikeClock[];
  /** Which of the near ones have come down. */
  private readonly struck: boolean[];

  constructor(far: Lightning | null, near: readonly StrikeClock[]) {
    this.far = far;
    this.near = near;
    this.struck = near.map(() => false);
    if (far) far.onStrike = (distance) => this.onThunder?.(distance);
  }

  /** So many seconds into the run. `isLive`: this is really happening, so there will be thunder. */
  show(seconds: number, isLive: boolean): void {
    this.far?.show(seconds, isLive, this.isHushed);
    this.glow = this.far?.flash ?? 0;
    this.glare = 0;
    for (let i = 0; i < this.near.length; i++) {
      const clock = this.near[i]!;
      this.glare = Math.max(this.glare, clock.flash);
      const isDown = clock.struck >= 0;
      if (isLive && isDown && !this.struck[i]) this.onThunder?.(STRUCK_M);
      this.struck[i] = isDown;
    }
  }

  /** Whether a sign was about to be hit, or just had been, so many seconds ago. The distance keeps quiet then. */
  private readonly isHushed = (age: number): boolean => {
    for (const { time, boltAt } of this.near) if (time - age >= 0 && time - age < boltAt + FLASH_APART_S + 0.2) return true;
    return false;
  };
}
