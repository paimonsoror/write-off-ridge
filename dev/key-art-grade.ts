import type { Layer } from './key-art-stage.ts';

const encode = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const clamp = (v: number): number => Math.min(1, Math.max(0, v));

/** Print grade: deeper shadows, warmer lights, a little more colour. Input and output 0..1 display values. */
function grade(r: number, g: number, b: number): [number, number, number] {
  const curve = (c: number): number => {
    const x = clamp(c);
    return x + 0.13 * (x * x * (3 - 2 * x) - x) * 1.6 - 0.012 * (1 - x);
  };
  let [cr, cg, cb] = [curve(r), curve(g), curve(b)];
  const luma = 0.299 * cr + 0.587 * cg + 0.114 * cb;
  const s = 1.02;
  [cr, cg, cb] = [luma + (cr - luma) * s, luma + (cg - luma) * s, luma + (cb - luma) * s];
  const warm = 0.022 * luma;
  return [cr + warm, cg + warm * 0.3, cb - warm + 0.014 * (1 - luma)];
}

/** Turns the studio's averaged light into a finished picture. */
export function develop(light: Float32Array, width: number, height: number, layer: Layer, mirror: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(width, height);
  const { data } = image;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = ((height - 1 - y) * width + x) * 4;
      const to = (y * width + (mirror ? width - 1 - x : x)) * 4;
      let r: number;
      let g: number;
      let b: number;
      const a = light[from + 3]!;
      if (layer === 'cars') {
        const k = a > 1e-3 ? 1 / a : 0;
        [r, g, b] = [light[from]! * k, light[from + 1]! * k, light[from + 2]! * k];
      } else [r, g, b] = [encode(light[from]!), encode(light[from + 1]!), encode(light[from + 2]!)];
      const [cr, cg, cb] = grade(r, g, b);
      data[to] = clamp(cr) * 255;
      data[to + 1] = clamp(cg) * 255;
      data[to + 2] = clamp(cb) * 255;
      data[to + 3] = layer === 'cars' ? clamp(a) * 255 : 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  if (layer === 'cars') return canvas;

  // Highlights bleed a little, as through a real lens.
  const glow = document.createElement('canvas');
  glow.width = width >> 2;
  glow.height = height >> 2;
  const soft = glow.getContext('2d')!;
  soft.filter = `brightness(0.75) contrast(2.6) blur(${width / 260}px)`;
  soft.drawImage(canvas, 0, 0, glow.width, glow.height);
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 0.16;
  ctx.drawImage(glow, 0, 0, width, height);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  return canvas;
}
