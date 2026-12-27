import * as THREE from 'three';
import { createRng } from '../track/rng.ts';
import type { Rng } from '../track/rng.ts';
import { TINT_FRAGMENT, backdropMaterial, backdropMesh } from '../track/sky.ts';
import { flashAt } from './flash.ts';

const BOLTS = 5;
const HOLD_S = 0.42;

/** Written down for a run this long, then over again. */
const STRIKES = 200;

/** Forked lightning on the backdrop, and how bright the world is while it lasts. Every run gets the same strikes. */
export class Lightning {
  readonly mesh: THREE.Mesh;
  /** 0..1: how far the flash lights everything up. */
  flash = 0;
  /** Told how far away each strike is, metres. */
  onStrike: ((distanceMeters: number) => void) | null = null;
  private readonly bolts: number[] = [];
  /** Three numbers a strike: when, which bolt, how far off. */
  private readonly strikes = new Float64Array(STRIKES * 3);
  private readonly periodS: number;
  private last = -1;
  /** The latest one was kept back. */
  private isSilent = false;

  constructor(seed: number, every: number) {
    const rng = createRng(seed + 1500);
    const positions: number[] = [];
    for (let i = 0; i < BOLTS; i++) {
      this.bolts.push(positions.length / 3);
      addBolt(positions, rng, -0.25 + (i / BOLTS) * 1.5 + rng.range(-0.1, 0.1), rng.range(0.42, 0.62), 0, 0.011);
    }
    this.bolts.push(positions.length / 3);
    let at = every * 0.5;
    for (let i = 0; i < STRIKES; i++) {
      this.strikes.set([at, Math.floor(rng.next() * BOLTS), rng.range(350, 2600)], i * 3);
      at += every * rng.range(0.5, 1.5);
    }
    this.periodS = at;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('tint', new THREE.Float32BufferAttribute(new Float32Array(positions.length).map((_, i) => (i % 3 === 2 ? 1.5 : 1.9)), 3));
    this.mesh = backdropMesh(geometry, backdropMaterial(TINT_FRAGMENT, {}, true), 14);
    this.mesh.visible = false;
  }

  /**
   * The sky so many seconds into the run. `isLive`: this is really happening, so there will be thunder.
   * `isHushed` says whether a strike that long ago has to be left out.
   */
  show(seconds: number, isLive: boolean, isHushed?: (age: number) => boolean): void {
    const { strikes } = this;
    const t = seconds % this.periodS;
    let i = this.last >= 0 && strikes[this.last * 3]! <= t ? this.last : -1;
    while (i + 1 < STRIKES && strikes[(i + 1) * 3]! <= t) i++;
    const isNew = i !== this.last;
    this.last = i;
    const age = i < 0 ? Infinity : t - strikes[i * 3]!;
    // Asked once a strike: an answer that changed halfway would flicker.
    if (isNew) this.isSilent = isHushed?.(age) ?? false;
    this.flash = this.isSilent ? 0 : flashAt(age);
    this.mesh.visible = age < HOLD_S && !this.isSilent;
    if (i < 0 || !isNew || this.isSilent) return;
    const bolt = strikes[i * 3 + 1]!;
    this.mesh.geometry.setDrawRange(this.bolts[bolt]!, this.bolts[bolt + 1]! - this.bolts[bolt]!);
    if (isLive) this.onStrike?.(strikes[i * 3 + 2]!);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** A crooked line down the sky from `top` to `bottom` elevation, tapering, with a fork or two. */
function addBolt(out: number[], rng: Rng, azimuth: number, top: number, bottom: number, width: number): void {
  const steps = Math.max(3, Math.round((top - bottom) / 0.055));
  let x = azimuth;
  let last: [number, number, number] = [x, top, width];
  for (let i = 1; i <= steps; i++) {
    x += rng.range(-0.055, 0.055);
    const next: [number, number, number] = [x, top + ((bottom - top) * i) / steps, width * (1 - 0.75 * (i / steps))];
    const at = ([a, e]: readonly number[], w: number): number[] => [Math.sin(a! + w) * Math.cos(e!), Math.sin(e!), -Math.cos(a! + w) * Math.cos(e!)];
    const [a, b, c, d] = [at(last, -last[2] / 2), at(last, last[2] / 2), at(next, next[2] / 2), at(next, -next[2] / 2)];
    out.push(...a, ...b, ...c, ...a, ...c, ...d);
    if (width > 0.006 && rng.chance(0.32)) addBolt(out, rng, x, next[1], Math.max(bottom, next[1] - rng.range(0.1, 0.22)), next[2] * 0.6);
    last = next;
  }
}
