import type * as THREE from 'three';
import { createRng } from '../track/rng.ts';
import { canvas, grain, toTexture } from '../track/textures.ts';
import type { Ctx } from '../track/textures.ts';

const BLUE = 'rgba(58,84,170,';

/** Both ends of a soft shape, so that it carries on over the sheet's top and bottom edge. */
function wrapped(ctx: Ctx, y: number, reach: number, draw: () => void): void {
  const { height } = ctx.canvas;
  const again = y < reach ? height : y > height - reach ? -height : 0;
  for (const shift of again ? [0, again] : [0]) {
    ctx.save();
    ctx.translate(0, shift);
    draw();
    ctx.restore();
  }
}

/** Packed snow, 16 m across and 32 m along like the asphalt sheet, so the road mesh can wear either. */
export function snowRoadTexture(anisotropy: number): THREE.CanvasTexture {
  const { element, ctx } = canvas(1024, 2048);
  const rng = createRng(61);
  ctx.fillStyle = '#e9effb';
  ctx.fillRect(0, 0, 1024, 2048);
  grain(ctx, rng, 7, 20, 9);
  // Ruts where everybody drove: pressed down in the middle, a lit shoulder on the side away from the sun.
  for (const x of [66, 196, 322, 448, 578, 704, 830, 956]) {
    const rut = ctx.createLinearGradient(x - 34, 0, x + 34, 0);
    for (const [stop, tone] of [[0, `${BLUE}0)`], [0.24, `${BLUE}0.26)`], [0.42, `${BLUE}0.15)`], [0.72, `${BLUE}0.1)`], [0.8, 'rgba(255,255,255,0.75)'], [1, 'rgba(255,255,255,0)']] as const) rut.addColorStop(stop, tone);
    ctx.fillStyle = rut;
    ctx.fillRect(x - 34, 0, 68, 2048);
    // The print of the tread, worn away in places.
    for (let y = 0; y < 2048; y += 16) {
      const worn = 0.5 + 0.5 * Math.sin((y / 2048) * Math.PI * 2 * 3 + x);
      ctx.fillStyle = `${BLUE}${(0.05 + 0.13 * worn * rng.next()).toFixed(3)})`;
      ctx.fillRect(x - 15, y, 13, 7);
      ctx.fillRect(x + 1, y + 8, 13, 7);
    }
  }
  // Loose lumps between them, lit from one side.
  for (let i = 0; i < 900; i++) {
    const [x, y, r] = [rng.range(0, 1024), rng.range(0, 2048), rng.range(1.2, 5) ** 1.15];
    wrapped(ctx, y, 12, () => {
      ctx.fillStyle = `${BLUE}0.22)`;
      ctx.beginPath();
      ctx.ellipse(x + r * 0.55, y + r * 0.45, r * 1.2, r * 0.9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  return toTexture(element, anisotropy);
}

/** Untouched snow: soft wind ripples. */
export function snowGroundTexture(anisotropy: number): THREE.CanvasTexture {
  const { element, ctx } = canvas(512, 512);
  const rng = createRng(62);
  ctx.fillStyle = '#f3f6ff';
  ctx.fillRect(0, 0, 512, 512);
  grain(ctx, rng, 5, 16, 5);
  for (let i = 0; i < 26; i++) {
    const [x, y, w, h] = [rng.range(90, 420), rng.range(0, 512), rng.range(40, 90), rng.range(7, 15)];
    wrapped(ctx, y, 32, () => {
      ctx.translate(x, y);
      ctx.scale(w, h);
      // Shaded on one side of the crest, lit on the other.
      for (const [dy, tone, strength] of [[0.35, BLUE, 0.2], [-0.35, 'rgba(255,255,255,', 0.9]] as const) {
        const soft = ctx.createRadialGradient(0, dy, 0, 0, dy, 1);
        soft.addColorStop(0, `${tone}${strength})`);
        soft.addColorStop(1, `${tone}0)`);
        ctx.fillStyle = soft;
        ctx.beginPath();
        ctx.arc(0, dy, 1, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }
  return toTexture(element, anisotropy);
}

/** Half the width of the ploughed lane's sheet beyond the lane itself, metres. */
export const LANE_MARGIN_M = 0.8;
export const LANE_TILE_M = 16;
/** Beyond the margin, how far the torn edge reaches into the sheet, as a share of its width. Inside that nothing shows through. */
export const LANE_TORN = 0.095;

/** Wet asphalt the plough has bared, fading into torn snow at both sides. `halfWidth` in metres. */
export function ploughedLaneTexture(anisotropy: number, halfWidth: number): THREE.CanvasTexture {
  const { element, ctx } = canvas(512, 1024);
  const rng = createRng(63);
  const m = 512 / (2 * (halfWidth + LANE_MARGIN_M));
  const edge = LANE_MARGIN_M * m;
  // Waves that fit the sheet a whole number of times, so its ends meet.
  const waves = [3, 7, 13, 29, 53].map((n, i) => ({ n, height: 1 / (1 + i), at: [rng.range(0, 7), rng.range(0, 7)] as const }));
  const torn = (side: 0 | 1, inset: number, reach: number, slip: number): [number, number][] =>
    Array.from({ length: 129 }, (_, i): [number, number] => {
      const v = i / 128;
      let x = edge + inset;
      for (const { n, height, at } of waves) x += Math.sin(v * Math.PI * 2 * n + at[side] + slip * n * 0.06) * height * reach;
      return [side ? 512 - x : x, v * 1024];
    });
  const sheet = (inset: number, reach: number, slip: number, color: string): void => {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const [x, y] of torn(0, inset, reach, slip)) ctx.lineTo(x, y);
    for (const [x, y] of torn(1, inset, reach, slip).reverse()) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fill();
  };
  // Slush, thinning out from the bare lane to the packed snow.
  for (let i = 0; i < 9; i++) sheet(-22 + i * 3, 9, i, 'rgba(126,140,178,0.2)');
  for (let i = 0; i < 8; i++) sheet(2 + i * 2.5, 9, i, 'rgba(74,82,106,0.36)');
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  const middle = ctx.createLinearGradient(edge, 0, 512 - edge, 0);
  for (const [stop, tone] of [[0, 0], [0.16, 0.5], [0.3, 0.72], [0.5, 0.45], [0.7, 0.72], [0.84, 0.5], [1, 0]] as const) middle.addColorStop(stop, `rgba(52,58,78,${tone})`);
  ctx.fillStyle = middle;
  ctx.fillRect(0, 0, 512, 1024);
  grain(ctx, rng, 16, 12, 4);
  // Scraped by the blade.
  for (let i = 0; i < 90; i++) {
    const [x, y, length] = [rng.range(edge + 10, 502 - edge), rng.range(0, 1024), rng.range(80, 420)];
    ctx.fillStyle = rng.chance(0.4) ? `rgba(214,226,250,${rng.range(0.06, 0.2).toFixed(3)})` : `rgba(26,30,46,${rng.range(0.08, 0.24).toFixed(3)})`;
    ctx.fillRect(x, y, rng.range(1.5, 5), length);
    if (y + length > 1024) ctx.fillRect(x, y - 1024, rng.range(1.5, 5), length);
  }
  // Snow the blade missed.
  for (let i = 0; i < 60; i++) {
    const [x, y, r] = [rng.chance(0.5) ? rng.range(edge, edge + 56) : rng.range(456 - edge, 512 - edge), rng.range(14, 1010), rng.range(2, 9)];
    ctx.fillStyle = `rgba(236,242,255,${rng.range(0.4, 0.85).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 0.8, r * 1.4, rng.range(-0.3, 0.3), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  return toTexture(element, anisotropy);
}
