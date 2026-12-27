interface Resizable {
  getPixelRatio(): number;
  setPixelRatio(ratio: number): void;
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
 * Lowers render resolution when frames run long. Mid-run it only steps down, to avoid visible
 * hunting; between runs it tries one step back up, in case something else was busy at the time.
 */
export class AdaptiveQuality {
  private readonly renderer: Resizable;
  private readonly onChange: () => void;
  private readonly best: number;
  private level: number;
  private isTrying = false;
  private failedTries = 0;
  private frames = 0;
  private missed = 0;
  private elapsedMs = 0;
  /** Average frame time over the last full window. */
  averageMs = 0;

  constructor(renderer: Resizable, onChange: () => void) {
    this.renderer = renderer;
    this.onChange = onChange;
    const current = renderer.getPixelRatio();
    this.level = this.best = Math.max(0, STEPS.findIndex((s) => s <= current));
  }

  /** Call as a run starts. */
  startRun(): void {
    this.frames = this.missed = 0;
    this.elapsedMs = 0;
    this.isTrying = this.level > this.best && this.failedTries < MAX_FAILED_TRIES;
    if (this.isTrying) this.setLevel(this.level - 1);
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
    if (isSlow && this.level < STEPS.length - 1) {
      if (this.isTrying) this.failedTries++;
      this.isTrying = false;
      this.setLevel(Math.min(STEPS.length - 1, this.level + (this.averageMs > VERY_SLOW_FRAME_MS ? 2 : 1)));
    }
  }

  private setLevel(level: number): void {
    this.level = level;
    this.renderer.setPixelRatio(STEPS[level]!);
    this.onChange();
  }
}
