import type * as THREE from 'three';
import { canvas, toTexture } from '../track/textures.ts';
import type { Ctx } from '../track/textures.ts';
import type { StrikePlan } from './strike-clock.ts';

/** Pixels a side: a sign gets one big cell, a screen four small ones in a row. */
const CELL = 768;
const SMALL = CELL / 2;
const SHEET_W = CELL * 2;
/** Keeps the neighbours from bleeding in. */
const INSET = 1.5;
const FONT = 'Impact, "Arial Narrow Bold", "Arial Black", "Liberation Sans Narrow", sans-serif';

type Cell = readonly [x: number, y: number, width: number, height: number];

/** Everything the falling signs show, on one texture. */
export class StrikeSheet {
  readonly texture: THREE.CanvasTexture;
  /** For each sign, where its pictures are, 0..1 from the top left. A screen has what it says at first, then its numbers from one up. */
  readonly cells: readonly (readonly Cell[])[];

  constructor(plans: readonly StrikePlan[]) {
    const signs = plans.filter((plan) => plan.kind === 'sign').length;
    const rows = Math.ceil(signs / 2) * CELL;
    const { element, ctx } = canvas(SHEET_W, rows + (plans.length - signs) * SMALL);
    const draw = (x: number, y: number, size: number, paint: () => void): Cell => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, size, size);
      ctx.clip();
      ctx.translate(x, y);
      // Everything is drawn on a hundred by a hundred: canvas letters smaller than a pixel come out wrong.
      ctx.scale(size / 100, size / 100);
      paint();
      ctx.restore();
      return [(x + INSET) / SHEET_W, (y + INSET) / element.height, (size - INSET * 2) / SHEET_W, (size - INSET * 2) / element.height];
    };
    let sign = 0;
    let row = rows;
    this.cells = plans.map(({ kind, art }) => {
      if (kind === 'sign') {
        const at = sign++;
        return [draw((at % 2) * CELL, Math.floor(at / 2) * CELL, CELL, () => paintSign(ctx, art))];
      }
      const y = row;
      row += SMALL;
      return [draw(0, y, SMALL, () => paintSign(ctx, art)), ...[1, 2, 3].map((count) => draw(count * SMALL, y, SMALL, () => paintLeader(ctx, count)))];
    });
    this.texture = toTexture(element, 8, 'none');
  }
}

/** Bright rails along both sides and arrows up the middle, so that it reads as a ramp once it is lying down. */
function paintSign(ctx: Ctx, { back, glow, lines }: StrikePlan['art']): void {
  ctx.fillStyle = back;
  ctx.fillRect(0, 0, 100, 100);
  for (const x of [0, 94.5]) {
    for (let i = 0; i < 17; i++) {
      ctx.fillStyle = i % 2 ? '#15181f' : '#ffd23a';
      ctx.beginPath();
      ctx.moveTo(x, i * 6.25);
      ctx.lineTo(x + 5.5, i * 6.25 - 4);
      ctx.lineTo(x + 5.5, i * 6.25 + 2.25);
      ctx.lineTo(x, (i + 1) * 6.25);
      ctx.fill();
    }
  }
  ctx.fillStyle = '#ffd23a';
  ctx.fillRect(0, 0, 100, 3.5);
  ctx.strokeStyle = glow;
  ctx.lineWidth = 3.5;
  for (const [y, alpha] of [[99, 0.95], [89, 0.7], [79, 0.45]] as const) {
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(28, y);
    ctx.lineTo(50, y - 11);
    ctx.lineTo(72, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [value, y, size, color] of lines) {
    ctx.save();
    ctx.font = `${size * 100}px ${FONT}`;
    ctx.translate(50, y * 100);
    ctx.scale(Math.min(1.25, 84 / ctx.measureText(value).width), 1);
    ctx.fillStyle = color;
    // Neon: a glow, and the tube itself on top.
    ctx.shadowColor = color;
    ctx.shadowBlur = 26;
    ctx.fillText(value, 0, 0);
    ctx.shadowBlur = 0;
    ctx.fillText(value, 0, 0);
    ctx.restore();
  }
}

/** The number before the film starts, with its rings and its sweeping hand. */
function paintLeader(ctx: Ctx, count: number): void {
  ctx.fillStyle = '#e9e2cf';
  ctx.fillRect(0, 0, 100, 100);
  ctx.fillStyle = '#b9b09a';
  ctx.beginPath();
  ctx.moveTo(50, 50);
  ctx.arc(50, 50, 80, -Math.PI / 2, -Math.PI / 2 + (Math.PI / 2) * (4 - count));
  ctx.fill();
  ctx.strokeStyle = ctx.fillStyle = '#2a2620';
  ctx.lineWidth = 1.2;
  for (const r of [33, 38]) {
    ctx.beginPath();
    ctx.arc(50, 50, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillRect(0, 49.4, 100, 1.2);
  ctx.fillRect(49.4, 0, 1.2, 100);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `58px ${FONT}`;
  ctx.fillText(String(count), 50, 52);
}
