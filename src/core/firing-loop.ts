/** Turns of the crank before the pattern repeats: long enough that nobody hears the loop. */
const CYCLES = 160;
export const SAMPLES_PER_CYCLE = 1024;
/** Average level of the finished loop. Peaks reach about four times this. */
const LEVEL = 0.27;

/**
 * A run of exhaust strokes, one by one. Each cylinder has its own strength, and each stroke comes a
 * little early or late, stronger or weaker, with its own puff of turbulence. Played faster or slower
 * it is the engine at any speed.
 */
export function renderFiring(firing: readonly number[], rasp: number, rough: number, random: () => number = Math.random): Float32Array<ArrayBuffer> {
  const out = new Float32Array(CYCLES * SAMPLES_PER_CYCLE);
  const spacing = SAMPLES_PER_CYCLE / firing.length;
  const fall = SAMPLES_PER_CYCLE * (0.05 - rasp * 0.034);
  const rise = fall * (0.6 - rasp * 0.5);
  const length = Math.ceil(fall * 6);
  const swing = (): number => random() + random() - 1;
  for (let stroke = 0; stroke < CYCLES * firing.length; stroke++) {
    // Uneven spacing is what breaks up the clean note that evenly spaced strokes always add up to.
    const start = stroke * spacing + swing() * rough * spacing * 0.6;
    const strength = firing[stroke % firing.length]! * (1 + swing() * rough * 0.7);
    const first = Math.ceil(start);
    let hiss = 0;
    for (let i = 0; i < length; i++) {
      const t = first + i - start;
      hiss += (random() * 2 - 1 - hiss) * 0.5;
      const pulse = strength * (1 - Math.exp(-t / rise)) * Math.exp(-t / fall) * (1 + hiss * rough * 1.2);
      out[(first + i + out.length) % out.length]! += pulse;
    }
  }
  const mean = out.reduce((sum, x) => sum + x, 0) / out.length;
  const level = LEVEL / Math.sqrt(out.reduce((sum, x) => sum + (x - mean) ** 2, 0) / out.length);
  for (let i = 0; i < out.length; i++) out[i] = (out[i]! - mean) * level;
  return out;
}
