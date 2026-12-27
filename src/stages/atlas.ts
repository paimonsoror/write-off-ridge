import * as THREE from 'three';
import type { StageSpec } from '../shared/contract.ts';
import { createRng } from '../track/rng.ts';
import type { Rng } from '../track/rng.ts';
import { INK, NAVY, PAPER, RED, YELLOW } from '../track/textures.ts';
import type { SettingId } from './plan-types.ts';

/** Everything written or printed on a stage, painted on one sheet. Rectangles are [u0, v0, u1, v1]. */
export type UvRect = readonly [number, number, number, number];

const SIZE = 2048;
const FONT = 'Impact, "Arial Narrow Bold", "Arial Black", "Liberation Sans Narrow", sans-serif';

/** Pixel rectangle to UVs, half a pixel in so neighbours don't bleed. */
const cell = (x: number, y: number, w: number, h: number, inset = 1.5): UvRect =>
  [(x + inset) / SIZE, 1 - (y + h - inset) / SIZE, (x + w - inset) / SIZE, 1 - (y + inset) / SIZE];

export const WHITE_CELL = cell(16, 912, 32, 32, 8);
export const HAZARD_CELL = cell(128, 896, 256, 64);
export const CHEVRON_CELL = cell(384, 896, 256, 64);
export const CHECKER_CELL = cell(640, 896, 256, 64);
export const WINDOWS_CELL = cell(896, 896, 256, 64);
export const PLANK_CELL = cell(1152, 896, 256, 64);
export const TITLE_CELL = cell(0, 0, 1024, 256);
export const SPONSOR_CELLS: readonly UvRect[] = [cell(1024, 0, 512, 256), cell(1536, 0, 512, 256)];
export const CABINET_FRONT = cell(1920, 1024, 128, 232);
export const CABINET_SIDE = cell(1920, 1256, 128, 120);
export const SHUTTER_CELL = cell(1920, 1376, 128, 128);

export const DISTANCE_STEP_M = 25;
export const DISTANCE_COUNT = 16;
/** Board for (i + 1) * 25 metres. */
export const distanceCell = (i: number): UvRect => cell((i % 8) * 256, 256 + Math.floor(i / 8) * 128, 256, 128);

const NUMBERS_PER_ROW = 16;
export const numberCell = (n: number): UvRect => cell(((n - 1) % NUMBERS_PER_ROW) * 128, 512 + Math.floor((n - 1) / NUMBERS_PER_ROW) * 128, 128, 128);
/** How far the picture moves from number 1 to number n. */
export const numberShift = (n: number): readonly [number, number] => [((n - 1) % NUMBERS_PER_ROW) * (128 / SIZE), -Math.floor((n - 1) / NUMBERS_PER_ROW) * (128 / SIZE)];

export const LIVERY_COUNT = 6;
/** Long side and end of each kind of vehicle, for livery 0. Three liveries across, two rows down. */
export const LIVERY = {
  container: { side: cell(0, 1024, 500, 144), end: cell(502, 1024, 138, 144), top: 1024, height: 144 },
  bus: { side: cell(0, 1312, 500, 200), end: cell(502, 1312, 138, 200), top: 1312, height: 200 },
  caravan: { side: cell(0, 1712, 440, 168), end: cell(442, 1712, 198, 168), top: 1712, height: 168 },
} as const;
/** Two ribs of a container's wall, clear of its lettering. */
export const CONTAINER_RIBS = cell(13, 1038, 25, 116);
const LIVERY_WIDTH = 640;

export function liveryShift(kind: keyof typeof LIVERY, i: number): readonly [number, number] {
  const n = i % LIVERY_COUNT;
  return [((n % 3) * LIVERY_WIDTH) / SIZE, (-Math.floor(n / 3) * LIVERY[kind].height) / SIZE];
}

const CONTAINERS = [
  ['HUMPBACK LINE', '#c8322a', PAPER], ['OVERBOARD', '#1d5f9e', PAPER], ['SHIPSHAPE-ISH', '#2c8a57', '#fdf3c4'],
  ['THIS WAY UP (ONCE)', '#e8912a', INK], ['MISC', '#5b6472', YELLOW], ['CONTENTS SHIFTED', '#14807d', PAPER],
] as const;
const BUSES = [
  ['12  NOT IN SERVICE', '#c9281f', PAPER], ['7  VIA EVERYWHERE', '#1b5aa8', PAPER], ['44  SORRY', '#2f8f4e', PAPER],
  ['X1  ALMOST DIRECT', '#f0b323', INK], ['3  TERMINATES HERE', '#c9281f', YELLOW], ['0  GARAGE', '#6a3f8f', PAPER],
] as const;
const CARAVANS = [
  ['WANDERER', '#5fb8c9'], ['THIN WALLS', '#e4804a'], ['LE BUDGET', '#d6b13c'], ['SUNSEEKING', '#7fb35a'], ['STAY PUT', '#d4677f'], ['DUNROLLIN', '#6f86c6'],
] as const;

const SPONSORS: Readonly<Record<SettingId, readonly (readonly [string, string, string, string, string])[]>> = {
  car_park: [['LONG STAY', 'LONGER THAN PLANNED', '#1c7ed6', PAPER, YELLOW], ['PAY AND DISPLAY', 'MOSTLY DISPLAY', YELLOW, INK, RED]],
  harbour: [['QUAY ENDS', 'NO, REALLY', RED, PAPER, YELLOW], ['HEAVY GOODS', 'HANDLE WITH CAR', NAVY, YELLOW, PAPER]],
  beach: [['BOATS FOR HIRE', 'SOME ASSEMBLY REQUIRED', '#0b7285', PAPER, YELLOW], ['NO SWIMMING', 'NO SEA', PAPER, NAVY, RED]],
  quarry: [['CLAIMS DEPT', 'YOUR FILE IS IN HERE SOMEWHERE', INK, YELLOW, PAPER], ['HARD HATS', 'WILL NOT HELP', '#ff7a1a', PAPER, INK]],
  gorge: [['BRIDGE CLOSED', 'USE THE OTHER HALF', RED, PAPER, YELLOW], ['WORKS COMPLETE', 'SPRING (NOT THIS ONE)', '#0f7a45', PAPER, PAPER]],
  depot: [['REQUEST STOP', 'REQUEST DENIED', '#c9281f', PAPER, YELLOW], ['MIND YOUR HEAD', 'AND THE REST OF YOU', NAVY, PAPER, YELLOW]],
  caravans: [['HAPPY VALLEY', 'QUIET AFTER TEN', '#2f9e44', PAPER, '#d9f99d'], ['NO BALL GAMES', 'NOTHING SAID ABOUT CARS', PAPER, '#0f7a45', RED]],
  railway: [['TRAIN DELAYED', 'CAR ON THE LINE', INK, YELLOW, PAPER], ['MIND THE GAP', 'AND THE TRAIN', '#1c7ed6', PAPER, YELLOW]],
};

type Ctx = CanvasRenderingContext2D;

function sheet(width: number, height: number): { element: HTMLCanvasElement; ctx: Ctx } {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  const ctx = element.getContext('2d');
  if (!ctx) throw new Error('2D canvas is unavailable');
  return { element, ctx };
}

function toTexture(element: HTMLCanvasElement, anisotropy: number, wraps: boolean): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = wraps ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.anisotropy = anisotropy;
  return texture;
}

/** Text squeezed or stretched to fill a width. */
function lettering(ctx: Ctx, value: string, x: number, y: number, width: number, size: number, color: string): void {
  ctx.save();
  ctx.font = `${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.translate(x, y + size * 0.03);
  ctx.scale(Math.min(1.3, width / ctx.measureText(value).width), 1);
  ctx.fillText(value, 0, 0);
  ctx.restore();
}

/** The soft shade of the seam round a panel. */
function keyline(ctx: Ctx, rng: Rng, x: number, y: number, w: number, h: number, width: number): void {
  ctx.strokeStyle = 'rgba(20,30,40,0.25)';
  ctx.lineCap = 'round';
  const corners = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] as const;
  corners.forEach(([ax, ay], i) => {
    const [bx, by] = corners[(i + 1) % 4]!;
    ctx.lineWidth = width * rng.range(0.4, 0.62);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo((ax + bx) / 2 + rng.range(-1, 1), (ay + by) / 2 + rng.range(-1, 1), bx, by);
    ctx.stroke();
  });
}

function rust(ctx: Ctx, rng: Rng, x: number, y: number, w: number, h: number, count: number): void {
  for (let i = 0; i < count; i++) {
    const [sx, sy, length] = [x + rng.range(0.02, 0.98) * w, y + rng.range(0, 0.7) * h, rng.range(0.1, 0.4) * h];
    ctx.fillStyle = `rgba(74,34,16,${rng.range(0.25, 0.6)})`;
    ctx.beginPath();
    ctx.moveTo(sx - 2, sy);
    ctx.lineTo(sx + rng.range(2, 6), sy);
    ctx.lineTo(sx + 1, Math.min(y + h, sy + length));
    ctx.fill();
  }
}

export function atlasTexture(spec: StageSpec, setting: SettingId, anisotropy: number): THREE.CanvasTexture {
  const { element, ctx } = sheet(SIZE, SIZE);
  const rng = createRng(61);
  const fill = (color: string, x: number, y: number, w: number, h: number): void => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  fill('#ffffff', 0, 0, SIZE, SIZE);

  // Title over the lip.
  fill(RED, 0, 0, 1024, 256);
  fill(PAPER, 0, 206, 1024, 50);
  lettering(ctx, spec.name.toUpperCase(), 512, 106, 900, 176, PAPER);
  lettering(ctx, `${spec.count} ${spec.unit.many.toUpperCase()}   /   ONE CAR   /   NO REFUNDS`, 512, 231, 800, 34, INK);
  keyline(ctx, rng, 4, 4, 1016, 248, 7);
  SPONSORS[setting].forEach(([title, line, back, color, second], i) => {
    const x = 1024 + i * 512;
    fill(back, x, 0, 512, 256);
    lettering(ctx, title, x + 256, 98, 440, 108, color);
    lettering(ctx, line, x + 256, 196, 440, 46, second);
    keyline(ctx, rng, x + 4, 4, 504, 248, 7);
  });

  for (let i = 0; i < DISTANCE_COUNT; i++) {
    const [x, y] = [(i % 8) * 256, 256 + Math.floor(i / 8) * 128];
    fill('#0f7a45', x, y, 256, 128);
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = 7;
    ctx.strokeRect(x + 9, y + 9, 238, 110);
    lettering(ctx, `${(i + 1) * DISTANCE_STEP_M} m`, x + 128, y + 64, 190, 92, PAPER);
    keyline(ctx, rng, x + 3, y + 3, 250, 122, 5);
  }
  for (let n = 1; n <= 40; n++) {
    const [x, y] = [((n - 1) % NUMBERS_PER_ROW) * 128, 512 + Math.floor((n - 1) / NUMBERS_PER_ROW) * 128];
    fill(PAPER, x, y, 128, 128);
    lettering(ctx, String(n), x + 64, y + 66, n > 9 ? 100 : 56, 118, n === spec.count ? RED : INK);
    keyline(ctx, rng, x + 4, y + 4, 120, 120, 6);
  }

  const slant = (x: number, y: number, w: number, h: number, back: string, front: string, pitch: number): void => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    fill(back, x, y, w, h);
    ctx.fillStyle = front;
    for (let i = -h; i < w + h; i += pitch * 2) {
      ctx.beginPath();
      ctx.moveTo(x + i, y + h);
      ctx.lineTo(x + i + pitch, y + h);
      ctx.lineTo(x + i + pitch + h, y);
      ctx.lineTo(x + i + h, y);
      ctx.fill();
    }
    ctx.restore();
  };
  slant(128, 896, 256, 64, YELLOW, INK, 32);
  fill(PAPER, 384, 896, 256, 64);
  ctx.fillStyle = RED;
  for (let i = 0; i < 4; i++) {
    const x = 384 + i * 64;
    ctx.beginPath();
    for (const [px, py] of [[0, 0], [32, 0], [60, 32], [32, 64], [0, 64], [28, 32]] as const) ctx.lineTo(x + px, 896 + py);
    ctx.fill();
  }
  fill(PAPER, 640, 896, 256, 64);
  for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) fill('#14161b', 640 + i * 16, 896 + j * 16, 16, 16);
  fill('#e9e3d3', 896, 896, 256, 64);
  for (let i = 0; i < 6; i++) {
    fill('#23303f', 906 + i * 42, 908, 30, 38);
    fill('#7fb6d6', 909 + i * 42, 911, 11, 32);
  }
  fill('#c79a5e', 1152, 896, 256, 64);
  for (let i = 0; i < 4; i++) {
    fill(i % 2 ? '#b98a50' : '#d3a869', 1152, 896 + i * 16, 256, 14);
    fill('rgba(52,30,14,0.7)', 1152, 896 + i * 16 + 13, 256, 3);
  }

  const liveries = (kind: keyof typeof LIVERY, paint: (i: number, x: number, y: number) => void): void => {
    for (let i = 0; i < LIVERY_COUNT; i++) paint(i, (i % 3) * LIVERY_WIDTH, LIVERY[kind].top + Math.floor(i / 3) * LIVERY[kind].height);
  };
  if (setting === 'harbour') liveries('container', (i, x, y) => {
    const [name, back, ink] = CONTAINERS[i]!;
    fill(back, x, y, 640, 144);
    for (let k = 0; k < 40; k++) {
      fill('rgba(0,0,0,0.2)', x + k * 12.5, y + 10, 4, 124);
      fill('rgba(255,255,255,0.14)', x + k * 12.5 + 5, y + 10, 3, 124);
    }
    fill(back, x + 40, y + 34, 420, 76);
    lettering(ctx, name, x + 250, y + 73, 400, 72, ink);
    // Doors, with their lock bars.
    fill(back, x + 502, y, 138, 144);
    fill('rgba(0,0,0,0.65)', x + 569, y + 6, 4, 132);
    for (const bx of [522, 548, 588, 614]) {
      fill('#d9d6cc', x + bx, y + 10, 5, 124);
      fill('#1a1d22', x + bx - 6, y + 76, 17, 8);
    }
    rust(ctx, rng, x, y, 640, 144, 16);
    keyline(ctx, rng, x + 3, y + 3, 494, 138, 6);
    keyline(ctx, rng, x + 505, y + 3, 132, 138, 6);
  });
  if (setting === 'depot') liveries('bus', (i, x, y) => {
    const [route, back, ink] = BUSES[i]!;
    const glass = (gx: number, gy: number, w: number, h: number): void => {
      fill('#1d2a38', x + gx, y + gy, w, h);
      fill('#6fa9cc', x + gx + 4, y + gy + 4, w * 0.36, h - 8);
    };
    fill(back, x, y, 640, 200);
    fill(PAPER, x, y + 86, 500, 26);
    lettering(ctx, route, x + 300, y + 100, 280, 24, INK);
    for (let k = 0; k < 8; k++) glass(14 + k * 60, 22, 52, 48);
    for (let k = 1; k < 8; k++) glass(14 + k * 60, 122, 52, 42);
    // Door at the front.
    glass(12, 118, 24, 74);
    glass(40, 118, 24, 74);
    glass(514, 24, 114, 50);
    fill(INK, x + 520, y + 80, 102, 26);
    lettering(ctx, route.split('  ')[0]!, x + 571, y + 94, 60, 26, YELLOW);
    glass(514, 112, 114, 48);
    fill('#fff2b0', x + 514, y + 172, 22, 14);
    fill('#fff2b0', x + 606, y + 172, 22, 14);
    fill(ink, x, y + 192, 640, 8);
    keyline(ctx, rng, x + 3, y + 3, 494, 194, 6);
    keyline(ctx, rng, x + 505, y + 3, 132, 194, 6);
  });
  if (setting === 'caravans') liveries('caravan', (i, x, y) => {
    const [name, band] = CARAVANS[i]!;
    fill('#f3eddc', x, y, 640, 168);
    fill(band, x, y + 96, 640, 34);
    fill('#1d2a38', x + 36, y + 34, 104, 48);
    fill('#1d2a38', x + 300, y + 34, 104, 48);
    fill('#f7e3c0', x + 42, y + 38, 34, 40);
    fill('#f7e3c0', x + 362, y + 38, 36, 40);
    fill('#e6dfca', x + 186, y + 26, 64, 124);
    keyline(ctx, rng, x + 186, y + 26, 64, 124, 4);
    fill('#1d2a38', x + 196, y + 38, 44, 40);
    lettering(ctx, name, x + 348, y + 114, 140, 30, PAPER);
    fill('#1d2a38', x + 470, y + 30, 142, 54);
    fill('#7fb6d6', x + 476, y + 36, 50, 42);
    keyline(ctx, rng, x + 3, y + 3, 434, 162, 5);
    keyline(ctx, rng, x + 445, y + 3, 192, 162, 5);
  });

  // Filing cabinet: four drawers, one of them not quite shut.
  fill('#8d9a86', 1920, 1024, 128, 352);
  for (let i = 0; i < 4; i++) {
    const y = 1030 + i * 56;
    fill(i === 1 ? '#a8b59f' : '#98a690', 1926, y, 116, 50);
    fill('#fbf6e2', 1966, y + 8, 36, 15);
    fill('#22282a', 1968, y + 30, 32, 7);
    keyline(ctx, rng, 1926, y, 116, 50, 4);
  }
  keyline(ctx, rng, 1923, 1027, 122, 226, 5);
  fill('#5d6673', 1920, 1376, 128, 128);
  for (let y = 1376; y < 1504; y += 12) {
    fill('rgba(20,24,32,0.45)', 1920, y, 128, 3);
    fill('rgba(255,255,255,0.16)', 1920, y + 4, 128, 2);
  }
  keyline(ctx, rng, 1923, 1379, 122, 122, 5);
  return toTexture(element, anisotropy, false);
}

// ------------------------------------------------------------------ paint on the ground

/** Regions of the paint sheet. */
export const PAINT_SOLID: UvRect = [0.02, 0.02, 0.1, 0.1];
export const PAINT_HAZARD: UvRect = [0.127, 0.002, 0.623, 0.123];
export const PAINT_CHECKER: UvRect = [0.627, 0.002, 0.998, 0.123];
export const PAINT_ARROW: UvRect = [0.002, 0.127, 0.248, 0.498];
export const paintedDistance = (i: number): UvRect => {
  const [x, y] = [(i % 4) / 4, 1 - (Math.floor(i / 4) + 1) / 8];
  return [x + 0.002, y + 0.002, x + 0.248, y + 0.123];
};

/** White numbers and lines with clear ground between them. */
export function paintTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const { element, ctx } = sheet(size, size);
  const rng = createRng(62);
  const white = 'rgba(250,248,240,0.95)';
  for (let i = 0; i < DISTANCE_COUNT; i++) lettering(ctx, String((i + 1) * DISTANCE_STEP_M), (i % 4) * 256 + 128, Math.floor(i / 4) * 128 + 66, 226, 128, white);
  ctx.fillStyle = white;
  ctx.fillRect(0, size * 0.88, size * 0.12, size * 0.12);
  const [hx, hy, hw, hh] = [size * 0.125, size * 0.875, size * 0.5, size * 0.125];
  ctx.fillStyle = YELLOW;
  ctx.fillRect(hx, hy, hw, hh);
  ctx.save();
  ctx.beginPath();
  ctx.rect(hx, hy, hw, hh);
  ctx.clip();
  ctx.fillStyle = INK;
  for (let i = -2; i < 9; i++) {
    ctx.beginPath();
    for (const [px, py] of [[0, hh], [36, hh], [36 + hh, 0], [hh, 0]] as const) ctx.lineTo(hx + i * 72 + px, hy + py);
    ctx.fill();
  }
  ctx.restore();
  for (let i = 0; i < 12; i++) for (let j = 0; j < 4; j++) {
    ctx.fillStyle = (i + j) % 2 ? INK : PAPER;
    ctx.fillRect(size * 0.625 + i * 32, hy + j * 32, 32, 32);
  }
  ctx.fillStyle = white;
  ctx.fillRect(100, 640, 56, 220);
  ctx.beginPath();
  for (const [px, py] of [[128, 520], [236, 660], [20, 660]] as const) ctx.lineTo(px, py);
  ctx.fill();
  // Wear.
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 1500; i++) {
    ctx.fillStyle = `rgba(0,0,0,${rng.range(0.3, 0.8)})`;
    ctx.fillRect(rng.range(0, size), rng.range(0, size * 0.87), rng.range(1, 5), rng.range(1, 7));
  }
  return toTexture(element, anisotropy, false);
}

/** Concrete in bays, with joints and cracks; tinted by vertex colour. Covers 8 m. */
export function slabTexture(anisotropy: number): THREE.CanvasTexture {
  const { element, ctx } = sheet(512, 512);
  const rng = createRng(63);
  ctx.fillStyle = '#d9d7d2';
  ctx.fillRect(0, 0, 512, 512);
  for (const [x, y] of [[0, 0], [256, 0], [0, 256], [256, 256]] as const) {
    ctx.fillStyle = rng.chance(0.5) ? `rgba(255,255,255,${rng.range(0.04, 0.16)})` : `rgba(40,44,50,${rng.range(0.02, 0.1)})`;
    ctx.fillRect(x, y, 256, 256);
  }
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = rng.chance(0.45) ? 'rgba(255,255,255,0.3)' : 'rgba(30,38,44,0.32)';
    ctx.fillRect(rng.range(0, 512), rng.range(0, 512), rng.range(1, 3), rng.range(1, 4));
  }
  ctx.strokeStyle = 'rgba(22,30,34,0.7)';
  ctx.lineWidth = 4;
  for (const k of [0, 256, 512]) {
    ctx.beginPath();
    ctx.moveTo(k, 0);
    ctx.lineTo(k, 512);
    ctx.moveTo(0, k);
    ctx.lineTo(512, k);
    ctx.stroke();
  }
  ctx.lineWidth = 2.5;
  for (let i = 0; i < 5; i++) {
    let [x, y] = [rng.range(60, 440), rng.range(60, 400)];
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 6; k++) ctx.lineTo((x += rng.range(-18, 18)), (y += rng.range(4, 18)));
    ctx.stroke();
  }
  return toTexture(element, anisotropy, true);
}
