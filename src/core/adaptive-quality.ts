interface Resizable {
  getPixelRatio(): number;
  setPixelRatio(ratio: number): void;
}

/** What can be left out of the picture before it gets coarser, a little more with every step. */
export interface Sparing {
  readonly steps: number;
  /** 0 leaves nothing out. */
  use(step: number): void;
}

interface Level {
  readonly ratio: number;
  readonly spared: number;
}

const STEPS = [1.5, 1.25, 1, 0.85, 0.7];
const WINDOW_FRAMES = 90;
const SLOW_FRAME_MS = 18.5;
/** Far off: one step would not be enough. */
const VERY_SLOW_FRAME_MS = 23;
/** A frame this long was shown twice. A few of them already feel rough, though the average hardly moves. */
const MISSED_FRAME_MS = 25;
const MAX_MISSED = 6;
/** After this many failed attempts at a sharper picture, the machine has made its point. */
const MAX_FAILED_TRIES = 2;

/**
 * Lowers render resolution when frames run long, after leaving out whatever it may. Mid-run it only steps down, to avoid visible
 * hunting; between runs it tries one step back up, in case something else was busy at the time.
 */
export class AdaptiveQuality {
  private readonly renderer: Resizable;
  private readonly onChange: () => void;
  private readonly sparing: Sparing | null;
  /** From the best picture to the quickest. */
  private readonly levels: readonly Level[];
  private at = 0;
  private isTrying = false;
  private failedTries = 0;
  private frames = 0;
  private missed = 0;
  private elapsedMs = 0;
  /** Average frame time over the last full window. */
  averageMs = 0;

  constructor(renderer: Resizable, onChange: () => void, sparing: Sparing | null = null) {
    this.renderer = renderer;
    this.onChange = onChange;
    this.sparing = sparing;
    const current = renderer.getPixelRatio();
    const ratios = STEPS.slice(Math.max(0, STEPS.findIndex((s) => s <= current)));
    const steps = sparing?.steps ?? 0;
    this.levels = [
      ...Array.from({ length: steps }, (_, spared) => ({ ratio: ratios[0]!, spared })),
      ...ratios.map((ratio) => ({ ratio, spared: steps })),
    ];
  }

  /** How far down it had to go, 0 = not at all. Setting it starts from there, for a machine that is known to need it. */
  get level(): number {
    return this.at;
  }

  set level(level: number) {
    const known = Number.isInteger(level) ? Math.min(this.levels.length - 1, Math.max(0, level)) : 0;
    if (known !== this.at) this.setLevel(known);
  }

  /** Call as a run starts. */
  startRun(): void {
    this.frames = this.missed = 0;
    this.elapsedMs = 0;
    this.isTrying = this.at > 0 && this.failedTries < MAX_FAILED_TRIES;
    if (this.isTrying) this.setLevel(this.at - 1);
  }

  sample(frameMs: number): void {
    // Tab switches and loading hitches say nothing about steady-state cost.
    if (frameMs > 120) return;
    this.elapsedMs += frameMs;
    if (frameMs > MISSED_FRAME_MS) this.missed++;
    if (++this.frames < WINDOW_FRAMES) return;
    this.averageMs = this.elapsedMs / this.frames;
    const isSlow = this.averageMs > SLOW_FRAME_MS || this.missed >= MAX_MISSED;
    this.frames = this.missed = 0;
    this.elapsedMs = 0;
    if (isSlow && this.at < this.levels.length - 1) {
      if (this.isTrying) this.failedTries++;
      this.isTrying = false;
      this.setLevel(Math.min(this.levels.length - 1, this.at + (this.averageMs > VERY_SLOW_FRAME_MS ? 2 : 1)));
    }
  }

  private setLevel(level: number): void {
    const before = this.levels[this.at]!;
    const { ratio, spared } = this.levels[level]!;
    this.at = level;
    if (spared !== before.spared) this.sparing?.use(spared);
    if (ratio === before.ratio) return;
    this.renderer.setPixelRatio(ratio);
    this.onChange();
  }
}
