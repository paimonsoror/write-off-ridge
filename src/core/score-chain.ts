import type { AccidentSpec } from './score-accidents.ts';

/** One accident that happened. Goes on growing for as long as it lasts. */
export interface Accident {
  spec: AccidentSpec;
  /** How much of it: turns, metres, km/h or things, whatever its `why` talks about. */
  amount: number;
  /** When it really began, which is often a while before there was enough of it to count, and until when it went on. */
  readonly startS: number;
  endS: number;
  readonly distanceMeters: number;
  /** Which disaster of the run it belongs to, counted from 0. -1 for a trick. */
  readonly chain: number;
}

export interface ScoreEntry {
  /** What sort of thing it is, for an icon or a colour. */
  kind: 'drive' | 'trick' | 'accident' | 'chain';
  /** Stable name of the accident; for tricks what it was, without its size. */
  id: string;
  what: string;
  points: number;
  why: string;
}

/** Worth of the same thing the first, second and third time in a run. After that it is worth nothing. */
export const REPEAT_WORTH: readonly number[] = [1, 0.5, 0.25];
/** Added to the multiplier by every new kind of accident in one disaster, up to `TIMES_MOST`. */
export const TIMES_STEP = 0.2;
export const TIMES_MOST = 2.4;
/** Back under control for this long, and a disaster is over. */
export const CALM_S = 3;
/** And it never lasts longer than this. */
export const CHAIN_LONGEST_S = 30;

const REPEAT_WORDS = ['', ' Second time, so half.', ' Third time, so a quarter.'];

export const toTens = (points: number): number => Math.round(points / 10) * 10;

/** What the same thing is worth when it happens again, and how to put it. */
export function repeat(before: number): { worth: number; note: string } {
  return { worth: REPEAT_WORTH[before] ?? 0, note: REPEAT_WORDS[before] ?? '' };
}

export function accidentPoints({ points, from = 0, per = 0, most = Infinity }: AccidentSpec, amount: number): number {
  return Math.min(most, points + per * Math.max(0, amount - from));
}

export const timesOf = (kinds: number): number => Math.min(TIMES_MOST, Math.round(10 + 10 * TIMES_STEP * Math.max(0, kinds - 1)) / 10);

/** One line for one thing, worth less for every one like it before. `seen` keeps count. */
function lineOf({ spec, amount }: Accident, kind: ScoreEntry['kind'], seen: Map<string, number>): ScoreEntry {
  const before = seen.get(spec.id) ?? 0;
  seen.set(spec.id, before + 1);
  const { worth, note } = repeat(before);
  return { kind, id: spec.id, what: spec.name, points: toTens(accidentPoints(spec, amount) * worth), why: spec.why(Math.round(amount)) + note };
}

/** A machine's own tricks: each for itself, with nothing multiplied. */
export function ownTrickLines(tricks: readonly Accident[]): ScoreEntry[] {
  const seen = new Map<string, number>();
  return tricks.map((trick) => lineOf(trick, 'trick', seen)).filter((line) => line.points > 0);
}

/** Turns what happened, in order, into lines. Each disaster ends with what its variety was worth. */
export function accidentLines(accidents: readonly Accident[]): ScoreEntry[] {
  const lines: ScoreEntry[] = [];
  const seen = new Map<string, number>();
  let chain = 0;
  let sum = 0;
  const kinds = new Set<string>();
  const close = (): void => {
    const times = timesOf(kinds.size);
    const bonus = toTens(sum * (times - 1));
    if (bonus > 0) {
      lines.push({ kind: 'chain', id: 'chain', what: `Disaster \u00d7${times}`, points: bonus, why: `${kinds.size} different things went wrong in one go.` });
    }
    sum = 0;
    kinds.clear();
  };
  for (const accident of accidents) {
    if (accident.chain !== chain) {
      close();
      chain = accident.chain;
    }
    const line = lineOf(accident, 'accident', seen);
    if (line.points <= 0) continue;
    sum += line.points;
    kinds.add(line.id);
    lines.push(line);
  }
  close();
  return lines;
}

/** Strings accidents together into disasters. */
export class AccidentChain {
  readonly accidents: Accident[] = [];
  /** What the machine's own watchers saw done well. No part of any disaster. */
  readonly tricks: Accident[] = [];
  private index = 0;
  private isOpen = false;
  private startS = 0;
  private lastS = 0;
  private calmFor = 0;

  reset(): void {
    this.accidents.length = this.tricks.length = 0;
    this.index = this.startS = this.lastS = this.calmFor = 0;
    this.isOpen = false;
  }

  /** `beganS`: when it really began, if that wasn't just now. */
  report(spec: AccidentSpec, amount: number, nowS: number, distanceMeters: number, beganS = nowS): Accident {
    if (spec.isTrick) {
      const trick: Accident = { spec, amount, startS: beganS, endS: nowS, distanceMeters, chain: -1 };
      this.tricks.push(trick);
      return trick;
    }
    if (!this.isOpen) {
      this.isOpen = true;
      this.startS = nowS;
      if (this.accidents.length > 0) this.index++;
    }
    const accident: Accident = { spec, amount, startS: beganS, endS: nowS, distanceMeters, chain: this.index };
    this.accidents.push(accident);
    this.lastS = nowS;
    this.calmFor = 0;
    return accident;
  }

  /** More of the same accident. It never shrinks. */
  grow(accident: Accident, amount: number, nowS: number): void {
    if (amount <= accident.amount) return;
    accident.amount = amount;
    accident.endS = nowS;
    if (accident.spec.isTrick) return;
    this.lastS = nowS;
    this.calmFor = 0;
  }

  /** Not worth more for it, but it isn't over yet. */
  goesOn(accident: Accident, nowS: number): void {
    accident.endS = Math.max(accident.endS, nowS);
  }

  /** One frame. `isCalm`: the driver has it under control again. */
  tick(dt: number, nowS: number, isCalm: boolean): void {
    if (!this.isOpen) return;
    this.calmFor = isCalm ? this.calmFor + dt : 0;
    if (this.calmFor > CALM_S || nowS - this.startS > CHAIN_LONGEST_S) this.isOpen = false;
  }

  /** Different kinds so far in the disaster going on right now, or 0 when there is none. */
  get kinds(): number {
    if (!this.isOpen) return 0;
    return new Set(this.accidents.filter((a) => a.chain === this.index).map((a) => a.spec.id)).size;
  }

  get isRunning(): boolean {
    return this.isOpen;
  }

  /** Seconds since anything new happened. */
  quietFor(nowS: number): number {
    return nowS - this.lastS;
  }
}
