import { grainPixels } from './grain-pixels.ts';
import type { GrainPixels } from './grain-pixels.ts';

let early: Promise<GrainPixels> | null = null;

/** Start painting on another processor core, long before anybody asks. The game does this while it is still downloading. */
export function prepareGrain(): void {
  early ??= new Promise((resolve) => {
    try {
      const worker = new Worker(new URL('./grain-worker.ts', import.meta.url), { type: 'module' });
      const finish = (pixels: GrainPixels): void => {
        worker.terminate();
        resolve(pixels);
      };
      worker.onmessage = ({ data }: MessageEvent<GrainPixels>) => finish(data);
      worker.onerror = () => finish(grainPixels());
    } catch {
      resolve(grainPixels());
    }
  });
}

/** Straight away, unless somebody is already painting. */
export const takeGrain = (): GrainPixels | Promise<GrainPixels> => early ?? grainPixels();
