import type { DamageState, ImpactEvent, LostPartEvent, StageReport, StuntEvent } from '../shared/contract.ts';
import { ACCIDENTS } from './score-accidents.ts';
import { AccidentChain, accidentLines, accidentPoints, ownTrickLines, repeat, timesOf, toTens, type Accident, type ScoreEntry } from './score-chain.ts';
import { courseLines, jumpLines, type CourseRun } from './score-drive.ts';
import { CrashWatch, type AccidentWatcher, type ScoreFrame, type ScorePlace } from './score-watch.ts';
import type { StuntTracker, Trick } from './stunt-tracker.ts';

export type { ScoreEntry } from './score-chain.ts';
export type { AccidentWatcher, ScoreFrame, ScorePlace } from './score-watch.ts';

/** Crashed, and then nothing new and no headway for this long: it is over, whatever the wheels are doing. */
const NOWHERE_S = 10;
const HEADWAY_M = 8;
/** How often the running total is added up while something is going on. */
const COUNT_S = 0.2;

/** How a run ended, for the part of the score that is about getting there. */
export type RunResult =
  | { course: CourseRun; isBackwards?: boolean }
  /** `isDown`: it had come down again. Whoever gives up in mid-air has not cleared anything. */
  | { jump: StageReport; isDown: boolean; spanMeters: number; totaledPercent: number };

export interface ScoreReport {
  /** Exactly the sum of `lines`. */
  points: number;
  lines: readonly ScoreEntry[];
  /** What each of the three ways to score brought in. */
  ways: { drive: number; tricks: number; disaster: number };
  /** What people will be talking about: the best accident, else the best trick, else how it got there. */
  remembered: { id: string; name: string };
}

/**
 * One number for a whole run: getting there, showing off, and going wrong magnificently.
 * Each frame: `onImpact` and `onLostPart` for everything drained, then the stunt tracker, then `update`.
 */
export class RunScore {
  /** Whatever is going on right now that is worth a name, or null. */
  live: string | null = null;
  /** The newest thing that scored. A new object means a new thing. */
  last: StuntEvent | null = null;
  /** For tricks and accidents so far, a moment behind. Getting there is only worth something once it is over. */
  points = 0;

  private readonly stunts: StuntTracker;
  private readonly chain = new AccidentChain();
  private readonly crashes = new CrashWatch();
  private watchers: readonly AccidentWatcher[] = [this.crashes];
  private result: RunResult | null = null;
  /** Got there. */
  private isHome = false;
  /** As of the last frame, or of the finish: what it breaks after that is free. */
  private damage: DamageState | null = null;
  private isShut = false;
  private isJump = false;
  private seenTricks = 0;
  private seenAccidents = 0;
  private seenOwn = 0;
  private headwayS = 0;
  private headwayM = 0;
  private nowS = 0;
  private countedS = 0;
  private wasRunning = false;

  constructor(stunts: StuntTracker) {
    this.stunts = stunts;
  }

  /** `own`: watchers for accidents only this machine can have. */
  reset(place: ScorePlace, own: readonly AccidentWatcher[] = []): void {
    this.watchers = [this.crashes, ...own];
    for (const watcher of this.watchers) watcher.reset(place);
    this.stunts.hasRightWayUp = place.hasRightWayUp;
    this.isJump = 'stage' in place.track;
    this.chain.reset();
    this.live = this.last = this.result = this.damage = null;
    this.isShut = this.isHome = this.wasRunning = false;
    this.points = this.countedS = 0;
    this.seenTricks = this.seenAccidents = this.seenOwn = this.headwayS = this.headwayM = this.nowS = 0;
  }

  onImpact(hit: ImpactEvent): void {
    if (!this.isShut) for (const watcher of this.watchers) watcher.onImpact?.(hit);
  }

  onLostPart(part: LostPartEvent): void {
    if (!this.isShut) for (const watcher of this.watchers) watcher.onLostPart?.(part);
  }

  update(dt: number, nowS: number, frame: ScoreFrame): void {
    this.nowS = nowS;
    if (this.isShut) {
      this.live = null;
      return;
    }
    if (!this.isHome) this.damage = frame.damage;
    const told = this.isHome && this.damage ? { ...frame, damage: this.damage } : frame;
    for (const watcher of this.watchers) watcher.update(dt, nowS, told, this.chain);
    if (Math.abs(frame.distanceMeters - this.headwayM) > HEADWAY_M) {
      this.headwayM = frame.distanceMeters;
      this.headwayS = nowS;
    }
    this.tell();
    // A disaster in full swing at the line is allowed to run its course, but nothing new begins.
    if (this.isHome && !this.chain.isRunning) this.isShut = true;
  }

  /** The run is over. A crash goes on scoring until the dust has settled; after a clean finish nothing else counts. */
  end(result: RunResult): void {
    if (this.result) return;
    this.result = result;
    if ('course' in result) {
      if (result.course.isFinished && result.isBackwards) this.chain.report(ACCIDENTS.return_to_sender, 1, this.nowS, result.course.lengthMeters);
      this.isHome = result.course.isFinished;
      this.isShut = this.isHome && !this.chain.isRunning;
      if (this.isHome && this.damage) this.damage = { ...this.damage, zones: { ...this.damage.zones } };
    } else this.isHome = this.isShut = result.jump.hasSurvived;
  }

  /** Wrecked in all but name: rocking against a wall, or spinning its wheels on its side. */
  get isGoingNowhere(): boolean {
    return this.chain.accidents.length > 0 && this.nowS - this.headwayS > NOWHERE_S && this.chain.quietFor(this.nowS) > NOWHERE_S;
  }

  /** What a disaster in progress is multiplied by, or 1. */
  get times(): number {
    return timesOf(this.chain.kinds);
  }

  report(): ScoreReport {
    const drive = this.driveLines();
    const tricks = this.trickLines();
    const disaster = accidentLines(this.chain.accidents);
    const lines = [...drive, ...tricks, ...disaster];
    const best = (list: readonly ScoreEntry[]): ScoreEntry | undefined => list.filter((l) => l.kind !== 'chain').toSorted((a, b) => b.points - a.points)[0];
    const top = [best(disaster), best(tricks)].find((entry) => entry && entry.points > 0);
    return {
      points: sum(lines),
      lines,
      ways: { drive: sum(drive), tricks: sum(tricks), disaster: sum(disaster) },
      remembered: top ? { id: top.id, name: top.what } : this.uneventful(),
    };
  }

  /** Everything with a beginning and an end, best first, for the replay and the photographs. */
  moments(): StuntEvent[] {
    return [...worthOf(this.tricks).map(asStunt), ...asEvents(this.chain.tricks), ...asEvents(this.chain.accidents)].filter((m) => m.points > 0).toSorted((a, b) => b.points - a.points);
  }

  /**
   * What to watch again, `longestS` at the most: the best trick or accident from beginning to end, and as
   * much of the disaster around it as fits, rather what led up to it than what came after.
   */
  highlight(longestS = 11): { startS: number; endS: number; label: string } | null {
    const best = this.moments()[0];
    if (!best) return null;
    const { startS, endS, label } = best;
    if (endS - startS >= longestS) return { startS, endS: startS + longestS, label };
    const at = best.kind === 'crash' ? this.chain.accidents.find((a) => a.startS === startS && a.spec.name === label) : undefined;
    const all = this.chain.accidents.filter((a) => a.chain === at?.chain);
    const from = Math.max(Math.min(startS, ...all.map((a) => a.startS)), endS - longestS);
    return { startS: from, endS: Math.min(Math.max(endS, ...all.map((a) => a.endS)), from + longestS), label };
  }

  /** What happened, in order. For simulations. */
  get accidentsSoFar(): readonly Accident[] {
    return this.chain.accidents;
  }

  /** And the tricks only this machine can do. */
  get ownTricks(): readonly Accident[] {
    return this.chain.tricks;
  }

  private driveLines(): ScoreEntry[] {
    const { result } = this;
    if (!result) return [];
    if ('course' in result) return courseLines(result.course);
    return result.isDown ? jumpLines(result.jump, result.spanMeters, result.totaledPercent, this.stunts.hasRightWayUp) : [];
  }

  /** At a jump the flight has a line of its own already, so only turning over is a trick. */
  private get tricks(): readonly Trick[] {
    return this.isJump ? this.stunts.tricks.filter((t) => t.turns > 0) : this.stunts.tricks;
  }

  private trickLines(): ScoreEntry[] {
    return [...trickEntries(this.tricks), ...ownTrickLines(this.chain.tricks)];
  }

  /** Puts the news where the dashboard looks for it. */
  private tell(): void {
    const { chain, stunts, tricks } = this;
    const isNews = chain.accidents.length > this.seenAccidents || chain.tricks.length > this.seenOwn || tricks.length > this.seenTricks;
    const isOver = this.wasRunning && !chain.isRunning;
    this.wasRunning = chain.isRunning;
    if (isNews || isOver || (chain.isRunning && this.nowS - this.countedS > COUNT_S)) {
      this.countedS = this.nowS;
      this.points = sum(this.trickLines()) + sum(accidentLines(chain.accidents));
    }
    let news: StuntEvent | null = null;
    if (chain.accidents.length > this.seenAccidents) {
      this.seenAccidents = chain.accidents.length;
      news = asEvents(chain.accidents).at(-1)!;
    } else if (chain.tricks.length > this.seenOwn) {
      this.seenOwn = chain.tricks.length;
      news = asEvents(chain.tricks).at(-1)!;
    } else if (tricks.length > this.seenTricks) {
      this.seenTricks = tricks.length;
      news = asStunt(worthOf(tricks).at(-1)!);
    }
    // What has happened too often to be worth anything is no news.
    if (news && news.points > 0) this.last = news;
    const times = this.times;
    this.live = times > 1 ? `Disaster \u00d7${times}` : stunts.live;
  }

  private uneventful(): { id: string; name: string } {
    const { result } = this;
    if (result && 'jump' in result) return result.jump.hasSurvived ? { id: 'survived', name: this.stunts.hasRightWayUp ? 'Drove away' : 'Rolled away' } : { id: 'jumped', name: 'A short flight' };
    if (!result?.course.isFinished) return { id: 'nothing', name: 'Nothing much' };
    return result.course.totaledPercent < 1 ? { id: 'spotless', name: 'Not a scratch' } : { id: 'arrived', name: 'Got there' };
  }
}

const asStunt = ({ name, points, startS, endS, distanceMeters }: Trick & { points: number }): StuntEvent =>
  ({ kind: 'trick', label: name, points, isLanded: true, startS, endS, distanceMeters });

/** The same for what the watchers saw, each for what it is worth by now. */
function asEvents(happened: readonly Accident[]): StuntEvent[] {
  const seen = new Map<string, number>();
  return happened.map(({ spec, amount, startS, endS, distanceMeters }) => {
    const before = seen.get(spec.id) ?? 0;
    seen.set(spec.id, before + 1);
    const isTrick = spec.isTrick ?? false;
    const points = toTens(accidentPoints(spec, amount) * repeat(before).worth);
    return { kind: isTrick ? 'trick' : 'crash', label: spec.name, points, isLanded: isTrick, startS, endS: Math.max(endS, startS + 0.8), distanceMeters };
  });
}

const sum = (lines: readonly ScoreEntry[]): number => lines.reduce((n, l) => n + l.points, 0);

/** A trick is worth this for its first full turn, and this for every other. */
const FIRST_TURN = 500;
const NEXT_TURN = 600;
/** One trick is never worth more than a whole clean jump. */
const TRICK_MOST = 3000;
/** Flying a long way without turning over. */
const BIG_AIR = 150;

function trickPoints({ turns }: Trick): number {
  return turns > 0 ? Math.min(TRICK_MOST, FIRST_TURN * Math.min(1, turns) + NEXT_TURN * Math.max(0, turns - 1)) : BIG_AIR;
}

/** Each trick with what it is worth by now. */
function worthOf(tricks: readonly Trick[]): (Trick & { points: number; note: string })[] {
  const seen = new Map<string, number>();
  return tricks.map((trick) => {
    const { worth, note } = repeat(seen.get(trick.name) ?? 0);
    seen.set(trick.name, (seen.get(trick.name) ?? 0) + 1);
    return { ...trick, points: toTens(trickPoints(trick) * worth), note };
  });
}

export function trickEntries(tricks: readonly Trick[]): ScoreEntry[] {
  return worthOf(tricks)
    .filter((t) => t.points > 0)
    .map(({ name, turns, airSeconds, points, note }) => ({
      kind: 'trick', id: name, what: name, points,
      why: `${turns > 0 ? 'Done on purpose, and landed.' : `${airSeconds.toFixed(1)} s without touching anything.`}${note}`,
    }));
}
