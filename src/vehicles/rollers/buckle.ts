import type * as THREE from 'three';
import { computeGroupNormals } from '../mesh/part-builder.ts';
import type { PartData } from '../mesh/part-builder.ts';
import { angleOf, TAU } from './shell-kit.ts';

interface Flat {
  angle: number;
  /** Share of the radius lost in the middle of it, and how far it reaches round, in radians. */
  depth: number;
  width: number;
}

const FLATS = 6;
const STEPS = 72;
const near = (a: number): number => a - TAU * Math.round(a / TAU);

/** How far a wheel is from round, and what that does to everything on it. */
export class Buckle {
  private readonly flats: Flat[] = [];
  /** One end pointed, the other blunt: share of the radius, and where the point is. */
  private egg = 0;
  private eggAt = 0;
  /** Out of true like a dropped bicycle wheel, metres at the rim. */
  private warp = 0;
  private warpAt = 0;
  /** Height of the axle over flat ground with each angle at the bottom, as a share of the radius. */
  private readonly stands = new Float32Array(STEPS + 1).fill(1);
  isTrue = true;

  hit(angle: number, depth: number, width: number, most: number): void {
    const same = this.flats.find((f) => Math.abs(near(f.angle - angle)) < f.width * 0.8);
    if (same) {
      same.angle += near(angle - same.angle) * 0.3;
      same.depth = Math.min(most, same.depth + depth * 0.7);
      same.width = Math.max(same.width, width);
    } else {
      if (this.flats.length === FLATS) this.flats.sort((a, b) => b.depth - a.depth).pop();
      this.flats.push({ angle, depth: Math.min(most, depth), width });
    }
    this.measure();
  }

  /** The general shape of things. The first call says where. */
  bend(egg: number, warp: number, at: number): void {
    if (this.egg === 0 && egg > 0) this.eggAt = at;
    if (this.warp === 0 && warp > 0) this.warpAt = at + 1;
    this.egg = egg;
    this.warp = warp;
    this.measure();
  }

  reset(): void {
    this.flats.length = 0;
    this.egg = this.warp = 0;
    this.stands.fill(1);
    this.isTrue = true;
  }

  /** Radius at an angle, as a share of what it was. */
  at(angle: number): number {
    let f = 1;
    for (const { angle: a, depth, width } of this.flats) {
      const d = near(angle - a) / width;
      const shoulder = (Math.abs(d) - 1.55) / 0.5;
      f += depth * (0.22 * Math.exp(-shoulder * shoulder) - Math.exp(-d * d));
    }
    if (this.egg > 0) {
      const a = angle - this.eggAt;
      f += this.egg * (0.55 * Math.cos(a) + 0.6 * Math.cos(2 * a) - 0.25);
    }
    return f;
  }

  /** How far the rim has gone sideways at an angle. */
  side(angle: number): number {
    return this.warp * Math.cos(angle - this.warpAt);
  }

  /** How much higher the axle rides than on a round wheel, as a share of the radius. */
  rise(angle: number): number {
    const t = (near(angle) / TAU + 0.5) * STEPS;
    const i = Math.min(STEPS - 1, Math.floor(t));
    return this.stands[i]! + (this.stands[i + 1]! - this.stands[i]!) * (t - i) - 1;
  }

  private measure(): void {
    this.isTrue = false;
    const shape = Array.from({ length: STEPS }, (_, i) => this.at((i / STEPS - 0.5) * TAU));
    for (let i = 0; i <= STEPS; i++) {
      let high = 0;
      for (let k = -18; k <= 18; k++) high = Math.max(high, shape[(i + k + STEPS) % STEPS]! * Math.cos((k / STEPS) * TAU));
      this.stands[i] = high;
    }
  }

  /** Bends the metal. `isFree` marks vertices that have left. The middle holds; the rim gives. */
  shape(geometry: THREE.BufferGeometry, rest: PartData, radius: number, hub: number, isFree: Uint8Array, scratch: Float32Array): void {
    const position = geometry.getAttribute('position');
    const p = position.array as Float32Array;
    const r = rest.position;
    for (let i = 0; i < p.length; i += 3) {
      if (isFree[i / 3]) continue;
      const [y, z] = [r[i + 1]!, r[i + 2]!];
      const far = Math.hypot(y, z);
      const share = Math.min(1, Math.max(0, (far - hub) / (radius - hub)));
      if (share <= 0) continue;
      const angle = angleOf(y, z);
      const k = 1 + (this.at(angle) - 1) * share * share * (3 - 2 * share);
      p[i] = r[i]! + this.side(angle) * share * share;
      p[i + 1] = y * k;
      p[i + 2] = z * k;
    }
    const normal = geometry.getAttribute('normal');
    computeGroupNormals(p, normal.array as Float32Array, rest.index, rest.normalGroup, scratch);
    position.needsUpdate = normal.needsUpdate = true;
  }
}
