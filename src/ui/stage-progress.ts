import type { StageProgress, StageSpec } from '../shared/contract.ts';
import { jumpLength, metres } from './format.ts';

export type SignState = 'ramp' | 'flight' | 'final' | 'swept';

export interface ProgressView {
  state: SignState;
  figure: number;
  unit: string;
  metres: string;
  remark: string;
}

/** What the jump sign says at each moment. `lipKmh` is the speed at which it left the ramp. */
export function describeProgress(progress: StageProgress, stage: StageSpec, speedKmh: number, lipKmh: number): ProgressView {
  const { phase, toLipMeters, cleared, jumpMeters } = progress;
  // An attempt can end without ever reaching the lip.
  if (phase === 'in_run' || (phase === 'over' && jumpMeters <= 0)) {
    return { state: 'ramp', figure: speedKmh, unit: 'km/h', metres: `${metres(toLipMeters)} to the lip`, remark: stage.name };
  }
  const count = { figure: cleared, unit: `of ${stage.count} ${stage.unit.many}`, metres: jumpLength(jumpMeters) };
  if (phase === 'flight') return { state: 'flight', ...count, remark: `Left the ramp at ${lipKmh} km/h` };
  if (cleared >= stage.count) return { state: 'swept', ...count, remark: 'Clean sweep' };
  return { state: 'final', ...count, remark: cleared === 0 ? 'Not one' : 'Final count' };
}
