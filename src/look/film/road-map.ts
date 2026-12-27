import * as THREE from 'three';
import { canvas, grain, overEdge, toTexture, wander } from '../../track/textures.ts';
import { createRng } from '../../track/rng.ts';

const M = 1024 / 16;

/** The same 16 by 32 metres of motorway as the track's own sheet, without a pen: worn paint, polished tracks, tar and skid marks. */
export function filmRoadTexture(anisotropy: number): THREE.CanvasTexture {
  const { element, ctx } = canvas(1024, 2048);
  const rng = createRng(211);
  ctx.fillStyle = '#75726f';
  ctx.fillRect(0, 0, 1024, 2048);
  grain(ctx, rng, 5, 34, 9);
  // Resurfaced strips, a shade apart.
  for (const [x, y, w, h, tone] of [[258, 300, 252, 620, 'rgba(40,40,44,0.11)'], [770, 1240, 236, 460, 'rgba(120,114,106,0.12)'], [20, 1500, 232, 380, 'rgba(44,43,46,0.09)']] as const) {
    ctx.fillStyle = tone;
    ctx.fillRect(x, y, w, h);
  }
  // Where the wheels run, the stone is polished; between them, oil.
  for (let lane = 0; lane < 4; lane++) {
    for (const [offset, width, tone] of [[1.05, 0.62, 'rgba(38,36,38,0.3)'], [2.95, 0.62, 'rgba(38,36,38,0.3)'], [2, 0.5, 'rgba(28,25,24,0.22)']] as const) {
      const x = (lane * 4 + offset) * M;
      const g = ctx.createLinearGradient(x - width * M, 0, x + width * M, 0);
      g.addColorStop(0, 'rgba(40,38,40,0)');
      g.addColorStop(0.5, tone);
      g.addColorStop(1, 'rgba(40,38,40,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - width * M, 0, width * 2 * M, 2048);
    }
  }
  const stroke = (points: readonly (readonly [number, number])[], width: number, tone: string): void =>
    overEdge(ctx, () => {
      ctx.strokeStyle = tone;
      ctx.lineWidth = width;
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.beginPath();
      for (const [x, y] of points) ctx.lineTo(x, y);
      ctx.stroke();
    });
  // Skid marks in pairs, and cracks somebody has poured tar into.
  // All of it faint: anything bold on a road has to be a hazard.
  for (let i = 0; i < 6; i++) {
    const [x, y, length, drift] = [rng.range(80, 860), rng.range(0, 2048), rng.range(260, 700), rng.range(-60, 60)];
    for (const side of [0, 1.45 * M]) {
      const points = Array.from({ length: 12 }, (_, k): [number, number] => [x + side + drift * (k / 11) ** 2, y + (length * k) / 11]);
      stroke(points, 11, 'rgba(18,17,18,0.05)');
      stroke(points, 7, 'rgba(18,17,18,0.07)');
    }
  }
  for (let i = 0; i < 6; i++) {
    const [x, y] = [rng.range(60, 960), rng.range(0, 2048)];
    const points = wander(rng, x, y, x + rng.range(-150, 150), y + rng.range(120, 340), 13, 12);
    stroke(points, 5, 'rgba(24,23,24,0.16)');
  }
  const paint = (x: number, y: number, w: number, h: number, tone: string): void => {
    ctx.save();
    ctx.shadowColor = tone;
    ctx.shadowBlur = 2.5;
    ctx.fillStyle = tone;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
    // Paint wears through to the stone in specks, most where tyres cross it.
    for (let i = 0; i < (w * h) / 26; i++) {
      ctx.fillStyle = `rgba(104,101,97,${rng.range(0.15, 0.6)})`;
      ctx.fillRect(x + rng.range(-1, w), y + rng.range(0, h), rng.range(0.8, 2.4), rng.range(0.8, 3.6));
    }
  };
  const line = 0.17 * M;
  paint(0.55 * M, 0, line, 2048, '#e2b13c');
  paint(15.45 * M - line, 0, line, 2048, '#e6e2d6');
  for (let lane = 1; lane < 4; lane++) for (let y = 0; y < 2048; y += 512) paint(lane * 4 * M - line / 2, y + 90, line, 230, '#e6e2d6');
  return toTexture(element, anisotropy);
}
