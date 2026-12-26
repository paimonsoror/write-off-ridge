/** Speed lines and cut-outs: what is drawn on the picture rather than in the scene. */

export interface Streaks {
  count: number;
  /** Metres. */
  length: number;
  /** Half width and half height of the tube they fill around the path, in metres. */
  spread: readonly [number, number];
  /** Metres behind the middle of the car where they start. */
  gap?: number;
  /** Thickness, 1 = about a hundredth of the picture height at the front. */
  weight?: number;
}

export type Point = readonly [x: number, y: number];
export type Ctx = CanvasRenderingContext2D;

const INK = '#0a1f1b';

export function canvasOf(width: number, height: number): [HTMLCanvasElement, Ctx] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  return [canvas, ctx];
}

/** One brush stroke: fat just after it lands, tapering to nothing. */
function stroke(ctx: Ctx, [x0, y0]: Point, [x1, y1]: Point, width: number, color: string): void {
  const length = Math.hypot(x1 - x0, y1 - y0) || 1;
  const [nx, ny] = [(-(y1 - y0) / length) * width * 0.5, ((x1 - x0) / length) * width * 0.5];
  const at = (t: number, side: number): Point => [x0 + (x1 - x0) * t + nx * side, y0 + (y1 - y0) * t + ny * side];
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(...at(0.06, 1), ...at(0.2, 0.92));
  ctx.lineTo(x1, y1);
  ctx.lineTo(...at(0.2, -0.92));
  ctx.quadraticCurveTo(...at(0.06, -1), x0, y0);
  ctx.fill();
}

/** `lines` run from just behind the car to where they end, on the picture. */
export function drawStreaks(ctx: Ctx, lines: readonly (readonly [Point, Point])[], weight: number): void {
  const unit = (ctx.canvas.height / 100) * weight;
  lines.forEach(([from, to], i) => {
    const width = unit * (0.35 + 0.65 * ((i * 0.618) % 1));
    if (i % 4 === 3) stroke(ctx, from, to, width * 0.7, INK);
    else {
      stroke(ctx, from, to, width + unit * 0.42, INK);
      stroke(ctx, from, to, width, '#fdfbf2');
    }
  });
}

/** The same picture on black and on white paper gives what is drawn and how much of the paper it covers, ink included. */
export function cutOut(onBlack: HTMLCanvasElement, onWhite: HTMLCanvasElement): HTMLCanvasElement {
  const { width, height } = onBlack;
  const [canvas, ctx] = canvasOf(width, height);
  const [dark, light] = [onBlack, onWhite].map((c) => c.getContext('2d')!.getImageData(0, 0, width, height).data) as [Uint8ClampedArray, Uint8ClampedArray];
  const image = ctx.createImageData(width, height);
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const cover = 255 - Math.max(light[i]! - dark[i]!, light[i + 1]! - dark[i + 1]!, light[i + 2]! - dark[i + 2]!);
    if (cover < 4) continue;
    for (let k = 0; k < 3; k++) data[i + k] = (dark[i + k]! * 255) / cover;
    data[i + 3] = cover;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
