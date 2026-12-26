import * as THREE from 'three';
import { rgb } from '../track/span-mesh.ts';
import type { Rgb } from '../track/span-mesh.ts';
import { WHITE_CELL } from './atlas.ts';
import type { UvRect } from './atlas.ts';

type P = readonly [number, number, number];

export interface Skin {
  color?: number | Rgb;
  /** Region of the atlas; plain colour without one. */
  uv?: UvRect;
  /** On instanced props, 1: the region moves with the livery. 2: with the number. 3: takes the instance's colour. */
  part?: 0 | 1 | 2 | 3;
}

const tone = (color: number | Rgb = 0xffffff): Rgb => (typeof color === 'number' ? rgb(color) : color);

/** Flat-shaded, coloured, atlas-textured triangles, placed through a movable frame. */
export class ModelBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly colors: number[] = [];
  private readonly parts: number[] = [];
  private readonly frame = new THREE.Matrix4();
  private readonly p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
  private readonly n = new THREE.Vector3();
  private readonly e = new THREE.Vector3();

  /** Everything after this is placed at (x, y, z), turned about the vertical and scaled. */
  at(x: number, y: number, z: number, yaw = 0, scale = 1): this {
    this.frame.makeRotationY(yaw).scale(this.n.set(scale, scale, scale)).setPosition(x, y, z);
    return this;
  }

  get triangleCount(): number {
    return this.positions.length / 9;
  }

  tri(a: P, b: P, c: P, uv: readonly [number, number, number, number, number, number], color: Rgb | readonly [Rgb, Rgb, Rgb], part = 0): void {
    const { p, n, e } = this;
    [a, b, c].forEach((q, i) => p[i]!.set(q[0], q[1], q[2]).applyMatrix4(this.frame));
    n.subVectors(p[1], p[0]).cross(e.subVectors(p[2], p[0]));
    if (n.lengthSq() < 1e-12) return;
    n.normalize();
    p.forEach((q, i) => {
      this.positions.push(q.x, q.y, q.z);
      this.normals.push(n.x, n.y, n.z);
      this.uvs.push(uv[i * 2]!, uv[i * 2 + 1]!);
      const c = (typeof color[0] === 'number' ? color : color[i]) as Rgb;
      this.colors.push(c[0], c[1], c[2]);
      this.parts.push(part);
    });
  }

  /** Counter-clockwise from the bottom left of its picture. */
  quad(a: P, b: P, c: P, d: P, { color, uv = WHITE_CELL, part = 0 }: Skin = {}): void {
    const [u0, v0, u1, v1] = uv;
    const c0 = tone(color);
    this.tri(a, b, c, [u0, v0, u1, v0, u1, v1], c0, part);
    this.tri(a, c, d, [u0, v0, u1, v1, u0, v1], c0, part);
  }

  /** Box by centre and half sizes. `faces` overrides the skin of single sides; null leaves one out. */
  box(
    [x, y, z]: P, [hx, hy, hz]: P, skin: Skin | number,
    faces: { front?: Skin | null; back?: Skin | null; left?: Skin | null; right?: Skin | null; top?: Skin | null; bottom?: Skin | null } = {},
  ): this {
    const base = typeof skin === 'number' ? { color: skin } : skin;
    const v = (i: number, j: number, k: number): P => [x + hx * i, y + hy * j, z + hz * k];
    const face = (own: Skin | null | undefined, a: P, b: P, c: P, d: P): void => {
      if (own !== null) this.quad(a, b, c, d, own ?? base);
    };
    face(faces.back, v(-1, -1, 1), v(1, -1, 1), v(1, 1, 1), v(-1, 1, 1));
    face(faces.front, v(1, -1, -1), v(-1, -1, -1), v(-1, 1, -1), v(1, 1, -1));
    face(faces.right, v(1, -1, 1), v(1, -1, -1), v(1, 1, -1), v(1, 1, 1));
    face(faces.left, v(-1, -1, -1), v(-1, -1, 1), v(-1, 1, 1), v(-1, 1, -1));
    face(faces.top, v(-1, 1, 1), v(1, 1, 1), v(1, 1, -1), v(-1, 1, -1));
    face(faces.bottom, v(-1, -1, -1), v(1, -1, -1), v(1, -1, 1), v(-1, -1, 1));
    return this;
  }

  /** Square bar between two points. */
  beam(a: P, b: P, half: number, color: number): this {
    const from = new THREE.Vector3(...a);
    const along = new THREE.Vector3(...b).sub(from);
    const side = new THREE.Vector3().crossVectors(along, Math.abs(along.y) > along.length() * 0.95 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0)).setLength(half);
    const up = new THREE.Vector3().crossVectors(side, along).setLength(half);
    const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => from.clone().addScaledVector(side, i!).addScaledVector(up, j!));
    for (let k = 0; k < 4; k++) {
      const p = ring[k]!;
      const q = ring[(k + 1) % 4]!;
      this.quad(p.toArray(), q.toArray(), q.clone().add(along).toArray(), p.clone().add(along).toArray(), { color });
    }
    return this;
  }

  /** A side view, [z, y] counter-clockwise with z to the right, pulled out to both sides. Convex. */
  slab(outline: readonly (readonly [number, number])[], halfWidth: number, rim: Skin | ((i: number) => Skin | null), side: Skin): this {
    const zs = outline.map((p) => p[0]);
    const ys = outline.map((p) => p[1]);
    const [z0, z1, y0, y1] = [Math.min(...zs), Math.max(...zs), Math.min(...ys), Math.max(...ys)];
    const [u0, v0, u1, v1] = side.uv ?? WHITE_CELL;
    const color = tone(side.color);
    // Turned round on one side, so writing reads properly from both.
    const uv = ([z, y]: readonly [number, number], isTurned = false): [number, number] => {
      const t = (z - z0) / (z1 - z0);
      return [u0 + (isTurned ? 1 - t : t) * (u1 - u0), v0 + ((y - y0) / (y1 - y0)) * (v1 - v0)];
    };
    for (let i = 1; i + 1 < outline.length; i++) {
      const [p, q, r] = [outline[0]!, outline[i]!, outline[i + 1]!];
      this.tri([halfWidth, p[1], p[0]], [halfWidth, r[1], r[0]], [halfWidth, q[1], q[0]], [...uv(p, true), ...uv(r, true), ...uv(q, true)], color, side.part);
      this.tri([-halfWidth, p[1], p[0]], [-halfWidth, q[1], q[0]], [-halfWidth, r[1], r[0]], [...uv(p), ...uv(q), ...uv(r)], color, side.part);
    }
    outline.forEach((p, i) => {
      const q = outline[(i + 1) % outline.length]!;
      const own = typeof rim === 'function' ? rim(i) : rim;
      if (own) this.quad([-halfWidth, p[1], p[0]], [halfWidth, p[1], p[0]], [halfWidth, q[1], q[0]], [-halfWidth, q[1], q[0]], own);
    });
    return this;
  }

  /** Upright cylinder or cone; `axis` lays it along x or z instead. */
  drum([x, y, z]: P, radius: number, half: number, sides: number, color: number, options: { top?: number; axis?: 'x' | 'y' | 'z'; cap?: number; uv?: UvRect } = {}): this {
    const { top = radius, axis = 'y', cap = color, uv } = options;
    const place = (r: number, h: number, a: number): P => {
      const [i, j] = [Math.cos(a) * r, Math.sin(a) * r];
      return axis === 'y' ? [x + i, y + h, z - j] : axis === 'x' ? [x + h, y + i, z + j] : [x + j, y + i, z + h];
    };
    for (let k = 0; k < sides; k++) {
      const [a, b] = [(k / sides) * Math.PI * 2, ((k + 1) / sides) * Math.PI * 2];
      const strip: UvRect | undefined = uv && [uv[0] + ((uv[2] - uv[0]) * k) / sides, uv[1], uv[0] + ((uv[2] - uv[0]) * (k + 1)) / sides, uv[3]];
      this.quad(place(radius, -half, a), place(radius, -half, b), place(top, half, b), place(top, half, a), { color, uv: strip });
      const [c, d] = [tone(cap), WHITE_CELL];
      const flat = [d[0], d[1], d[2], d[1], d[2], d[3]] as const;
      if (top > 0) this.tri(place(top, half, a), place(top, half, b), place(0, half, 0), flat, c);
      this.tri(place(radius, -half, b), place(radius, -half, a), place(0, -half, 0), flat, c);
    }
    return this;
  }

  /** Lumpy ball. */
  blob([x, y, z]: P, [rx, ry, rz]: P, color: number, dark: number, detail = 1): this {
    const ball = new THREE.IcosahedronGeometry(1, detail);
    const at = ball.getAttribute('position');
    const [bright, shade] = [rgb(color), rgb(dark)];
    for (let i = 0; i < at.count; i += 3) {
      const corner = (k: number): P => [x + at.getX(i + k) * rx, y + at.getY(i + k) * ry, z + at.getZ(i + k) * rz];
      const t = Math.min(1, Math.max(0, (at.getY(i) + at.getY(i + 1) + at.getY(i + 2)) / 3 * 0.7 + 0.45));
      const c: Rgb = [shade[0] + (bright[0] - shade[0]) * t, shade[1] + (bright[1] - shade[1]) * t, shade[2] + (bright[2] - shade[2]) * t];
      const [u, v] = [WHITE_CELL[0], WHITE_CELL[1]];
      this.tri(corner(0), corner(1), corner(2), [u, v, u, v, u, v], c);
    }
    ball.dispose();
    return this;
  }

  /** `withParts` keeps the attribute that tells liveries and numbers apart, for instanced props. */
  build(withParts = false): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    if (withParts) geometry.setAttribute('aPart', new THREE.Float32BufferAttribute(this.parts, 1));
    return geometry;
  }
}
