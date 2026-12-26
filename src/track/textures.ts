import * as THREE from 'three';
import { clamp, createRng, noise2 } from './rng.ts';
import type { Rng } from './rng.ts';

/** Every texture is painted here on canvas; nothing is loaded. */

type Ctx = CanvasRenderingContext2D;

export const RED = '#e2251f';
export const YELLOW = '#ffc91a';
export const INK = '#15181f';
export const NAVY = '#12284c';
export const PAPER = '#fcfcfa';
const DISPLAY_FONT = 'Impact, "Arial Narrow Bold", "Arial Black", "Liberation Sans Narrow", sans-serif';

function canvas(width: number, height: number): { element: HTMLCanvasElement; ctx: Ctx } {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  const ctx = element.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas is unavailable');
  return { element, ctx };
}

function toTexture(element: HTMLCanvasElement, anisotropy: number, repeat: 'both' | 'none' | 'x' = 'both'): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = repeat === 'none' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  texture.wrapT = repeat === 'both' ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.anisotropy = anisotropy;
  return texture;
}

/**
 * Fine speckle plus soft tileable blotches, `amount` and `blotch` in 0..255 steps. Both are
 * painted from small tiles, which is far quicker than touching every pixel of a big sheet.
 */
function grain(ctx: Ctx, rng: Rng, amount: number, blotch: number, cells: number): void {
  const { width, height } = ctx.canvas;
  const speck = canvas(256, 256);
  const speckImage = speck.ctx.createImageData(256, 256);
  for (let i = 0; i < speckImage.data.length; i += 4) {
    const k = rng.next() - 0.5;
    const tone = k > 0 ? 255 : 0;
    speckImage.data[i] = tone;
    speckImage.data[i + 1] = tone;
    speckImage.data[i + 2] = tone;
    speckImage.data[i + 3] = Math.abs(k) * amount * 2;
  }
  speck.ctx.putImageData(speckImage, 0, 0);
  if (blotch > 0) {
    const seed = Math.floor(rng.range(1, 9999));
    const rows = Math.max(2, Math.round((cells * height) / width));
    const soft = canvas(cells * 8, rows * 8);
    const image = soft.ctx.createImageData(cells * 8, rows * 8);
    for (let y = 0; y < rows * 8; y++) {
      for (let x = 0; x < cells * 8; x++) {
        const u = x / 8;
        const v = y / 8;
        const fu = u / cells;
        const fv = v / rows;
        // Cross-fade with the same noise one tile over, so the edges meet.
        const top = noise2(u, v, seed) * (1 - fu) + noise2(u - cells, v, seed) * fu;
        const bottom = noise2(u, v - rows, seed) * (1 - fu) + noise2(u - cells, v - rows, seed) * fu;
        const k = top * (1 - fv) + bottom * fv;
        const i = (y * cells * 8 + x) * 4;
        const tone = k > 0 ? 255 : 0;
        image.data[i] = tone;
        image.data[i + 1] = tone;
        image.data[i + 2] = tone;
        image.data[i + 3] = Math.abs(k) * blotch * 2;
      }
    }
    soft.ctx.putImageData(image, 0, 0);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(soft.element, 0, 0, width, height);
  }
  const pattern = ctx.createPattern(speck.element, 'repeat');
  if (pattern) {
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, width, height);
  }
}

const BRUSH = '#0c1a18';

/** One stroke of a loaded brush: swells in the middle, frays to nothing, never quite straight. */
function brush(ctx: Ctx, rng: Rng, points: readonly (readonly [number, number])[], width: number, color = BRUSH): void {
  const last = points.length - 1;
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  points.forEach(([x, y], i) => {
    const [ax, ay] = points[Math.max(0, i - 1)]!;
    const [bx, by] = points[Math.min(last, i + 1)]!;
    const length = Math.hypot(bx - ax, by - ay) || 1;
    const swell = Math.sin(Math.PI * (0.12 + 0.86 * (i / last))) * rng.range(0.6, 1.2);
    const half = (width / 2) * Math.max(0.12, swell);
    left.push([x - ((by - ay) / length) * half, y + ((bx - ax) / length) * half]);
    right.unshift([x + ((by - ay) / length) * half, y - ((bx - ax) / length) * half]);
  });
  ctx.fillStyle = color;
  ctx.beginPath();
  for (const [x, y] of [...left, ...right]) ctx.lineTo(x, y);
  ctx.closePath();
  ctx.fill();
}

/** A wandering line from one point to another, as brush points. */
function wander(rng: Rng, x0: number, y0: number, x1: number, y1: number, drift: number, steps = 8): [number, number][] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const loose = i === 0 || i === steps ? 0 : drift;
    return [x0 + (x1 - x0) * t + rng.range(-loose, loose), y0 + (y1 - y0) * t + rng.range(-loose, loose)];
  });
}

/** A patch of short parallel strokes, longest in the middle. */
function hatch(ctx: Ctx, rng: Rng, x: number, y: number, length: number, count: number, pitch: number, angle: number, width: number, color = BRUSH): void {
  const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
  for (let i = 0; i < count; i++) {
    const off = (i - (count - 1) / 2) * pitch;
    const reach = length * (0.45 + 0.55 * Math.sin(Math.PI * ((i + 0.5) / count))) * rng.range(0.7, 1.15) * 0.5;
    const [cx, cy] = [x - dy * off, y + dx * off];
    brush(ctx, rng, wander(rng, cx - dx * reach, cy - dy * reach, cx + dx * reach, cy + dy * reach, width * 0.3, 4), width * rng.range(0.7, 1.2), color);
  }
}

/** Ink round a straight-edged shape, each side its own stroke, overshooting the corners a little. */
function inkOutline(ctx: Ctx, rng: Rng, corners: readonly (readonly [number, number])[], width: number, color = BRUSH): void {
  corners.forEach(([x0, y0], i) => {
    const [x1, y1] = corners[(i + 1) % corners.length]!;
    const length = Math.hypot(x1 - x0, y1 - y0) || 1;
    const over = Math.min(3, width) / length;
    const steps = Math.max(3, Math.round(length / 40));
    const points = wander(rng, x0 - (x1 - x0) * over, y0 - (y1 - y0) * over, x1 + (x1 - x0) * over, y1 + (y1 - y0) * over, width * 0.12, steps);
    ctx.strokeStyle = color;
    ctx.lineWidth = width * 0.55;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.stroke();
    brush(ctx, rng, points, width * 1.25, color);
  });
}

/** Draw something twice, one sheet apart, so it carries over the top and bottom edges. */
function overEdge(ctx: Ctx, draw: () => void): void {
  for (const y of [-ctx.canvas.height, 0, ctx.canvas.height]) {
    ctx.save();
    ctx.translate(0, y);
    draw();
    ctx.restore();
  }
}

/** 16 m wide by 32 m long, lane markings included. Canvas up = down the course. */
export function asphaltTexture(anisotropy: number): THREE.CanvasTexture {
  const { element, ctx } = canvas(1024, 2048);
  const rng = createRng(11);
  const m = 1024 / 16;
  ctx.fillStyle = '#918e8c';
  ctx.fillRect(0, 0, 1024, 2048);
  // Polished wheel tracks in each lane, darker oil line between them.
  for (let lane = 0; lane < 4; lane++) {
    for (const [offset, width, color] of [[1.05, 0.75, 'rgba(58,56,58,0.26)'], [2.95, 0.75, 'rgba(58,56,58,0.26)'], [2, 0.6, 'rgba(50,47,48,0.13)']] as const) {
      const x = (lane * 4 + offset) * m;
      const gradient = ctx.createLinearGradient(x - width * m, 0, x + width * m, 0);
      gradient.addColorStop(0, 'rgba(58,56,58,0)');
      gradient.addColorStop(0.5, color);
      gradient.addColorStop(1, 'rgba(58,56,58,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(x - width * m, 0, width * 2 * m, 2048);
    }
  }
  grain(ctx, rng, 12, 26, 7);
  // Aggregate, as a pen would put it down: a few clusters of dots, and flicks along the way you drive.
  for (let i = 0; i < 150; i++) {
    const [cx, cy, reach] = [rng.range(0, 1024), rng.range(0, 2048), rng.range(12, 60)];
    ctx.fillStyle = rng.chance(0.3) ? 'rgba(226,224,216,0.5)' : 'rgba(24,30,34,0.5)';
    for (let k = 0; k < 14; k++) {
      ctx.beginPath();
      ctx.ellipse(cx + rng.range(-1, 1) * reach, (cy + rng.range(-1, 1) * reach * 1.6 + 2048) % 2048, rng.range(0.7, 2.1), rng.range(0.9, 3.4), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  for (let i = 0; i < 70; i++) {
    const [x, y, length] = [rng.range(0, 1024), rng.range(0, 2048), rng.range(30, 170)];
    const points = wander(rng, x, y, x + rng.range(-8, 8), y + length, 1.5, 6);
    const [width, tone] = [rng.range(1.4, 3.4), rng.chance(0.3) ? 'rgba(232,229,220,0.4)' : 'rgba(22,28,33,0.42)'];
    overEdge(ctx, () => brush(ctx, createRng(i + 900), points, width, tone));
  }
  // Hairline cracks and patches of hatching at the edges of the lanes.
  for (let i = 0; i < 9; i++) {
    const [x, y] = [rng.range(40, 980), rng.range(0, 2048)];
    const points = wander(rng, x, y, x + rng.range(-110, 110), y + rng.range(60, 210), 15, 9);
    const width = rng.range(2.4, 4.6);
    overEdge(ctx, () => brush(ctx, createRng(i + 300), points, width, 'rgba(16,24,28,0.78)'));
  }
  for (let i = 0; i < 16; i++) {
    const [x, y, n] = [rng.pick([18, 262, 508, 766, 1004]) + rng.range(-26, 26), rng.range(0, 2048), Math.floor(rng.range(4, 9))];
    overEdge(ctx, () => hatch(ctx, createRng(i + 500), x, y, 44, n, 7, -0.9, 2, 'rgba(18,26,31,0.5)'));
  }
  const paint = (x: number, y: number, w: number, h: number, color: string): void => {
    ctx.fillStyle = 'rgba(14,22,24,0.85)';
    ctx.fillRect(x - 2.2, y - (h < 2048 ? 2.5 : 0), w + 4.8, h + (h < 2048 ? 5.5 : 0));
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
    // Wear, so paint doesn't look like vinyl.
    for (let i = 0; i < (w * h) / 260; i++) {
      ctx.fillStyle = 'rgba(96,95,95,0.75)';
      ctx.fillRect(x + rng.range(0, w - 2), y + rng.range(0, h - 2), rng.range(1, 4), rng.range(2, 7));
    }
  };
  const line = 0.17 * m;
  paint(0.55 * m, 0, line, 2048, '#ffce2e');
  paint(15.45 * m - line, 0, line, 2048, '#f4f3ee');
  for (let lane = 1; lane < 4; lane++) {
    for (let y = 0; y < 2048; y += 512) paint(lane * 4 * m - line / 2, y + 90, line, 230, '#f4f3ee');
  }
  return toTexture(element, anisotropy);
}

/** Neutral ground detail, multiplied by vertex colour. Covers about 7 m. */
export function groundTexture(anisotropy: number): THREE.CanvasTexture {
  const { element, ctx } = canvas(512, 512);
  const rng = createRng(12);
  ctx.fillStyle = '#d2d2d2';
  ctx.fillRect(0, 0, 512, 512);
  grain(ctx, rng, 8, 40, 6);
  // Tufts: a fan of blades, each clump mostly light or mostly ink.
  for (let i = 0; i < 260; i++) {
    const [x, y, isInk] = [rng.range(0, 512), rng.range(0, 512), rng.chance(0.55)];
    for (let k = -2; k <= 2; k++) {
      const [length, bend] = [rng.range(9, 24), k * rng.range(2.5, 6)];
      for (const wx of [-512, 0]) for (const wy of [0, 512]) {
        brush(ctx, createRng(i * 7 + k + 9), [[x + k * 2 + wx + 256, y + wy], [x + k * 2.6 + bend * 0.4 + wx + 256, y - length * 0.5 + wy], [x + k * 3 + bend + wx + 256, y - length + wy]], isInk ? 2.8 : 3.4, isInk ? 'rgba(38,52,40,0.62)' : 'rgba(255,255,236,0.6)');
      }
    }
  }
  for (let i = 0; i < 700; i++) {
    const x = rng.range(0, 512);
    const y = rng.range(0, 512);
    const light = rng.chance(0.5);
    ctx.strokeStyle = light ? 'rgba(255,255,240,0.33)' : 'rgba(60,70,50,0.3)';
    ctx.lineWidth = rng.range(1, 2.2);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + rng.range(-4, 4), y - rng.range(5, 13));
    ctx.stroke();
  }
  return toTexture(element, anisotropy);
}

/** Neutral bedded rock, multiplied by vertex colour. u along the course, v up; about 12 m by 6 m. */
export function cliffTexture(anisotropy: number): THREE.CanvasTexture {
  const { element, ctx } = canvas(1024, 512);
  const rng = createRng(13);
  ctx.fillStyle = '#d8d4cd';
  ctx.fillRect(0, 0, 1024, 512);
  let y = 0;
  const ledges: [number, number, number][] = [];
  while (y < 512) {
    const h = rng.range(6, 38);
    const shade = rng.range(-1, 1);
    ctx.fillStyle = shade > 0 ? `rgba(255,248,232,${shade * 0.38})` : `rgba(70,42,30,${-shade * 0.34})`;
    ctx.beginPath();
    ctx.moveTo(0, y);
    const phase = rng.range(0, 6);
    for (let x = 0; x <= 1024; x += 32) ctx.lineTo(x, y + Math.sin((x / 1024) * Math.PI * 4 + phase) * 3 + Math.sin((x / 1024) * Math.PI * 14) * 1.5);
    ctx.lineTo(1024, y + h);
    ctx.lineTo(0, y + h);
    ctx.fill();
    ledges.push([y, h, phase]);
    y += h;
  }
  // Every bed gets a line under it, broken up and leaned on in places; deep beds get shade under the ledge.
  const ledgeAt = (top: number, phase: number, x: number): number => top + Math.sin((x / 1024) * Math.PI * 4 + phase) * 3 + Math.sin((x / 1024) * Math.PI * 14) * 1.5;
  for (const [top, h, phase] of ledges) {
    const isBold = h > 22 || rng.chance(0.25);
    let x = rng.range(-200, 0);
    while (x < 1024) {
      const run = rng.range(90, isBold ? 460 : 260);
      const [from, to] = [x, x + run];
      const points = Array.from({ length: 13 }, (_, i): [number, number] => {
        const px = from + ((to - from) * i) / 12;
        return [px, ledgeAt(top, phase, px) + rng.range(-0.8, 0.8)];
      });
      const width = isBold ? rng.range(3.4, 7) : rng.range(1.4, 3);
      for (const wrap of [0, 1024]) brush(ctx, createRng(Math.round(top * 31 + from) + 5000), points.map(([px, py]) => [px + wrap, py]), width, 'rgba(34,16,14,0.86)');
      if (h > 15 && rng.chance(0.5)) {
        const [hx, count] = [from + run * rng.range(0.2, 0.7), Math.floor(rng.range(5, 14))];
        for (const wrap of [0, 1024]) hatch(ctx, createRng(Math.round(hx) + 77), hx + wrap, ledgeAt(top, phase, hx) + h * 0.36, h * 0.8, count, 6.5, 1.15, 1.9, 'rgba(40,20,18,0.66)');
      }
      x = to + rng.range(6, isBold ? 40 : 130);
    }
  }
  // Joints: short vertical cracks with a lit edge.
  for (let i = 0; i < 34; i++) {
    let x = rng.range(10, 1014);
    let top = rng.range(0, 440);
    const segments = Math.floor(rng.range(2, 6));
    for (let k = 0; k < segments; k++) {
      const nx = x + rng.range(-9, 9);
      const ny = top + rng.range(12, 34);
      brush(ctx, rng, wander(rng, x, top, nx, ny, 1.6, 4), rng.range(2.4, 5.2), 'rgba(34,16,14,0.8)');
      brush(ctx, rng, wander(rng, x + 4, top + 2, nx + 4, ny, 1, 4), 2, 'rgba(255,246,228,0.5)');
      x = nx;
      top = ny;
    }
  }
  grain(ctx, rng, 7, 16, 8);
  return toTexture(element, anisotropy);
}

/** Regions of the ramp sheet: one deck per steepness class, then the side stripes. u ranges. */
export const RAMP_U = { deck: [[0.006, 0.244], [0.256, 0.494], [0.506, 0.744]], side: [0.756, 0.994] } as const;

/** White decks with red chevrons. One, two or three chevrons = mild, medium, steep. v runs entry to lip. */
export function rampTexture(anisotropy: number): THREE.CanvasTexture {
  const { element, ctx } = canvas(1024, 1024);
  const rng = createRng(14);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, 1024, 1024);
  for (let steepness = 0; steepness < 3; steepness++) {
    const x0 = steepness * 256;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, 0, 256, 1024);
    ctx.clip();
    const chevrons = steepness + 1;
    const thickness = 118;
    const pitch = 205;
    ctx.fillStyle = RED;
    for (let i = 0; i < chevrons; i++) {
      // Canvas top is the lip; chevrons point at it.
      const tip = 170 + i * pitch;
      ctx.beginPath();
      ctx.moveTo(x0 + 128, tip);
      ctx.lineTo(x0 + 238, tip + 120);
      ctx.lineTo(x0 + 238, tip + 120 + thickness);
      ctx.lineTo(x0 + 128, tip + thickness);
      ctx.lineTo(x0 + 18, tip + 120 + thickness);
      ctx.lineTo(x0 + 18, tip + 120);
      ctx.fill();
      inkOutline(ctx, rng, [[x0 + 128, tip], [x0 + 238, tip + 120], [x0 + 238, tip + 120 + thickness], [x0 + 128, tip + thickness], [x0 + 18, tip + 120 + thickness], [x0 + 18, tip + 120]], 5);
      ctx.fillStyle = RED;
    }
    // Plate seams, bolts and the odd scrape.
    for (const seam of [330, 610, 880]) {
      brush(ctx, rng, wander(rng, x0 + 14, seam, x0 + 242, seam, 1, 6), 3.2, 'rgba(12,26,24,0.75)');
      ctx.fillStyle = 'rgba(12,26,24,0.8)';
      for (const bolt of [30, 84, 172, 226]) {
        ctx.beginPath();
        ctx.arc(x0 + bolt, seam - 13, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    for (let i = 0; i < 7; i++) hatch(ctx, rng, x0 + rng.range(24, 232), rng.range(120, 1000), rng.range(24, 60), Math.floor(rng.range(3, 7)), 6, rng.range(1.1, 1.9), 1.8, 'rgba(12,26,24,0.6)');
    ctx.fillStyle = RED;
    ctx.fillRect(x0, 0, 13, 1024);
    ctx.fillRect(x0 + 243, 0, 13, 1024);
    for (const edge of [14.5, 241.5]) brush(ctx, rng, wander(rng, x0 + edge, 80, x0 + edge, 1020, 0.8, 14), 4, BRUSH);
    // Lip band: the edge of the world should be obvious.
    ctx.fillStyle = INK;
    ctx.fillRect(x0, 0, 256, 74);
    ctx.fillStyle = YELLOW;
    for (let i = -1; i < 6; i++) {
      ctx.beginPath();
      ctx.moveTo(x0 + i * 52, 74);
      ctx.lineTo(x0 + i * 52 + 26, 74);
      ctx.lineTo(x0 + i * 52 + 62, 0);
      ctx.lineTo(x0 + i * 52 + 36, 0);
      ctx.fill();
    }
    // Rubber laid down by everyone who came before.
    for (const lane of [0.3, 0.66]) {
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = `rgba(30,30,34,${rng.range(0.05, 0.13)})`;
        ctx.fillRect(x0 + 256 * lane + rng.range(-16, 16), rng.range(0, 260), rng.range(8, 20), rng.range(420, 760));
      }
    }
    ctx.restore();
  }
  stripes(ctx, 768, 0, 256, 1024, 92, RED, PAPER, 5);
  for (let i = 0; i < 12; i++) hatch(ctx, rng, rng.range(790, 1000), rng.range(20, 1000), rng.range(20, 44), Math.floor(rng.range(3, 6)), 6, 0.9, 1.8, 'rgba(12,26,24,0.55)');
  grain(ctx, rng, 5, 7, 8);
  return toTexture(element, anisotropy, 'none');
}

/** Diagonal stripes, with a brush line down every join when `ink` is given a width. */
function stripes(ctx: Ctx, x: number, y: number, w: number, h: number, pitch: number, a: string, b: string, ink = 0): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = b;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = a;
  for (let k = -h - w; k < w + h; k += pitch * 2) {
    ctx.beginPath();
    ctx.moveTo(x + k, y + h);
    ctx.lineTo(x + k + pitch, y + h);
    ctx.lineTo(x + k + pitch + h, y);
    ctx.lineTo(x + k + h, y);
    ctx.fill();
  }
  if (ink > 0) {
    ctx.strokeStyle = BRUSH;
    ctx.lineWidth = ink;
    for (let k = -h - w; k < w + h; k += pitch) {
      ctx.beginPath();
      ctx.moveTo(x + k - 4, y + h + 4);
      ctx.lineTo(x + k + h + 4, y - 4);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Yellow and black, tiling every 2 m across the road. */
export function bumpTexture(anisotropy: number): THREE.CanvasTexture {
  const { element, ctx } = canvas(256, 256);
  stripes(ctx, 0, 0, 256, 256, 64, INK, YELLOW);
  const rng = createRng(15);
  for (let i = 0; i < 9; i++) hatch(ctx, rng, rng.range(20, 236), rng.range(20, 236), rng.range(14, 34), 4, 5, rng.range(0.6, 1.2), 2, i % 3 ? 'rgba(12,26,24,0.7)' : 'rgba(255,240,190,0.6)');
  grain(ctx, rng, 8, 10, 5);
  return toTexture(element, anisotropy);
}

/** One 4 m barrier module. v: 0 = base, 1 = top. */
export function barrierTexture(anisotropy: number): THREE.CanvasTexture {
  const { element, ctx } = canvas(1024, 256);
  const rng = createRng(16);
  ctx.fillStyle = '#c9c5bb';
  ctx.fillRect(0, 0, 1024, 256);
  stripes(ctx, 0, 20, 1024, 132, 128, RED, PAPER, 6);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, 1024, 20);
  // Scrapes from previous visitors.
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = rng.pick(['rgba(40,40,44,0.35)', 'rgba(210,205,195,0.6)', 'rgba(120,118,112,0.4)']);
    ctx.fillRect(rng.range(0, 900), rng.range(60, 210), rng.range(60, 260), rng.range(2, 7));
  }
  brush(ctx, rng, wander(rng, 0, 20, 1024, 20, 0.8, 24), 6, BRUSH);
  brush(ctx, rng, wander(rng, 0, 153, 1024, 153, 0.8, 24), 7, BRUSH);
  for (let i = 0; i < 12; i++) hatch(ctx, rng, rng.range(40, 980), rng.range(172, 240), rng.range(24, 60), Math.floor(rng.range(4, 9)), 7, 1.1, 2.4, 'rgba(24,28,26,0.62)');
  for (let i = 0; i < 5; i++) {
    const x = rng.range(60, 960);
    brush(ctx, rng, wander(rng, x, 256, x + rng.range(-40, 40), rng.range(60, 170), 9, 6), 4.5, BRUSH);
  }
  grain(ctx, rng, 7, 14, 10);
  ctx.fillStyle = BRUSH;
  ctx.fillRect(0, 0, 7, 256);
  ctx.fillRect(1017, 0, 7, 256);
  return toTexture(element, anisotropy);
}

/** Wraps a pillar once. v: 0 = base, 1 = top. */
export function pillarTexture(anisotropy: number): THREE.CanvasTexture {
  const { element, ctx } = canvas(512, 1024);
  const rng = createRng(17);
  ctx.fillStyle = '#d3cdc0';
  ctx.fillRect(0, 0, 512, 1024);
  grain(ctx, rng, 6, 24, 5);
  // Formwork lines and drips.
  for (const y of [190, 400, 610]) {
    ctx.fillStyle = 'rgba(38,40,38,0.75)';
    ctx.fillRect(0, y, 512, 2.5);
    for (let i = 0; i < 4; i++) {
      const x = rng.range(0, 380);
      brush(ctx, rng, wander(rng, x, y + 1, x + rng.range(60, 130), y + 1, 0.8, 6), 6.5, 'rgba(20,26,25,0.85)');
      hatch(ctx, rng, rng.range(20, 490), y + 20, rng.range(22, 40), Math.floor(rng.range(5, 12)), 6.5, 1.2, 2.2, 'rgba(26,32,31,0.62)');
    }
  }
  for (let i = 0; i < 6; i++) {
    const [x, y] = [rng.range(40, 470), rng.range(40, 560)];
    brush(ctx, rng, wander(rng, x, y, x + rng.range(-46, 46), y + rng.range(50, 130), 9, 7), rng.range(3, 5.4), 'rgba(20,26,25,0.85)');
  }
  for (let i = 0; i < 26; i++) {
    const y = rng.pick([0, 190, 400]);
    const gradient = ctx.createLinearGradient(0, y, 0, y + 170);
    gradient.addColorStop(0, 'rgba(96,84,68,0.34)');
    gradient.addColorStop(1, 'rgba(96,84,68,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(rng.range(0, 500), y, rng.range(4, 20), 170);
  }
  ctx.fillStyle = 'rgba(80,74,66,0.7)';
  for (let x = 32; x < 512; x += 128) for (const y of [150, 236, 360, 446, 570]) {
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  // The striped base is the part that matters at speed.
  stripes(ctx, 0, 664, 512, 360, 64, RED, PAPER, 4.5);
  ctx.fillStyle = INK;
  ctx.fillRect(0, 654, 512, 12);
  for (let i = 0; i < 30; i++) {
    ctx.fillStyle = `rgba(50,46,44,${rng.range(0.12, 0.35)})`;
    ctx.fillRect(rng.range(0, 480), rng.range(760, 940), rng.range(14, 80), rng.range(2, 9));
  }
  ctx.fillStyle = YELLOW;
  ctx.fillRect(0, 0, 512, 34);
  ctx.fillStyle = BRUSH;
  ctx.fillRect(0, 33, 512, 5);
  return toTexture(element, anisotropy, 'x');
}

/** Falling water: ragged white streaks with soft edges, scrolling in v. */
export function waterfallTexture(): THREE.CanvasTexture {
  const { element, ctx } = canvas(128, 256);
  const rng = createRng(19);
  ctx.fillStyle = 'rgba(196,232,244,0.62)';
  ctx.fillRect(18, 0, 92, 256);
  for (let i = 0; i < 90; i++) {
    const x = rng.range(4, 122);
    const y = rng.range(-40, 256);
    const h = rng.range(40, 150);
    ctx.fillStyle = rng.chance(0.72) ? `rgba(255,255,255,${rng.range(0.35, 0.9)})` : 'rgba(104,176,204,0.4)';
    // Drawn twice so the sheet tiles vertically.
    for (const wrap of [0, 256]) ctx.fillRect(x, y + wrap - 128, rng.range(1.5, 6), h);
  }
  return toTexture(element, 4);
}

// ------------------------------------------------------------------ road decals

/** Rectangles in the decal sheet as [u0, v0, u1, v1]; v runs down the course. */
export const DECAL = {
  skid: [0.004, 0.004, 0.121, 0.996],
  arrow: [0.129, 0.504, 0.246, 0.996],
  slow: [0.254, 0.754, 0.496, 0.996],
  jump: [0.254, 0.504, 0.496, 0.746],
  lip: [0.504, 0.879, 0.996, 0.996],
  checker: [0.504, 0.754, 0.996, 0.871],
  shadow: [0.504, 0.504, 0.746, 0.746],
  patch: [0.754, 0.504, 0.996, 0.746],
  brace: [0.129, 0.254, 0.371, 0.496],
  rumble: [0.504, 0.004, 0.621, 0.496],
  crack: [0.629, 0.004, 0.746, 0.496],
  crackWide: [0.754, 0.004, 0.996, 0.246],
  resurfaced: [0.754, 0.254, 0.996, 0.496],
} as const satisfies Record<string, readonly [number, number, number, number]>;

export function decalTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const { element, ctx } = canvas(size, size);
  const rng = createRng(18);
  const region = (key: keyof typeof DECAL, paint: (w: number, h: number) => void): void => {
    const [u0, v0, u1, v1] = DECAL[key];
    ctx.save();
    ctx.beginPath();
    ctx.rect(u0 * size, (1 - v1) * size, (u1 - u0) * size, (v1 - v0) * size);
    ctx.clip();
    ctx.translate(u0 * size, (1 - v1) * size);
    paint((u1 - u0) * size, (v1 - v0) * size);
    ctx.restore();
  };
  region('skid', (w, h) => {
    for (let i = 0; i < 9; i++) {
      const x = w * (0.16 + 0.075 * i);
      const gradient = ctx.createLinearGradient(0, 0, 0, h);
      const strength = rng.range(0.4, 0.75);
      gradient.addColorStop(0, `rgba(20,20,24,${strength})`);
      gradient.addColorStop(0.75, `rgba(20,20,24,${strength * 0.7})`);
      gradient.addColorStop(1, 'rgba(20,20,24,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(x, 0, w * 0.062, h);
    }
  });
  const roadPaint = 'rgba(248,246,238,0.92)';
  region('arrow', (w, h) => {
    ctx.fillStyle = roadPaint;
    ctx.fillRect(w * 0.4, h * 0.3, w * 0.2, h * 0.68);
    ctx.beginPath();
    ctx.moveTo(w * 0.5, h * 0.02);
    ctx.lineTo(w * 0.92, h * 0.34);
    ctx.lineTo(w * 0.08, h * 0.34);
    ctx.fill();
  });
  for (const [key, text] of [['slow', 'SLOW'], ['jump', 'JUMP'], ['brace', 'BRACE']] as const) {
    region(key, (w, h) => {
      ctx.fillStyle = roadPaint;
      ctx.font = `${h * 0.92}px ${DISPLAY_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const width = ctx.measureText(text).width;
      ctx.translate(w / 2, h * 0.54);
      ctx.scale((w * 0.94) / width, 1);
      ctx.fillText(text, 0, 0);
    });
  }
  region('lip', (w, h) => stripes(ctx, 0, 0, w, h, w / 16, INK, YELLOW));
  region('checker', (w, h) => {
    const cell = h / 3;
    for (let y = 0; y < 3; y++) for (let x = 0; x * cell < w; x++) {
      ctx.fillStyle = (x + y) % 2 ? '#16181d' : '#fbfaf4';
      ctx.fillRect(x * cell, y * cell, cell + 1, cell + 1);
    }
  });
  region('shadow', (w, h) => {
    const gradient = ctx.createRadialGradient(w / 2, h / 2, w * 0.12, w / 2, h / 2, w * 0.5);
    gradient.addColorStop(0, 'rgba(18,20,34,0.62)');
    gradient.addColorStop(0.45, 'rgba(18,20,34,0.4)');
    gradient.addColorStop(1, 'rgba(18,20,34,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
  });
  region('patch', (w, h) => {
    ctx.fillStyle = 'rgba(52,50,52,0.4)';
    ctx.beginPath();
    for (let i = 0; i <= 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      const r = 0.36 + 0.1 * Math.sin(a * 3 + 1) + rng.range(-0.03, 0.03);
      ctx.lineTo(w * (0.5 + Math.cos(a) * r), h * (0.5 + Math.sin(a) * r));
    }
    ctx.fill();
  });
  const crack = (w: number, h: number, runs: number): void => {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let r = 0; r < runs; r++) {
      let x = w * rng.range(0.3, 0.7);
      let y = h * rng.range(0.02, 0.12);
      const steps = 14;
      const spine: [number, number][] = [[x, y]];
      const tone = 'rgba(14,22,25,0.9)';
      for (let k = 0; k < steps; k++) {
        x = clamp(x + rng.range(-0.12, 0.12) * w, w * 0.08, w * 0.92);
        y += (h * 0.84) / steps;
        spine.push([x, y]);
        if (rng.chance(0.35)) brush(ctx, rng, wander(rng, x, y, clamp(x + rng.range(-0.25, 0.25) * w, 4, w - 4), y + h * 0.05, 2, 4), rng.range(2, 4), tone);
      }
      brush(ctx, rng, spine, rng.range(5, 8), tone);
    }
  };
  region('crack', (w, h) => crack(w, h, 1));
  region('crackWide', (w, h) => crack(w, h, 3));
  region('resurfaced', (w, h) => {
    ctx.fillStyle = 'rgba(62,60,63,0.34)';
    ctx.fillRect(w * 0.03, h * 0.03, w * 0.94, h * 0.94);
    ctx.strokeStyle = 'rgba(34,32,35,0.3)';
    ctx.lineWidth = 3;
    ctx.strokeRect(w * 0.03, h * 0.03, w * 0.94, h * 0.94);
  });
  region('rumble', (w, h) => {
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i % 2 ? PAPER : RED;
      ctx.fillRect(0, (i * h) / 4, w, h / 4 + 1);
      ctx.fillStyle = 'rgba(30,20,20,0.22)';
      for (let k = 0; k < 3; k++) ctx.fillRect(0, (i * h) / 4 + ((k + 0.15) * h) / 12, w, h / 40);
    }
  });
  return toTexture(element, anisotropy, 'none');
}

// ------------------------------------------------------------------ signs

export type SignKey =
  | `gantry-${'start' | 'bumps' | 'launch_ramps' | 'pillar_gauntlet' | 'meat_grinder' | 'finish'}`
  | `billboard-${number}`
  | `distance-${number}`
  | 'warn-bump' | 'warn-ramp' | 'warn-gap' | 'warn-drop' | 'warn-pillar' | 'warn-narrow'
  | 'chevron-left' | 'chevron-right';

const SHEET = 2048;

function buildSignRects(): Map<SignKey, readonly [number, number, number, number]> {
  const rects = new Map<SignKey, readonly [number, number, number, number]>();
  const gantries = ['start', 'bumps', 'launch_ramps', 'pillar_gauntlet', 'meat_grinder', 'finish'] as const;
  gantries.forEach((id, i) => rects.set(`gantry-${id}`, [(i % 2) * 1024, Math.floor(i / 2) * 176, 1024, 176]));
  for (let i = 0; i < 12; i++) rects.set(`billboard-${i}`, [(i % 4) * 512, 528 + Math.floor(i / 4) * 256, 512, 256]);
  for (let i = 0; i < 16; i++) rects.set(`distance-${(i + 1) * 200}`, [(i % 8) * 256, 1296 + Math.floor(i / 8) * 128, 256, 128]);
  const warnings: SignKey[] = ['warn-bump', 'warn-ramp', 'warn-gap', 'warn-drop', 'warn-pillar', 'warn-narrow', 'chevron-left', 'chevron-right'];
  warnings.forEach((key, i) => rects.set(key, [i * 256, 1552, 256, 256]));
  return rects;
}

const SIGN_RECTS = buildSignRects();

/** UV rectangle [u0, v0, u1, v1] of a sign, inset by a texel to keep neighbours out. */
export function signUv(key: SignKey): readonly [number, number, number, number] {
  const rect = SIGN_RECTS.get(key);
  if (!rect) throw new Error(`Unknown sign ${key}`);
  const [x, y, w, h] = rect;
  return [(x + 1.5) / SHEET, 1 - (y + h - 1.5) / SHEET, (x + w - 1.5) / SHEET, 1 - (y + 1.5) / SHEET];
}

export function signTexture(anisotropy: number): THREE.CanvasTexture {
  const { element, ctx } = canvas(SHEET, SHEET);
  ctx.fillStyle = '#8c8f96';
  ctx.fillRect(0, 0, SHEET, SHEET);
  const draw = (key: SignKey, paint: (w: number, h: number) => void): void => {
    const rect = SIGN_RECTS.get(key);
    if (!rect) return;
    const [x, y, w, h] = rect;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.translate(x, y);
    paint(w, h);
    // Keyline, then the knocks a sign picks up at the side of this road.
    const marks = createRng(x * 3 + y + 11);
    const edge = Math.max(5, h * 0.035);
    ctx.setTransform(1, 0, 0, 1, x, y);
    inkOutline(ctx, marks, [[edge / 2, edge / 2], [w - edge / 2, edge / 2], [w - edge / 2, h - edge / 2], [edge / 2, h - edge / 2]], edge);
    for (let i = 0; i < 3; i++) hatch(ctx, marks, marks.pick([0.06, 0.94]) * w, marks.range(0.15, 0.85) * h, h * 0.16, 5, h * 0.028, 1, h * 0.011, 'rgba(10,22,20,0.6)');
    ctx.restore();
  };
  /** Text squeezed or stretched to fill exactly the given width. */
  const text = (value: string, x: number, y: number, width: number, size: number, color: string): void => {
    ctx.save();
    ctx.font = `${size}px ${DISPLAY_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    const natural = ctx.measureText(value).width;
    ctx.translate(x, y + size * 0.03);
    ctx.scale(clamp(width / natural, 0.55, 1.35), 1);
    ctx.fillText(value, 0, 0);
    ctx.restore();
  };
  const checker = (x: number, y: number, w: number, h: number, cell: number): void => {
    ctx.fillStyle = '#fbfaf4';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#14161b';
    for (let j = 0; j * cell < h; j++) for (let i = 0; i * cell < w; i++) if ((i + j) % 2) ctx.fillRect(x + i * cell, y + j * cell, cell, cell);
  };

  draw('gantry-start', (w, h) => {
    ctx.fillStyle = RED;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, h - 26, w, 26);
    text('WRITE-OFF RIDGE', w / 2, (h - 26) / 2, w * 0.9, 124, PAPER);
    text('3200 METRES DOWN   /   NO REFUNDS', w / 2, h - 12, w * 0.6, 21, INK);
  });
  draw('gantry-finish', (w, h) => {
    checker(0, 0, w, h, h / 4);
    ctx.fillStyle = INK;
    ctx.fillRect(w * 0.23, 0, w * 0.54, h);
    text('FINISH', w / 2, h / 2, w * 0.46, 150, YELLOW);
  });
  const zones = [
    ['gantry-bumps', 'BUMPS', 'warn-bump'],
    ['gantry-launch_ramps', 'LAUNCH RAMPS', 'warn-ramp'],
    ['gantry-pillar_gauntlet', 'PILLAR GAUNTLET', 'warn-pillar'],
    ['gantry-meat_grinder', 'THE MEAT GRINDER', 'warn-drop'],
  ] as const;
  for (const [key, title, icon] of zones) {
    const isLast = key === 'gantry-meat_grinder';
    draw(key, (w, h) => {
      ctx.fillStyle = isLast ? INK : NAVY;
      ctx.fillRect(0, 0, w, h);
      if (isLast) {
        stripes(ctx, 0, 0, w, 16, 24, INK, YELLOW);
        stripes(ctx, 0, h - 16, w, 16, 24, INK, YELLOW);
      } else {
        ctx.strokeStyle = PAPER;
        ctx.lineWidth = 7;
        ctx.strokeRect(9, 9, w - 18, h - 18);
      }
      for (const x of [96, w - 96]) hazardIcon(ctx, icon, x, h / 2, 122);
      text(title, w / 2, h / 2, w * 0.66, 116, isLast ? YELLOW : PAPER);
    });
  }

  type Art = { back: string; lines: [string, number, number, string][]; motif?: (w: number, h: number) => void };
  const billboards: Art[] = [
    { back: YELLOW, lines: [['LAST CHANCE', 0.36, 96, INK], ['TO TURN BACK', 0.7, 80, RED]] },
    { back: '#1b7f79', lines: [['DENT & DAUGHTERS', 0.36, 84, PAPER], ['PANEL BEATERS SINCE THIS MORNING', 0.72, 38, YELLOW]] },
    { back: PAPER, lines: [['BOING!', 0.36, 128, RED], ['SPRINGS, 2 FOR 1', 0.76, 54, NAVY]] },
    { back: NAVY, lines: [['GRAVITY', 0.36, 116, YELLOW], ['OPEN 24 HOURS', 0.76, 56, PAPER]] },
    { back: '#ff7a1a', lines: [['WINDSCREAM', 0.38, 104, PAPER], ['REPAIR AND REPLACE', 0.76, 50, INK]] },
    { back: '#2f9e44', lines: [['YOU ARE HERE', 0.38, 96, PAPER], ['SORRY ABOUT THAT', 0.76, 52, '#d9f99d']] },
    { back: '#d6336c', lines: [['HUG A PILLAR', 0.38, 98, PAPER], ['(DO NOT)', 0.76, 58, '#ffd6e4']] },
    { back: INK, lines: [['SCRAP BOUGHT', 0.38, 96, YELLOW], ['CASH AT THE BOTTOM', 0.76, 50, PAPER]] },
    { back: '#1c7ed6', lines: [['HONK IF PARTS', 0.36, 92, PAPER], ['ARE FALLING OFF', 0.72, 72, YELLOW]] },
    { back: PAPER, lines: [['INSURED?', 0.36, 116, NAVY], ['THAT IS ADORABLE', 0.76, 54, RED]] },
    { back: '#0b7285', lines: [['SEA VIEW', 0.36, 118, PAPER], ['BRAKES OPTIONAL', 0.76, 54, YELLOW]] },
  ];
  billboards.forEach((art, i) =>
    draw(`billboard-${i}`, (w, h) => {
      ctx.fillStyle = art.back;
      ctx.fillRect(0, 0, w, h);
      for (const [value, y, size, color] of art.lines) text(value, w / 2, h * y, w * 0.88, size, color);
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = 10;
      ctx.strokeRect(0, 0, w, h);
    }));
  // The shutter behind the start line.
  draw('billboard-11', (w, h) => {
    ctx.fillStyle = '#5d6673';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) {
      ctx.fillStyle = 'rgba(20,24,32,0.4)';
      ctx.fillRect(0, y, w, 4);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(0, y + 5, w, 3);
    }
    stripes(ctx, 0, h - 40, w, 40, 32, INK, YELLOW);
    text('NO WAY BACK', w / 2, h * 0.42, w * 0.8, 92, PAPER);
  });

  for (let i = 1; i <= 16; i++) {
    draw(`distance-${i * 200}`, (w, h) => {
      ctx.fillStyle = '#0f7a45';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = PAPER;
      ctx.lineWidth = 7;
      ctx.strokeRect(7, 7, w - 14, h - 14);
      text(`${i * 200} m`, w / 2, h / 2, w * 0.8, 92, PAPER);
    });
  }
  for (const icon of ['warn-bump', 'warn-ramp', 'warn-gap', 'warn-drop', 'warn-pillar', 'warn-narrow'] as const) {
    draw(icon, (w, h) => {
      ctx.fillStyle = INK;
      ctx.fillRect(0, 0, w, h);
      hazardIcon(ctx, icon, w / 2, h / 2, w * 0.98);
    });
  }
  for (const [key, direction] of [['chevron-left', -1], ['chevron-right', 1]] as const) {
    draw(key, (w, h) => {
      ctx.fillStyle = YELLOW;
      ctx.fillRect(0, 0, w, h);
      ctx.translate(w / 2, h / 2);
      ctx.scale(direction, 1);
      ctx.fillStyle = INK;
      for (const x of [-92, 18]) {
        ctx.beginPath();
        ctx.moveTo(x, -h / 2);
        ctx.lineTo(x + 52, -h / 2);
        ctx.lineTo(x + 112, 0);
        ctx.lineTo(x + 52, h / 2);
        ctx.lineTo(x, h / 2);
        ctx.lineTo(x + 60, 0);
        ctx.fill();
      }
    });
  }
  return toTexture(element, anisotropy, 'none');
}

/** Yellow warning tile with a pictogram, centred on (x, y). */
function hazardIcon(ctx: Ctx, kind: string, x: number, y: number, size: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.fillStyle = YELLOW;
  ctx.fillRect(-48, -48, 96, 96);
  ctx.fillStyle = INK;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.strokeRect(-43, -43, 86, 86);
  ctx.lineWidth = 9;
  ctx.lineJoin = 'round';
  const shape = (points: readonly (readonly [number, number])[]): void => {
    ctx.beginPath();
    for (const [px, py] of points) ctx.lineTo(px, py);
    ctx.closePath();
    ctx.fill();
  };
  switch (kind) {
    case 'warn-bump':
      ctx.fillRect(-34, 16, 68, 9);
      ctx.beginPath();
      ctx.arc(-15, 18, 14, Math.PI, 0);
      ctx.arc(15, 18, 14, Math.PI, 0);
      ctx.fill();
      break;
    case 'warn-ramp':
      shape([[-34, 26], [26, 26], [26, -14]]);
      ctx.beginPath();
      ctx.moveTo(-26, 2);
      ctx.lineTo(8, -24);
      ctx.stroke();
      shape([[2, -34], [22, -33], [12, -14]]);
      break;
    case 'warn-gap':
      ctx.fillRect(-36, 6, 24, 24);
      ctx.fillRect(12, 12, 24, 18);
      ctx.setLineDash([7, 6]);
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, 14, 25, Math.PI * 1.12, Math.PI * 1.9);
      ctx.stroke();
      break;
    case 'warn-drop':
      shape([[-36, -12], [0, -12], [0, 18], [36, 18], [36, 30], [-36, 30]]);
      ctx.fillRect(14, -32, 9, 26);
      shape([[6, -12], [31, -12], [18.5, 8]]);
      break;
    case 'warn-pillar':
      ctx.fillRect(-32, -30, 14, 60);
      ctx.fillRect(-7, -30, 14, 60);
      ctx.fillRect(18, -30, 14, 60);
      break;
    default:
      ctx.beginPath();
      ctx.moveTo(-26, 32);
      ctx.lineTo(-26, 10);
      ctx.lineTo(-11, -8);
      ctx.lineTo(-11, -32);
      ctx.moveTo(26, 32);
      ctx.lineTo(26, 10);
      ctx.lineTo(11, -8);
      ctx.lineTo(11, -32);
      ctx.stroke();
  }
  ctx.restore();
}
