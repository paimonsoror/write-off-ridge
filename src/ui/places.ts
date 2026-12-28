/** Everywhere there is to crash: every way down, every jump, and where it is the whole idea. */
import type { BoardEntry } from '../core/leaderboard.ts';
import { CRASH_PLANS } from '../crash/plan.ts';
import type { DownhillBest, StageChoice, StageRecord, StageSpec } from '../shared/contract.ts';
import { STAGES } from '../stages/plans.ts';
import type { CourseSpec } from '../track/course-spec.ts';
import { COURSES } from '../track/courses/index.ts';
import { group, metres } from './format.ts';
import { speedNeeded, stageGap } from './stage-sketch.ts';

export interface Place {
  /** Null for the first downhill course, where the garage stands. */
  id: string | null;
  name: string;
  facts: string;
  brief: string;
  /** What the sky is doing on a downhill course, and its colour. */
  sky?: { sign: CourseSpec['sign']; color: string };
  /** What there is to clear, and roughly how fast to leave the ramp for all of it. */
  jump?: { count: number; minimumKmh: number };
  /** The best so far, or null for somewhere new. `isSwept`: there is nothing left to clear. */
  best(choice: StageChoice): { text: string; cleared: number; isSwept: boolean } | null;
}

function runBest(best: DownhillBest | undefined): ReturnType<Place['best']> {
  if (!best || best.bestMeters === null) return null;
  const text = best.bestTotaled === null ? `Best ${metres(best.bestMeters)}` : `Down, ${best.bestTotaled.toFixed(1)}% totaled`;
  return { text, cleared: 0, isSwept: false };
}

function jumpBest({ count }: StageSpec, record: StageRecord | undefined): ReturnType<Place['best']> {
  if (!record) return null;
  const isSwept = record.cleared >= count;
  return { text: isSwept ? 'Clean sweep' : `Best ${record.cleared} of ${count}`, cleared: record.cleared, isSwept };
}

export const RUNS: readonly Place[] = COURSES.map(({ id, name, brief, sign, forecast, lengthM, sky }, i) => ({
  id: i === 0 ? null : id,
  name,
  brief,
  sky: { sign, color: `#${sky.middle.toString(16).padStart(6, '0')}` },
  facts: `${(lengthM / 1000).toFixed(1)}\u00a0km. ${forecast}.`,
  best: ({ downhill, courses }) => runBest(i === 0 ? downhill : courses?.[id]),
}));

export const JUMPS: readonly Place[] = STAGES.map((stage) => {
  const { id, name, brief, count, unit } = stage;
  return {
    id,
    name,
    brief,
    facts: `${count}\u00a0${unit.many}, ${stageGap(id)}\u00a0m`,
    jump: { count, minimumKmh: Math.round(speedNeeded(id) / 10) * 10 },
    best: ({ records }) => jumpBest(stage, records[id]),
  };
});

export const TESTS: readonly Place[] = CRASH_PLANS.map(({ spec: { id, name, brief, rounds }, forms }) => ({
  id,
  name,
  brief,
  facts: `${rounds}\u00a0rounds, ${forms.length}\u00a0forms, one airbag each`,
  best: ({ crashes }) => {
    const record = crashes?.[id];
    return record ? { text: `Best ${group(record.points)}`, cleared: 0, isSwept: false } : null;
  },
}));

export const PLACES: readonly Place[] = [...RUNS, ...JUMPS, ...TESTS];

export const findPlace = (id: string | null): Place => PLACES.find((place) => place.id === id) ?? RUNS[0]!;

/** The ten best at a place. The first course has no id here, but it has one on the board. */
export const boardAt = (choice: StageChoice, id: string | null): readonly BoardEntry[] => choice.board?.(id ?? COURSES[0]!.id) ?? [];
