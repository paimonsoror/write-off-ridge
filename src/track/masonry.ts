import * as THREE from 'three';
import { RAIL_THICKNESS, RAIL_TOP, PILLAR_SINK, railLateral } from './layout.ts';
import type { Course } from './layout.ts';
import { sceneryMaterial } from './materials.ts';
import { createRng, noise1 } from './rng.ts';
import { InstanceField, rgb, scaleRgb } from './span-mesh.ts';
import type { InstanceItem } from './span-mesh.ts';

/** Rows of flat stones, and on top of them a row standing on edge. */
const ROWS = 3;
const COPE_M = 0.24;
const AXIS_X = new THREE.Vector3(1, 0, 0);

/** A block nobody squared: corners pulled about, and normals half way to round. */
function block(): THREE.BufferGeometry {
  const rng = createRng(5);
  const g = new THREE.BoxGeometry(2, 2, 2).toNonIndexed();
  g.deleteAttribute('uv');
  const p = g.getAttribute('position');
  const pull = Array.from({ length: 8 }, () => new THREE.Vector3(rng.range(0.74, 1), rng.range(0.78, 1), rng.range(0.78, 1)));
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiply(pull[(v.x > 0 ? 1 : 0) + (v.y > 0 ? 2 : 0) + (v.z > 0 ? 4 : 0)]!);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const n = g.getAttribute('normal');
  const flat = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    flat.fromBufferAttribute(n, i).add(v.fromBufferAttribute(p, i).normalize().multiplyScalar(0.8)).normalize();
    n.setXYZ(i, flat.x, flat.y, flat.z);
  }
  return g;
}

/** Stone that has been out in the rain for some thousand years does not shine. */
function matt(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n#ifdef FILM_LOOK\nfilmGloss = vec2(0.0, 0.5);\n#endif');
}

/** As tall as a column and never wider, but nobody ever measured it: tapered, twisted and broken off on top. */
function menhir(seed: number): THREE.BufferGeometry {
  const rng = createRng(seed);
  const sides = 7;
  // [height, girth] from the ground up.
  const rings = [[-0.5, 0.9], [-0.3, 1], [0, 0.96], [0.24, 0.88], [0.42, 0.74], [0.5, 0.44]] as const;
  const corner = Array.from({ length: sides }, () => rng.range(0.76, 1));
  const [leanX, leanZ] = [rng.range(-0.1, 0.1), rng.range(-0.1, 0.1)];
  const at = (ring: number, side: number): THREE.Vector3 => {
    const [y, girth] = rings[ring]!;
    const k = side % sides;
    const a = (k / sides) * Math.PI * 2 + ring * 0.05;
    const r = girth * corner[k]! * (1 - 0.1 * noise1(ring * 1.7 + k * 3.1, seed));
    // Broken off at a slant.
    const slant = ring >= 3 ? (ring - 2) * 0.045 * Math.sin(a + seed) : 0;
    return new THREE.Vector3(Math.cos(a) * r + leanX * (y + 0.5), y + slant, Math.sin(a) * r + leanZ * (y + 0.5));
  };
  const p: number[] = [];
  const tri = (...corners: THREE.Vector3[]): void => { for (const v of corners) p.push(v.x, v.y, v.z); };
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < sides; k++) {
    const [a, b, c, d] = [at(i, k), at(i, k + 1), at(i + 1, k + 1), at(i + 1, k)];
    tri(a, c, b);
    tri(a, d, c);
  }
  const top = new THREE.Vector3(leanX, 0.51, leanZ);
  for (let k = 0; k < sides; k++) tri(at(rings.length - 1, k), top, at(rings.length - 1, k + 1));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}

/** Walls and standing stones: what the moor had before there was a road through it. */
export function buildMasonry(course: Course, { wall, stone }: { wall: readonly number[]; stone: number }): { fields: InstanceField[]; dispose(): void } {
  const { line, plan, rails } = course;
  const rng = createRng(plan.seed + 77);
  const material = sceneryMaterial({ name: 'stone' }, matt);
  const tones = wall.map((c) => rgb(c));
  const items: InstanceItem[] = [];
  const height = (RAIL_TOP - COPE_M) / ROWS;
  const turn = new THREE.Matrix4();
  const spin = new THREE.Quaternion();
  const [x, y, z] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const run of rails) {
    const [from, to] = [run.s[0]!, run.s[run.s.length - 1]!];
    /** Half sizes: across the wall, up, and along it. */
    const lay = (s: number, middle: number, across: number, tall: number, long: number, shade: number): void => {
      const f = line.frame(s);
      const p = line.point(s, railLateral(run, s) + run.side * (RAIL_THICKNESS * 0.5 + rng.range(-0.03, 0.05)), middle);
      // Turned end for end, or over: that is eight shapes for one.
      const flip = (v: number): number => (rng.chance(0.5) ? v : -v);
      const [i, j] = [flip(1), flip(1)];
      turn.makeBasis(x.copy(f.right).multiplyScalar(across * i), y.copy(f.up).multiplyScalar(tall * j), z.copy(f.tangent).multiplyScalar(-long * i * j));
      const q = turn.clone().multiply(new THREE.Matrix4().makeRotationFromQuaternion(spin.setFromAxisAngle(AXIS_X, rng.range(-0.05, 0.05))));
      items.push({ s, matrix: q.setPosition(p.x, p.y, p.z), color: scaleRgb(tones[Math.min(tones.length - 1, Math.floor(rng.range(0, tones.length)))]!, rng.range(0.8, 1.12) * shade) });
    };
    for (let row = 0; row < ROWS; row++) {
      for (let s = from; s < to;) {
        const long = rng.range(0.4, 0.95);
        lay(s + long / 2, height * (row + 0.5), rng.range(0.23, 0.29), height * rng.range(0.52, 0.6), long * 0.52, 0.72 + 0.09 * row);
        s += long;
      }
    }
    for (let s = from; s < to;) {
      const long = rng.range(0.2, 0.4);
      lay(s + long / 2, RAIL_TOP - COPE_M / 2, rng.range(0.24, 0.3), COPE_M * rng.range(0.5, 0.78), long * 0.5, 1);
      s += long;
    }
  }
  const stones = [0, 1, 2].map((kind) => new InstanceField(menhir(11 + kind), material, plan.pillars.flatMap((p, i) => {
    if (i % 3 !== kind) return [];
    const base = line.point(p.s, p.lateral);
    return [{
      s: p.s,
      matrix: new THREE.Matrix4().compose(
        new THREE.Vector3(base.x, base.y + p.height / 2 - PILLAR_SINK, base.z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.range(0, 6.28)),
        new THREE.Vector3(p.size, p.height, p.size),
      ),
      color: scaleRgb(rgb(stone), rng.range(0.86, 1.08)),
    }];
  }), { cast: true, receive: true }));
  return {
    fields: [new InstanceField(block(), material, items, { cast: true, receive: true }), ...stones],
    dispose: () => material.dispose(),
  };
}
