import { grainPixels } from './grain-pixels.ts';

const pixels = grainPixels();
self.postMessage(pixels, { transfer: [pixels.grain.buffer, pixels.rock.buffer, pixels.leaf.buffer] });
