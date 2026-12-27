import type { StageReport } from '../shared/contract.ts';
import { toTens, type ScoreEntry } from './score-chain.ts';

/** What getting down a course is worth. */
export const DRIVE = {
  /** The whole way; a share of it for less. */
  distance: 2000,
  /** With the machine, and whoever is on it. */
  arrived: 1000,
  /** For a car without a mark on it. Falls off faster than the damage grows. */
  condition: 2500,
  /** Less than `CLEAN_PERCENT` totaled. */
  noClaims: 500,
  /** At `FAST_KMH` on average, start to finish. Nothing at `SLOW_KMH`. */
  pace: 1000,
} as const;

const CLEAN_PERCENT = 5;
/** Nobody comes down from up there without a scratch. */
const SOFT_PERCENT = 12;
const SLOW_KMH = 35;
const FAST_KMH = 95;

/** And what each part of a jump is worth. */
export const JUMP = {
  /** Shared out over the targets, so forty cars and nine piers are worth the same. */
  allTargets: 2000,
  cleanSweep: 1000,
  /** Flying as far as the landing, and for every metre beyond. */
  distance: 800,
  perExtraMeter: 2,
  extraMost: 300,
  /** Share of a target's worth for one skipped over after touching down. */
  bounced: 0.5,
  onWheels: 500,
  survived: 750,
  /** Survivors only. */
  condition: 2000,
  /** Less than `SOFT_PERCENT` totaled. */
  softLanding: 500,
} as const;

export interface CourseRun {
  isFinished: boolean;
  distanceMeters: number;
  lengthMeters: number;
  elapsedSeconds: number;
  /** As it crossed the line. */
  totaledPercent: number;
}

class Lines {
  readonly list: ScoreEntry[] = [];

  add(id: string, what: string, points: number, why: string): void {
    const rounded = toTens(points);
    if (rounded > 0) this.list.push({ kind: 'drive', id, what, points: rounded, why });
  }
}

const inOnePiece = (percent: number): number => Math.max(0, 1 - percent / 100) ** 2;
const figure = (n: number): string => Math.round(n).toLocaleString('en-US');
/** Rounded so that a scratch never reads as none, nor a wreck as whole. */
const percent = (n: number): string => (n > 0 && n < 1 ? 'under 1' : String(Math.round(n)));

export function courseLines({ isFinished, distanceMeters, lengthMeters, elapsedSeconds, totaledPercent }: CourseRun): ScoreEntry[] {
  const lines = new Lines();
  const share = isFinished ? 1 : Math.min(1, Math.max(0, distanceMeters / Math.max(1, lengthMeters)));
  lines.add('distance', isFinished ? 'All the way down' : `${figure(distanceMeters)} m down the road`, DRIVE.distance * share, `The whole ${figure(lengthMeters)} m is worth ${figure(DRIVE.distance)}.`);
  if (!isFinished) return lines.list;
  lines.add('arrived', 'Across the line', DRIVE.arrived, 'Everybody and everything got there.');
  lines.add('condition', 'What is left of it', DRIVE.condition * inOnePiece(totaledPercent), `${percent(totaledPercent)}% totaled. Every dent costs points.`);
  if (totaledPercent < CLEAN_PERCENT) lines.add('no_claims', 'No-claims bonus', DRIVE.noClaims, `Less than ${CLEAN_PERCENT}% totaled at the line.`);
  const kmh = (lengthMeters / Math.max(1, elapsedSeconds)) * 3.6;
  lines.add('pace', 'In a hurry', DRIVE.pace * Math.min(1, Math.max(0, (kmh - SLOW_KMH) / (FAST_KMH - SLOW_KMH))), `${Math.round(kmh)} km/h on average, start to finish.`);
  return lines.list;
}

/** With no right way up there is nothing to drive, it just keeps going. */
export function jumpLines(report: StageReport, spanMeters: number, totaledPercent: number, hasRightWayUp = true): ScoreEntry[] {
  const { stage, cleared, isCleanSweep, bounced, jumpMeters, hasLandedOnWheels, hasSurvived } = report;
  const lines = new Lines();
  const { one, many } = stage.unit;
  const each = JUMP.allTargets / stage.count;
  lines.add('cleared', `Cleared ${cleared} of ${stage.count} ${many}`, each * cleared, `${figure(each)} for every ${one} flown over.`);
  if (isCleanSweep) lines.add('clean_sweep', 'Clean sweep', JUMP.cleanSweep, `Not one of the ${many} left.`);
  lines.add('bounced', `Bounced over ${bounced} more`, each * JUMP.bounced * bounced, 'Half price after touching down.');
  const extra = Math.min(JUMP.extraMost, JUMP.perExtraMeter * Math.max(0, jumpMeters - spanMeters));
  lines.add('flight', `Flew ${figure(jumpMeters)} m`, JUMP.distance * Math.min(1, jumpMeters / spanMeters) + extra, 'From the end of the ramp to the first thing touched.');
  if (hasLandedOnWheels) lines.add('on_wheels', 'Landed on the wheels', JUMP.onWheels, 'That is what they are for.');
  if (hasSurvived) {
    if (hasRightWayUp) lines.add('survived', 'Drove away', JUMP.survived, 'Right way up, and still going.');
    else lines.add('survived', 'Rolled away', JUMP.survived, 'No right way up, and still going.');
    lines.add('condition', 'What is left of it', JUMP.condition * inOnePiece(totaledPercent), `${percent(totaledPercent)}% totaled. Every dent costs points.`);
    if (hasLandedOnWheels && totaledPercent < SOFT_PERCENT) lines.add('soft_landing', 'No-claims bonus', JUMP.softLanding, `Less than ${SOFT_PERCENT}% totaled after a flight like that.`);
  }
  return lines.list;
}
