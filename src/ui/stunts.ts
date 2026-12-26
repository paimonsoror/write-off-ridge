import type { StuntEvent } from '../shared/contract.ts';

export type StuntResult = 'landed' | 'missed' | 'crash';

export const RESULT_WORDS: Readonly<Record<StuntResult, string>> = {
  landed: 'Landed',
  missed: 'Not landed',
  crash: 'Crash',
};

export function stuntResult(stunt: StuntEvent): StuntResult {
  if (stunt.kind === 'crash') return 'crash';
  return stunt.isLanded ? 'landed' : 'missed';
}

/** How the claim form words it. A crash's label already says how it ended. */
export function incidentText(stunt: StuntEvent): string {
  const result = stuntResult(stunt);
  return result === 'crash' ? stunt.label : `${stunt.label}, ${RESULT_WORDS[result].toLowerCase()}`;
}

/** A result always stays up this long, even if the next stunt has already begun. */
const RESULT_MIN_MS = 1300;
const RESULT_HOLD_MS = 2800;

export type StuntView = { mode: 'none' } | { mode: 'live'; label: string } | { mode: 'result'; stunt: StuntEvent };

const NONE: StuntView = { mode: 'none' };

/**
 * Decides what the stunt sign shows. Returns the same object until something changes, so the HUD
 * can compare by identity and skip the frame.
 */
export class StuntFeed {
  private seen: StuntEvent | null = null;
  private resultAt = -Infinity;
  private result: StuntView = NONE;
  private live: StuntView = NONE;

  reset(): void {
    this.seen = null;
    this.resultAt = -Infinity;
    this.result = this.live = NONE;
  }

  update(liveStunt: string | null, lastStunt: StuntEvent | null, nowMs: number): StuntView {
    if (lastStunt !== this.seen) {
      this.seen = lastStunt;
      if (lastStunt) {
        this.result = { mode: 'result', stunt: lastStunt };
        this.resultAt = nowMs;
      }
    }
    if (!liveStunt) this.live = NONE;
    else if (this.live.mode !== 'live' || this.live.label !== liveStunt) this.live = { mode: 'live', label: liveStunt };

    const age = nowMs - this.resultAt;
    if (age < RESULT_MIN_MS || (age < RESULT_HOLD_MS && this.live === NONE)) return this.result;
    return this.live;
  }
}
