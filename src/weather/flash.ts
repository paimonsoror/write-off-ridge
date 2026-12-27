import { smoothstep } from '../track/rng.ts';

/**
 * Lightning that fills the screen can make people ill, or worse. So everywhere in the game: one flash to a strike, no
 * flicker, at least this long between two of them, and a soft one for whoever has asked their system for less motion.
 */
export const FLASH_APART_S = 1;

const RISE_S = 0.05;
const FALL_S = 0.6;
const CALM = { rise: 0.35, fall: 1.1, power: 0.3 } as const;

let lessMotion: { readonly matches: boolean } | null = null;

/** Asks once and then keeps looking, so it follows the setting during a run. There is no such thing outside a browser. */
function isCalm(): boolean {
  if (typeof matchMedia !== 'function') return false;
  return (lessMotion ??= matchMedia('(prefers-reduced-motion: reduce)')).matches;
}

/** How bright it is, 0..1, so many seconds after a strike: up once, down once. */
export function flashAt(age: number, calm = isCalm()): number {
  const [rise, fall] = calm ? [CALM.rise, CALM.fall] : [RISE_S, FALL_S];
  if (!(age > 0) || age >= rise + fall) return 0;
  const power = age < rise ? smoothstep(age / rise) : (1 - (age - rise) / fall) ** 2;
  return calm ? power * CALM.power : power;
}
