import * as THREE from 'three';

const SIZE = 512;

/** A small repeatable random source; the strokes must be the same on every visit. */
function createRandom(seed: number): (from?: number, to?: number) => number {
  let state = seed;
  return (from = 0, to = 1) => {
    state = (state * 16807) % 2147483647;
    return from + (state / 2147483647) * (to - from);
  };
}

/** Paint one channel on its own canvas. Everything is drawn wrapped, so the sheet tiles. */
function layer(paint: (ctx: CanvasRenderingContext2D, wrapped: (draw: () => void) => void) => void): Uint8ClampedArray {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  paint(ctx, (draw) => {
    for (const x of [-SIZE, 0, SIZE]) for (const y of [-SIZE, 0, SIZE]) {
      ctx.save();
      ctx.translate(x, y);
      draw();
      ctx.restore();
    }
  });
  return ctx.getImageData(0, 0, SIZE, SIZE).data;
}

/**
 * Diagonal pen strokes, `rows` to the sheet. Brightness falls off across each stroke, so cutting
 * the picture at a level gives thin strokes in half shade and fat ones in deep shade.
 */
function hatching(rows: number, seed: number): Uint8ClampedArray {
  const random = createRandom(seed);
  const pitch = SIZE / rows;
  return layer((ctx, wrapped) => {
    ctx.globalCompositeOperation = 'lighten';
    ctx.lineCap = 'round';
    for (let row = 0; row < rows; row++) {
      let x = random(0, SIZE);
      const end = x + SIZE;
      while (x < end) {
        const length = Math.min(random(0.3, 0.8) * SIZE, end - x);
        const start = x;
        const drift = random(-0.18, 0.18) * pitch;
        const bow = random(-0.12, 0.12) * pitch;
        const weight = random(0.62, 1);
        wrapped(() => {
          // Down to the right at 45 degrees: rows meet themselves at the sheet's edge.
          for (let shell = 6; shell >= 1; shell--) {
            const level = Math.round(255 * (1 - (shell - 1) / 6));
            ctx.fillStyle = `rgb(${level},${level},${level})`;
            const half = pitch * 0.5 * (shell / 6) * weight;
            const taper = length * 0.06 * (6 - shell);
            const along = (t: number, off: number): [number, number] => {
              const s = start + taper + (length - taper * 1.6) * t;
              const o = off + drift * (t - 0.5) + bow * Math.sin(Math.PI * t);
              return [s + o * 0.7, s + row * pitch - o * 0.7];
            };
            ctx.beginPath();
            ctx.moveTo(...along(0, half * 0.5));
            for (let i = 1; i <= 8; i++) ctx.lineTo(...along(i / 8, half * (1 - (i / 8) ** 2)));
            for (let i = 8; i >= 0; i--) ctx.lineTo(...along(i / 8, -half * (1 - (i / 8) ** 2) * 0.8));
            ctx.fill();
          }
        });
        x += length + random(0.01, 0.05) * SIZE;
      }
    }
  });
}

/** Loose nicks, flicks of the pen and spatter. */
function scuffing(): Uint8ClampedArray {
  const random = createRandom(97);
  return layer((ctx, wrapped) => {
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 54; i++) {
      const [x, y] = [random(0, SIZE), random(0, SIZE)];
      const angle = random(-0.5, 0.5) + (random() < 0.3 ? 1.4 : 0);
      const length = random(10, 62);
      const width = random(0.8, 2.6);
      const marks = random() < 0.35 ? 3 : 1;
      wrapped(() => {
        ctx.translate(x, y);
        ctx.rotate(angle);
        for (let m = 0; m < marks; m++) {
          ctx.beginPath();
          ctx.moveTo(m * 5, m * 5.5);
          ctx.quadraticCurveTo(length * 0.4, m * 5.5 - width * 2, length * (1 - m * 0.2), m * 5.5);
          ctx.quadraticCurveTo(length * 0.4, m * 5.5 + width, m * 5, m * 5.5);
          ctx.fill();
        }
      });
    }
    for (let i = 0; i < 90; i++) {
      const [x, y, r] = [random(0, SIZE), random(0, SIZE), random(0.6, 2.4) ** 1.2];
      wrapped(() => {
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * random(0.6, 1), 0, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  });
}

/** Soft blotches that make shadow edges look brushed. */
function blotches(): Uint8ClampedArray {
  const random = createRandom(41);
  return layer((ctx, wrapped) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, SIZE, SIZE);
    for (let i = 0; i < 520; i++) {
      const [x, y, r] = [random(0, SIZE), random(0, SIZE), random(8, 40)];
      const tone = random() < 0.5 ? 0 : 255;
      wrapped(() => {
        if (x + r < 0 || x - r > SIZE) return;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(${tone},${tone},${tone},0.3)`);
        g.addColorStop(1, `rgba(${tone},${tone},${tone},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      });
    }
  });
}

/** One sheet for every surface. R: fine hatching, G: coarse hatching, B: blotches, A: scuffs. */
export function createInkTexture(): THREE.DataTexture {
  const channels = [hatching(32, 5), hatching(9, 23), blotches(), scuffing()];
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  channels.forEach((source, c) => {
    for (let i = 0; i < SIZE * SIZE; i++) pixels[i * 4 + c] = source[i * 4]!;
  });
  const texture = new THREE.DataTexture(pixels, SIZE, SIZE);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
