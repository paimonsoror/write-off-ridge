/** Everywhere there is to crash: the way down, and every jump. */
import type { StageChoice, StageRecord, StageSpec } from '../shared/contract.ts';
import { STAGES } from '../stages/plans.ts';
import { metres } from './format.ts';
import { speedNeeded, stageGap } from './stage-sketch.ts';

export interface Place {
  /** Null for the downhill run. */
  id: string | null;
  kind: 'run' | 'jump';
  name: string;
  facts(choice: StageChoice): string;
  brief: string;
  /** What there is to clear, and roughly how fast to leave the ramp for all of it. */
  jump: { count: number; minimumKmh: number } | null;
  /** The best so far, or null for somewhere new. `isSwept`: there is nothing left to clear. */
  best(choice: StageChoice): { text: string; cleared: number; isSwept: boolean } | null;
}

function downhillBest({ bestMeters, bestTotaled }: StageChoice['downhill']): string | null {
  if (bestTotaled !== null) return `Down, ${bestTotaled.toFixed(1)}% totaled`;
  return bestMeters === null ? null : `Best ${metres(bestMeters)}`;
}

const DOWNHILL: Place = {
  id: null,
  kind: 'run',
  name: 'Downhill run',
  facts: ({ downhill }) => `${(downhill.lengthMeters / 1000).toFixed(1)} km, all of it steep`,
  jump: null,
  brief: 'Ramps, gaps, bumps and pillars. The finish is at the bottom, in theory.',
  best({ downhill }) {
    const text = downhillBest(downhill);
    return text === null ? null : { text, cleared: 0, isSwept: false };
  },
};

function jumpBest({ count }: StageSpec, record: StageRecord | undefined): ReturnType<Place['best']> {
  if (!record) return null;
  const isSwept = record.cleared >= count;
  return { text: isSwept ? 'Clean sweep' : `Best ${record.cleared} of ${count}`, cleared: record.cleared, isSwept };
}

export const PLACES: readonly Place[] = [
  DOWNHILL,
  ...STAGES.map((stage): Place => {
    const { id, name, brief, count, unit } = stage;
    const targets = `${count} ${unit.many}`;
    return {
      id,
      kind: 'jump',
      name,
      brief,
      facts: () => `${targets}, ${stageGap(id)} m`,
      jump: { count, minimumKmh: Math.round(speedNeeded(id) / 10) * 10 },
      best: ({ records }) => jumpBest(stage, records[id]),
    };
  }),
];
export const JUMPS = PLACES.filter(({ kind }) => kind === 'jump');

export const findPlace = (id: string | null): Place => PLACES.find((place) => place.id === id) ?? DOWNHILL;
