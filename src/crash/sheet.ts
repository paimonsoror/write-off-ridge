import * as THREE from 'three';
import { WHITE_CELL } from '../stages/atlas.ts';
import type { UvRect } from '../stages/atlas.ts';
import { INK, PAPER, RED, YELLOW, canvas, toTexture } from '../track/textures.ts';
import type { CrashSpec } from './plan.ts';

const SIZE = 1024;
const FONT = 'Impact, "Arial Narrow Bold", "Arial Black", "Liberation Sans Narrow", sans-serif';
const PINK = '#f8d3d9';
const PEN = '#1c3fa8';

type Box = readonly [x: number, y: number, width: number, height: number];
/** A hair inside, so that nothing next door bleeds in. */
const uv = ([x, y, w, h]: Box): UvRect => [(x + 2) / SIZE, 1 - (y + h - 2) / SIZE, (x + w - 2) / SIZE, 1 - (y + 2) / SIZE];

const BOXES = {
  form: [0, 0, 448, 384], title: [464, 0, 560, 160], stripes: [464, 176, 512, 64], checker: [464, 256, 512, 64],
  mattress: [0, 400, 256, 128], dummy: [272, 400, 128, 128],
  ad0: [464, 336, 560, 112], ad1: [464, 464, 560, 112], ad2: [464, 592, 560, 112], ad3: [464, 720, 560, 112],
} as const satisfies Record<string, Box>;
export const CELL = Object.fromEntries(Object.entries(BOXES).map(([name, box]) => [name, uv(box)])) as Record<keyof typeof BOXES, UvRect>;
export const AD_CELLS = [CELL.ad0, CELL.ad1, CELL.ad2, CELL.ad3] as const;

const ADS: readonly (readonly [text: string, paper: string, ink: string])[] = [
  ['BUMPERS SOLD SEPARATELY', '#12284c', PAPER],
  ['HONK IF UPSIDE DOWN', YELLOW, INK],
  ['WE SAW NOTHING', RED, PAPER],
  ['AIRBAGS: ONE EACH', '#0f8a5f', PAPER],
];

/** Everything written or striped in a crash test, on one sheet. */
export function crashSheet(spec: CrashSpec, anisotropy: number): THREE.CanvasTexture {
  const { element, ctx } = canvas(SIZE, SIZE);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  /** As big as fits. */
  const write = (text: string, [x, y, w, h]: Box, color: string, share = 0.7): void => {
    ctx.font = `${h * share}px ${FONT}`;
    ctx.fillStyle = color;
    const squeeze = Math.min(1, (w * 0.92) / ctx.measureText(text).width);
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2 + h * 0.03);
    ctx.scale(squeeze, squeeze + (1 - squeeze) * 0.4);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };
  const fill = ([x, y, w, h]: Box, color: string): void => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };

  const form = BOXES.form;
  fill(form, PINK);
  fill([0, 0, 448, 70], '#0f5a48');
  write('CLAIM FORM', [0, 0, 448, 70], PAPER, 0.72);
  ctx.strokeStyle = '#0f5a48';
  ctx.lineWidth = 3;
  for (let y = 110; y < 370; y += 42) {
    ctx.beginPath();
    ctx.moveTo(24, y);
    ctx.lineTo(424, y);
    ctx.stroke();
  }
  // Signed already.
  ctx.strokeStyle = PEN;
  ctx.lineWidth = 6;
  ctx.beginPath();
  for (let i = 0; i <= 60; i++) ctx.lineTo(40 + i * 2.6, 340 + Math.sin(i * 0.9) * 16 * Math.cos(i * 0.13));
  ctx.stroke();
  ctx.save();
  ctx.translate(256, 210);
  ctx.rotate(-0.12);
  ctx.strokeStyle = RED;
  ctx.lineWidth = 14;
  ctx.strokeRect(-130, -84, 260, 168);
  write('+1', [-130, -84, 260, 168], RED, 0.92);
  ctx.restore();

  fill(BOXES.title, INK);
  fill([474, 10, 540, 140], YELLOW);
  write('CRASH TEST', [474, 10, 540, 92], INK, 0.95);
  write(spec.name.toUpperCase(), [474, 98, 540, 50], RED, 0.8);

  const stripes = BOXES.stripes;
  fill(stripes, PAPER);
  ctx.save();
  ctx.beginPath();
  ctx.rect(...stripes);
  ctx.clip();
  ctx.fillStyle = RED;
  for (let x = -64; x < 512; x += 128) {
    ctx.beginPath();
    for (const [px, py] of [[0, 64], [64, 64], [128, 0], [64, 0]] as const) ctx.lineTo(stripes[0] + x + px, stripes[1] + py);
    ctx.fill();
  }
  ctx.restore();
  for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) fill([BOXES.checker[0] + i * 32, BOXES.checker[1] + j * 32, 32, 32], (i + j) % 2 ? INK : PAPER);

  const [mx, my, mw, mh] = BOXES.mattress;
  fill(BOXES.mattress, '#eef3fb');
  for (let x = 0; x < mw; x += 32) fill([mx + x, my, 14, mh], '#7fa9dd');
  ctx.strokeStyle = '#4c78b0';
  ctx.lineWidth = 6;
  ctx.strokeRect(mx + 3, my + 3, mw - 6, mh - 6);

  // The mark every dummy wears.
  const [dx, dy, dw, dh] = BOXES.dummy;
  fill(BOXES.dummy, '#f2b632');
  for (let k = 0; k < 4; k++) {
    ctx.beginPath();
    ctx.moveTo(dx + dw / 2, dy + dh / 2);
    ctx.arc(dx + dw / 2, dy + dh / 2, 48, (k * Math.PI) / 2, ((k + 1) * Math.PI) / 2);
    ctx.fillStyle = k % 2 ? INK : PAPER;
    ctx.fill();
  }

  ADS.forEach(([text, paper, ink], i) => {
    const box = BOXES[`ad${i}` as 'ad0'];
    fill(box, paper);
    write(text, box, ink, 0.66);
  });

  // Plain colour comes from here.
  const [u0, v0, u1, v1] = WHITE_CELL;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(u0 * SIZE - 12, (1 - v1) * SIZE - 12, (u1 - u0) * SIZE + 24, (v1 - v0) * SIZE + 24);
  return toTexture(element, anisotropy, 'none');
}

/** Knotted string with nothing between. */
export function netTexture(anisotropy: number): THREE.CanvasTexture {
  const { element, ctx } = canvas(64, 64);
  ctx.clearRect(0, 0, 64, 64);
  ctx.strokeStyle = 'rgba(248,246,236,0.85)';
  ctx.lineWidth = 3;
  for (const [x0, y0, x1, y1] of [[0, 0, 64, 64], [64, 0, 0, 64]] as const) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }
  return toTexture(element, anisotropy);
}
