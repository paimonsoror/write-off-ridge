/** Everywhere there is to crash: the way down, and every jump. */
import type { StageChoice, StageRecord, StageSpec } from '../shared/contract.ts';
import { STAGES } from '../stages/plans.ts';
import { metres } from './format.ts';
import { stageGap } from './stage-sketch.ts';

export interface Place {
  /** Null for the downhill run. */
  id: string | null;
  kind: 'run' | 'jump';
  name: string;
  /** For the ticket in the garage, where there is only room for a few words. */
  gist: string;
  facts(choice: StageChoice): string;
  brief: string;
  /** The best so far, or null for somewhere new. `isSwept`: there is nothing left to clear. */
  best(choice: StageChoice): { text: string; isSwept: boolean } | null;
}

function downhillBest({ bestMeters, bestTotaled }: StageChoice['downhill']): string | null {
  if (bestTotaled !== null) return `Down, ${bestTotaled.toFixed(1)}% totaled`;
  return bestMeters === null ? null : `Best ${metres(bestMeters)}`;
}

const DOWNHILL: Place = {
  id: null,
  kind: 'run',
  name: 'Downhill run',
  gist: 'All of it steep',
  facts: ({ downhill }) => `${(downhill.lengthMeters / 1000).toFixed(1)} km, all of it steep`,
  brief: 'Ramps, gaps, bumps and pillars. The finish is at the bottom, in theory.',
  best({ downhill }) {
    const text = downhillBest(downhill);
    return text === null ? null : { text, isSwept: false };
  },
};

function jumpBest({ count }: StageSpec, record: StageRecord | undefined): ReturnType<Place['best']> {
  if (!record) return null;
  const isSwept = record.cleared >= count;
  return { text: isSwept ? 'Clean sweep' : `Best ${record.cleared} of ${count}`, isSwept };
}

export const PLACES: readonly Place[] = [
  DOWNHILL,
  ...STAGES.map((stage): Place => {
    const { id, name, brief, count, unit } = stage;
    const targets = `${count} ${unit.many}`;
    return { id, kind: 'jump', name, brief, gist: `Jump ${targets}`, facts: () => `${targets}, ${stageGap(id)} m`, best: ({ records }) => jumpBest(stage, records[id]) };
  }),
];
export const JUMPS = PLACES.filter(({ kind }) => kind === 'jump');

export const findPlace = (id: string | null): Place => PLACES.find((place) => place.id === id) ?? DOWNHILL;
