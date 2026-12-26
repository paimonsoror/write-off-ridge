import type { WebGLRenderer } from 'three';

const STEPS = [1.5, 1.25, 1, 0.85, 0.7];
const WINDOW_FRAMES = 90;
const SLOW_FRAME_MS = 18.5;

/** Lowers render resolution when frames run long. Only steps down, to avoid visible hunting. */
export class AdaptiveQuality {
  private readonly renderer: WebGLRenderer;
  private readonly onChange: () => void;
  private level: number;
  private frames = 0;
  private elapsedMs = 0;
  /** Average frame time over the last full window. */
  averageMs = 0;

  constructor(renderer: WebGLRenderer, onChange: () => void) {
    this.renderer = renderer;
    this.onChange = onChange;
    const current = renderer.getPixelRatio();
    this.level = Math.max(0, STEPS.findIndex((s) => s <= current));
  }

  sample(frameMs: number): void {
    // Tab switches and loading hitches say nothing about steady-state cost.
    if (frameMs > 120) return;
    this.elapsedMs += frameMs;
    if (++this.frames < WINDOW_FRAMES) return;
    this.averageMs = this.elapsedMs / this.frames;
    this.frames = 0;
    this.elapsedMs = 0;
    if (this.averageMs > SLOW_FRAME_MS && this.level < STEPS.length - 1) {
      this.level++;
      this.renderer.setPixelRatio(STEPS[this.level]!);
      this.onChange();
    }
  }
}
