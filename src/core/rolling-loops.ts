import type { RollerModelId } from '../shared/roller-catalog.ts';

/** Enough for anything below 3 kHz, and a third of the work of the full rate. */
export const LOOP_RATE = 16000;
/**
 * Each loop is made for one speed, in turns a second, and played a little faster or slower around it.
 * One loop for all speeds would smear every knock into a groan when it rolls slowly.
 */
export const LOOP_SPEEDS = [0.6, 1.9, 6] as const;
const LEAST_SECONDS = 4;
const LEAST_TURNS = 4;

/** Two sounds that ring differently: what always touches the road, and what is loose, sharp or raised. */
export type RollingLoop = readonly [body: Float32Array<ArrayBuffer>, loose: Float32Array<ArrayBuffer>];
type Random = () => number;

/** How strongly each rung answers. Same number of rungs as you can count; three have come loose. */
const RUNGS = [
  0.5, 0.3, 0.55, 0.35, 0.6, 0.3, 0.45, 0.7, 0.3, 0.5, 0.35, 0.4, 0.65, 0.3, 0.5, 0.3, 0.75, 0.35,
  0.4, 0.55, 0.3, 0.5, 0.6, 0.3, 0.4, 0.3, 0.8, 0.45, 0.3, 0.55, 0.35, 0.5, 0.3, 0.65, 0.4, 0.3,
];
const LOOSE_RUNGS: Readonly<Record<number, number>> = { 4: 0.9, 5: 0.45, 17: 0.7, 26: 1, 27: 0.6, 28: 0.35 };
/** Lugs on the tread. One has lost a corner, two are worn. */
const LUGS = [1, 0.8, 0.95, 0.75, 1, 0.9, 0.5, 0.85, 1, 0.8, 0.9, 1, 0.7, 0.95, 0.85, 0.4, 0.9, 1, 0.8, 0.95];
const PEBBLES = 80;

const swing = (random: Random): number => random() + random() - 1;
/** Share of a gap that a contact may come early or late. Slowly, even steps sound right; fast, they add up to a whistle. */
const looseness = (speed: number): number => (speed < 1 ? 0.22 : speed < 3 ? 0.36 : 0.55);

/** One contact: a push that comes and goes, with grit in it. It wraps round the end of the loop. */
function strike(out: Float32Array, at: number, strength: number, seconds: number, grit: number, random: Random): void {
  const width = seconds * LOOP_RATE;
  const first = Math.ceil(at);
  const fade = Math.exp(-1 / width);
  let t = (first - at) / width;
  let left = strength * Math.exp(1 - t);
  let rough = 0;
  let to = ((first % out.length) + out.length) % out.length;
  for (let i = 0; i < width * 7; i++) {
    rough += (random() * 2 - 1 - rough) * 0.6;
    out[to]! += t * left * (1 - grit + grit * rough * 2);
    t += 1 / width;
    left *= fade;
    if (++to === out.length) to = 0;
  }
}

/** Lays down one turn after another, each like the last but never quite. */
const TURNS: Readonly<Record<RollerModelId, (loop: RollingLoop, from: number, length: number, speed: number, random: Random) => void>> = {
  // Two hoops and their rungs: tick after tick, with the loose ones clanking twice.
  hamster_wheel([body, loose], from, length, speed, random) {
    const gap = length / RUNGS.length;
    RUNGS.forEach((rung, i) => {
      const at = from + (i + swing(random) * looseness(speed)) * gap;
      strike(body, at, rung * rung * 1.6 * (1 + swing(random) * 0.7), 0.0005, 0.5, random);
      const clank = LOOSE_RUNGS[i];
      if (!clank || random() < 0.15) return;
      strike(loose, at, clank * (1 + swing(random) * 0.5), 0.0004, 0.4, random);
      strike(loose, at + (0.006 + random() * 0.01) * LOOP_RATE, clank * 0.5, 0.0003, 0.4, random);
    });
  },
  // An asphalt of small stones under a shell that is not quite round.
  hamster_ball([body, loose], from, length, speed, random) {
    for (let i = 0; i < PEBBLES; i++) {
      const share = random();
      const size = -Math.log(1 - random() * 0.97) * 0.45 * (1 + 0.45 * Math.cos(share * Math.PI * 2));
      strike(body, from + share * length, size, 0.0022 / Math.sqrt(speed), 0.3, random);
      if (i % 9 === 0) strike(loose, from + share * length, 0.4 + random() * 0.6, 0.0006, 0.3, random);
    }
  },
  // Block after block of rubber: a push, and the slap of its face.
  giant_tire([body, loose], from, length, speed, random) {
    const gap = length / LUGS.length;
    LUGS.forEach((lug, i) => {
      const at = from + (i + swing(random) * looseness(speed)) * gap;
      const strength = lug * (1 + swing(random) * 0.35);
      strike(body, at, strength, 0.0042 / Math.sqrt(speed), 0.12, random);
      strike(loose, at, strength, 0.0016, 0.9, random);
    });
  },
};

/** Several turns of a roller on the road, as nothing but contacts. What rings when they land is up to the filters after it. */
export function renderRolling(id: RollerModelId, speed: number, random: Random = Math.random): RollingLoop {
  const turns = Math.max(LEAST_TURNS, Math.ceil(LEAST_SECONDS * speed));
  const length = LOOP_RATE / speed;
  const loop: RollingLoop = [new Float32Array(Math.round(turns * length)), new Float32Array(Math.round(turns * length))];
  for (let turn = 0; turn < turns; turn++) TURNS[id](loop, turn * length, length, speed, random);
  for (const side of loop) {
    const mean = side.reduce((sum, x) => sum + x, 0) / side.length;
    for (let i = 0; i < side.length; i++) side[i]! -= mean;
  }
  return loop;
}
