import * as THREE from 'three';
import type { V3 } from '../mesh/geo.ts';
import { place } from '../mesh/part-builder.ts';
import type { Transform } from '../mesh/part-builder.ts';
import { BONE, FACE, VALUE } from './cockpit-materials.ts';

const W = 1024;
const H = 512;

/** Named cells of the sheet: x, y, width, height in pixels. */
const CELLS = {
  big0: [0, 0, 384, 384],
  big1: [384, 0, 384, 384],
  small0: [768, 0, 128, 128],
  small1: [896, 0, 128, 128],
  small2: [768, 128, 128, 128],
  small3: [896, 128, 128, 128],
  screen: [768, 256, 256, 144],
  /** Both big dials' space as one display. */
  wide: [0, 0, 768, 384],
} as const;
export type Cell = keyof typeof CELLS;

const DIGITS = { x: 0, y: 392, w: 48, h: 80 } as const;
const GLYPHS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'R', 'N', ''];
export const GLYPH = { reverse: 10, neutral: 11, blank: 12 } as const;
const ICONS = { x: 632, y: 408, size: 64 } as const;
const ICON_NAMES = ['handbrake', 'brakeHot', 'engine', 'oil', 'battery', 'hazard'] as const;
export type Icon = (typeof ICON_NAMES)[number];

export interface DialStyle {
  face: string;
  ink: string;
  red: string;
  /** Ring drawn at the edge of the face. */
  ring?: string;
  font?: string;
}

export interface Scale {
  max: number;
  /** Labelled steps, and how many ticks each is split into. */
  step: number;
  ticks: number;
  /** Shown value = label / divide. */
  divide?: number;
  redFrom?: number;
  caption?: string;
  /** Where the needle rests and where it ends, degrees clockwise from straight up. */
  from: number;
  to: number;
}

/** Geometry of the instrument mesh, plus the one texture it reads. The texture is drawn once. */
export interface GaugeData {
  position: Float32Array;
  uv: Float32Array;
  meta: Float32Array;
  tint: Float32Array;
  index: Uint16Array;
}

export type RGB = readonly [number, number, number];
const white: RGB = [1, 1, 1];

export class GaugeSheet {
  readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly position: number[] = [];
  private readonly uv: number[] = [];
  private readonly meta: number[] = [];
  private readonly tint: number[] = [];
  private readonly index: number[] = [];

  constructor(digitFont = '700 72px "Arial Narrow", "DejaVu Sans Condensed", Arial, sans-serif') {
    this.canvas.width = W;
    this.canvas.height = H;
    const ctx = (this.ctx = this.canvas.getContext('2d')!);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = digitFont;
    GLYPHS.forEach((g, i) => ctx.fillText(g, DIGITS.x + (i + 0.5) * DIGITS.w, DIGITS.y + DIGITS.h * 0.54, DIGITS.w - 6));
    ICON_NAMES.forEach((name, i) => this.drawIcon(name, ICONS.x + (i + 0.5) * ICONS.size, ICONS.y + ICONS.size / 2));
  }

  private drawIcon(name: Icon, x: number, y: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = ctx.fillStyle = '#fff';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    const line = (...p: number[]): void => {
      ctx.beginPath();
      for (let i = 0; i < p.length; i += 2) {
        if (i) ctx.lineTo(p[i]!, p[i + 1]!);
        else ctx.moveTo(p[i]!, p[i + 1]!);
      }
      ctx.stroke();
    };
    const arc = (r: number, from = 0, to = 7): void => {
      ctx.beginPath();
      ctx.arc(0, 0, r, from, to);
      ctx.stroke();
    };
    ctx.font = '900 25px Arial, sans-serif';
    switch (name) {
      case 'handbrake':
      case 'brakeHot':
        arc(17);
        arc(25, -0.75, 0.75);
        arc(25, 2.4, 3.9);
        ctx.fillText(name === 'handbrake' ? 'P' : '!', 0, 2);
        break;
      case 'engine':
        line(-22, -4, -22, 12, -14, 12, -8, 18, 14, 18, 14, 10, 22, 10, 22, -8, 14, -8, 8, -14, -14, -14, -14, -4, -22, -4);
        line(-8, -21, 8, -21);
        break;
      case 'oil':
        line(-22, -2, -10, 8, 12, 8, 24, -6, 10, -2, -10, -2, -10, 8);
        ctx.beginPath();
        ctx.arc(22, 10, 4, 0, 7);
        ctx.fill();
        break;
      case 'battery':
        ctx.strokeRect(-22, -10, 44, 26);
        line(-13, -10, -13, -16);
        line(13, -10, 13, -16);
        line(-16, 3, -7, 3);
        line(7, 3, 16, 3);
        line(11.5, -2, 11.5, 8);
        break;
      case 'hazard':
        line(0, -20, 22, 17, -22, 17, 0, -20);
        line(0, -7, 10, 11, -10, 11, 0, -7);
        break;
    }
    ctx.restore();
  }

  /** Draw freely into a cell, in units of its own width (0..1 across, y down). */
  paint(cell: Cell, fn: (ctx: CanvasRenderingContext2D, aspect: number) => void): void {
    const [x, y, w, h] = CELLS[cell];
    const { ctx } = this;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.translate(x, y);
    ctx.scale(w, w);
    fn(ctx, h / w);
    ctx.restore();
  }

  /** Text into a cell. Canvas fonts below a pixel are not honoured everywhere, so scale up to draw. */
  static write(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, weight = '700'): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / 40, size / 40);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${weight} 40px "Arial Narrow", Arial, sans-serif`;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }

  drawDial(cell: Cell, scale: Scale, style: DialStyle): void {
    const isBig = cell.startsWith('big');
    this.paint(cell, (ctx) => {
      ctx.fillStyle = style.face;
      ctx.fillRect(0, 0, 1, 1);
      ctx.translate(0.5, 0.5);
      const at = (value: number): number => ((scale.from + ((scale.to - scale.from) * value) / scale.max) * Math.PI) / 180;
      const spoke = (a: number, r0: number, r1: number, w: number, color: string): void => {
        ctx.strokeStyle = color;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(Math.sin(a) * r0, -Math.cos(a) * r0);
        ctx.lineTo(Math.sin(a) * r1, -Math.cos(a) * r1);
        ctx.stroke();
      };
      if (style.ring) {
        ctx.strokeStyle = style.ring;
        ctx.lineWidth = 0.018;
        ctx.beginPath();
        ctx.arc(0, 0, 0.485, 0, 7);
        ctx.stroke();
      }
      const red = scale.redFrom ?? Infinity;
      if (red < scale.max) {
        ctx.strokeStyle = style.red;
        ctx.lineWidth = isBig ? 0.035 : 0.06;
        ctx.beginPath();
        ctx.arc(0, 0, 0.45, at(red) - Math.PI / 2, at(scale.max) - Math.PI / 2);
        ctx.stroke();
      }
      const count = Math.round((scale.max / scale.step) * scale.ticks);
      for (let i = 0; i <= count; i++) {
        const value = (i * scale.step) / scale.ticks;
        const isMajor = i % scale.ticks === 0;
        spoke(at(value), isMajor ? 0.375 : 0.415, 0.465, isMajor ? (isBig ? 0.022 : 0.045) : 0.01, value >= red ? style.red : style.ink);
      }
      ctx.fillStyle = style.ink;
      if (isBig) {
        // Long scales are numbered at every other mark, so the figures can stay large.
        const stride = scale.step * (scale.max / scale.step > 6.5 && scale.max / (scale.divide ?? 1) >= 100 ? 2 : 1);
        for (let v = 0; v <= scale.max + 1e-6; v += stride) {
          GaugeSheet.write(ctx, String(Math.round(v / (scale.divide ?? 1))), Math.sin(at(v)) * 0.285, -Math.cos(at(v)) * 0.285, 0.105, style.font);
        }
      }
      if (scale.caption) GaugeSheet.write(ctx, scale.caption, 0, isBig ? 0.17 : 0.27, isBig ? 0.06 : 0.15, '600');
    });
  }

  // ------------------------------------------------------------------ geometry

  private push(corners: readonly V3[], uvs: readonly (readonly [number, number])[], tint: RGB, bone: number, kind: number, value: number, span: number): void {
    const base = this.position.length / 3;
    corners.forEach((p, i) => {
      this.position.push(...p);
      this.uv.push(...uvs[i]!);
      this.tint.push(...tint);
      this.meta.push(bone, kind, value, span);
    });
    for (let i = 1; i + 1 < corners.length; i++) this.index.push(base, base + i, base + i + 1);
  }

  /** Upright rectangle on a mount, facing the driver. */
  private rect(xf: Transform, w: number, h: number, uv: readonly [number, number, number, number], tint: RGB, bone: number, kind: number, value: number, span = 0): void {
    const c: V3[] = [[-w / 2, -h / 2, 0], [w / 2, -h / 2, 0], [w / 2, h / 2, 0], [-w / 2, h / 2, 0]];
    const [u0, v0, u1, v1] = uv;
    this.push(c.map(xf), [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], tint, bone, kind, value, span);
  }

  private static uvOf(x: number, y: number, w: number, h: number): readonly [number, number, number, number] {
    const e = 0.75;
    return [(x + e) / W, 1 - (y + h - e) / H, (x + w - e) / W, 1 - (y + e) / H];
  }

  /** A drawn cell as a flat picture. `size` is its width in metres. */
  picture(cell: Cell, at: V3, tilt: number, turn: number, size: number, tint: RGB = white, bone: number = BONE.dash): void {
    const [x, y, w, h] = CELLS[cell];
    this.rect(place(at, tilt, turn), size, (size * h) / w, GaugeSheet.uvOf(x, y, w, h), tint, bone, FACE.picture, 0);
  }

  /** A drawn dial as a disc. */
  disc(cell: Cell, at: V3, tilt: number, turn: number, radius: number, tint: RGB = white): void {
    const [x, y, w, h] = CELLS[cell];
    const xf = place(at, tilt, turn);
    const n = 28;
    const ring = Array.from({ length: n }, (_, i): readonly [number, number] => [Math.cos((i / n) * Math.PI * 2), Math.sin((i / n) * Math.PI * 2)]);
    this.push(
      ring.map(([c, s]) => xf([c * radius, s * radius, 0])),
      ring.map(([c, s]) => [(x + w * (0.5 + c * 0.497)) / W, 1 - (y + h * (0.5 - s * 0.497)) / H] as const),
      tint,
      BONE.dash,
      FACE.picture,
      0,
      0,
    );
  }

  /** Needle about its own origin, pointing up; its bone puts it on the dial. */
  needle(bone: number, length: number, width: number, tint: RGB, cap: RGB = [0.02, 0.02, 0.022]): void {
    const z = 0.004;
    const uv = [[0, 0], [0, 0], [0, 0], [0, 0]] as const;
    this.push([[-width / 2, -length * 0.22, z], [width / 2, -length * 0.22, z], [width * 0.18, length, z], [-width * 0.18, length, z]], uv, tint, bone, FACE.plain, 0, 0);
    const n = 10;
    const r = length * 0.13;
    const hub = Array.from({ length: n }, (_, i): V3 => [Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r, z + 0.002]);
    this.push(hub, hub.map(() => [0, 0] as const), cap, bone, FACE.plain, 0, 0);
  }

  digit(value: number, at: V3, tilt: number, turn: number, height: number, tint: RGB, bone: number = BONE.dash): void {
    this.rect(place(at, tilt, turn), height * 0.62, height, GaugeSheet.uvOf(DIGITS.x, DIGITS.y, DIGITS.w, DIGITS.h), tint, bone, FACE.digit, value, DIGITS.w / W);
  }

  lamp(icon: Icon, at: V3, tilt: number, turn: number, size: number, tint: RGB): void {
    const i = ICON_NAMES.indexOf(icon);
    const uv = GaugeSheet.uvOf(ICONS.x + i * ICONS.size + 3, ICONS.y + 3, ICONS.size - 6, ICONS.size - 6);
    this.rect(place(at, tilt, turn), size, size, uv, tint, BONE.dash, FACE.lamp, VALUE[icon]);
  }

  bar(value: number, at: V3, tilt: number, turn: number, w: number, h: number, tint: RGB): void {
    this.rect(place(at, tilt, turn), w, h, [0, 0, 1, 1], tint, BONE.dash, FACE.bar, value);
  }

  /** Flat coloured patch, e.g. a lit button or a display's backing. */
  patch(at: V3, tilt: number, turn: number, w: number, h: number, tint: RGB, bone: number = BONE.dash): void {
    this.rect(place(at, tilt, turn), w, h, [0, 0, 1, 1], tint, bone, FACE.plain, 0);
  }

  /** Fracture lines over an instrument, hidden until the dash has taken a beating. */
  fracture(at: V3, tilt: number, turn: number, radius: number, seed: number): void {
    const xf = place(at, tilt, turn);
    const uv = [[0, 0], [0, 0], [0, 0]] as const;
    let s = seed;
    const rnd = (): number => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
    const c: readonly [number, number] = [(rnd() - 0.5) * radius * 0.8, (rnd() - 0.5) * radius * 0.8];
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = ((i + rnd() * 0.7) / n) * Math.PI * 2;
      let p = c;
      for (let k = 0; k < 2; k++) {
        const b = a + (rnd() - 0.5) * 0.5;
        const l = radius * (0.35 + rnd() * 0.5);
        const q: readonly [number, number] = [p[0] + Math.cos(b) * l, p[1] + Math.sin(b) * l];
        if (Math.hypot(...q) > radius) break;
        const w = 0.0011;
        this.push(
          [xf([p[0] - Math.sin(b) * w, p[1] + Math.cos(b) * w, 0.007]), xf([p[0] + Math.sin(b) * w, p[1] - Math.cos(b) * w, 0.007]), xf([q[0], q[1], 0.007])],
          uv,
          [0.62, 0.68, 0.7],
          BONE.dash,
          FACE.crack,
          VALUE.broken,
          0,
        );
        p = q;
      }
    }
  }

  build(): GaugeData {
    return {
      position: new Float32Array(this.position),
      uv: new Float32Array(this.uv),
      meta: new Float32Array(this.meta),
      tint: new Float32Array(this.tint),
      index: new Uint16Array(this.index),
    };
  }
}

export function sheetTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
