import { SCHEMES } from '../touch/steering.ts';
import type { SchemeId } from '../touch/steering.ts';

const KEY = 'write-off-ridge:phone';

interface Saved {
  scheme: SchemeId;
  /** How far down the picture had to go last time. A slow phone starts there instead of finding out again. */
  quality: number;
  /** Runs started since the way of steering was last chosen. The first few come with a hint. */
  runs: number;
  /** The same for machines that are nothing but a wheel: they do something else in the air. */
  rollerRuns: number;
}

/** What only a phone has to remember. Records and the last machine are in the same save as on a computer. */
export class Prefs {
  private readonly data: Saved = { scheme: 'slide', quality: 0, runs: 0, rollerRuns: 0 };

  constructor() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null;
      if (SCHEMES.some(({ id }) => id === raw?.scheme)) this.data.scheme = raw!.scheme!;
      for (const key of ['quality', 'runs', 'rollerRuns'] as const) if (Number.isInteger(raw?.[key])) this.data[key] = raw![key]!;
    } catch {
      // Private mode or bad JSON: start fresh.
    }
  }

  get<K extends keyof Saved>(key: K): Saved[K] {
    return this.data[key];
  }

  set<K extends keyof Saved>(key: K, value: Saved[K]): void {
    if (this.data[key] === value) return;
    this.data[key] = value;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      // Storage unavailable; good for this visit only.
    }
  }
}
