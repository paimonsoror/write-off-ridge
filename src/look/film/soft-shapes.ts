import * as THREE from 'three';

/** A mesh's own corners, and rounded ones for looks without facets. */
interface Shape {
  attributes: readonly (readonly [name: string, attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute])[];
  index: THREE.BufferAttribute | null;
}
interface Shapes {
  hard: Shape;
  soft: Shape;
}

const shapes = new WeakMap<THREE.BufferGeometry, Shapes>();
/** Halves of one mesh share their attributes; so should the rounded copies. */
const shared = new WeakMap<object, Record<string, THREE.BufferAttribute>>();

/** Averages normals, and colours if asked, over every corner that stands at the same point. */
function soften(geometry: THREE.BufferGeometry, isColorToo: boolean): Record<string, THREE.BufferAttribute> {
  const position = geometry.getAttribute('position');
  const known = shared.get(position);
  if (known) return known;
  const normal = geometry.getAttribute('normal');
  const color = geometry.getAttribute('color');
  const at = new Map<string, number>();
  const group = new Uint32Array(position.count);
  const sums: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const key = `${Math.round(position.getX(i) * 50)},${Math.round(position.getY(i) * 50)},${Math.round(position.getZ(i) * 50)}`;
    let g = at.get(key);
    if (g === undefined) {
      g = sums.length;
      at.set(key, g);
      sums.push(0, 0, 0, 0, 0, 0, 0);
    }
    group[i] = g;
    sums[g] += normal.getX(i);
    sums[g + 1] += normal.getY(i);
    sums[g + 2] += normal.getZ(i);
    sums[g + 3] += color.getX(i);
    sums[g + 4] += color.getY(i);
    sums[g + 5] += color.getZ(i);
    sums[g + 6]++;
  }
  const normals = new Int8Array(position.count * 4);
  const colors = isColorToo ? new Uint16Array(position.count * 4) : null;
  for (let i = 0; i < position.count; i++) {
    const g = group[i]!;
    const l = Math.hypot(sums[g]!, sums[g + 1]!, sums[g + 2]!) || 1;
    for (let k = 0; k < 3; k++) {
      normals[i * 4 + k] = Math.round((sums[g + k]! / l) * 127);
      if (colors) colors[i * 4 + k] = Math.round((sums[g + 3 + k]! / sums[g + 6]!) * 65535);
    }
    if (colors) colors[i * 4 + 3] = 65535;
  }
  const soft: Record<string, THREE.BufferAttribute> = { normal: new THREE.BufferAttribute(normals, 4, true) };
  if (colors) soft['color'] = new THREE.BufferAttribute(colors, 4, true);
  shared.set(position, soft);
  return soft;
}

/** Shares equal corners, then swaps each triangle for four that bend to the curve the normals suggest, `rounds` times. */
function inflate(geometry: THREE.BufferGeometry, normals: THREE.BufferAttribute, rounds: number): Shape {
  const position = geometry.getAttribute('position');
  const color = geometry.getAttribute('color');
  const points: THREE.Vector3[] = [];
  const ups: THREE.Vector3[] = [];
  const shades: THREE.Vector3[] = [];
  const known = new Map<string, number>();
  let faces: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(position, i);
    const key = p.toArray().map((v) => Math.round(v * 50)).join();
    let at = known.get(key);
    if (at === undefined) {
      at = points.length;
      known.set(key, at);
      points.push(p);
      ups.push(new THREE.Vector3().fromBufferAttribute(normals, i).normalize());
      shades.push(new THREE.Vector3().fromBufferAttribute(color, i));
    }
    faces.push(at);
  }
  for (let round = 0; round < rounds; round++) {
    const middles = new Map<number, number>();
    const between = (a: number, b: number): number => {
      const key = Math.min(a, b) * 65536 + Math.max(a, b);
      let at = middles.get(key);
      if (at !== undefined) return at;
      at = points.length;
      middles.set(key, at);
      const [p, q, n, m] = [points[a]!, points[b]!, ups[a]!, ups[b]!];
      const middle = p.clone().add(q).multiplyScalar(0.5);
      const up = n.clone().add(m).normalize();
      // How far each corner's own plane stands above the middle of the edge.
      const lift = Math.max(0, p.clone().sub(middle).dot(n)) + Math.max(0, q.clone().sub(middle).dot(m));
      points.push(middle.addScaledVector(up, lift * 0.42));
      ups.push(up);
      shades.push(shades[a]!.clone().add(shades[b]!).multiplyScalar(0.5));
      return at;
    };
    const finer: number[] = [];
    for (let i = 0; i < faces.length; i += 3) {
      const [a, b, c] = [faces[i]!, faces[i + 1]!, faces[i + 2]!];
      const [ab, bc, ca] = [between(a, b), between(b, c), between(c, a)];
      finer.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    }
    faces = finer;
  }
  const flat = (list: readonly THREE.Vector3[]): THREE.BufferAttribute => new THREE.BufferAttribute(Float32Array.from(list.flatMap((v) => v.toArray())), 3);
  return { attributes: [['position', flat(points)], ['normal', flat(ups)], ['color', flat(shades)]], index: new THREE.BufferAttribute(Uint16Array.from(faces), 1) };
}

export interface Softness {
  /** Blend the colours of neighbouring facets too. */
  color?: boolean;
  /** Times to split every triangle in four. 0 only shares corners. Undefined keeps the mesh as it is. */
  rounds?: number;
}

/** Snow has rounded everything off already, and a forest of firs is a lot of triangles. */
function isSnowed(geometry: THREE.BufferGeometry): boolean {
  const color = geometry.getAttribute('color');
  let white = 0;
  for (let i = 0; i < color.count; i += 3) if (Math.min(color.getX(i), color.getY(i), color.getZ(i)) > 0.4) white++;
  return white * 3 > color.count * 0.12;
}

/** Give a mesh rounded shading, or its own facets back. */
export function shapeUp(geometry: THREE.BufferGeometry, isSoft: boolean, softness?: Softness): void {
  let known = shapes.get(geometry);
  if (!known) {
    if (!isSoft) return;
    const { color = false, rounds } = softness ?? {};
    const softened = soften(geometry, color);
    const canInflate = rounds !== undefined && !geometry.index && geometry.getAttribute('position').count < 4000;
    const soft = canInflate ? inflate(geometry, softened['normal']!, isSnowed(geometry) ? 0 : rounds) : { attributes: Object.entries(softened), index: geometry.index };
    known = { soft, hard: { attributes: soft.attributes.map(([name]) => [name, geometry.getAttribute(name)] as const), index: geometry.index } };
    shapes.set(geometry, known);
  }
  const { attributes, index } = isSoft ? known.soft : known.hard;
  for (const [name, attribute] of attributes) if (geometry.getAttribute(name) !== attribute) geometry.setAttribute(name, attribute);
  if (geometry.index !== index) geometry.setIndex(index);
}

/** Everything under `root` gets its own facets back. */
export function sharpen(root: THREE.Object3D): void {
  root.traverse(sharpenOne);
}

const sharpenOne = (object: THREE.Object3D): void => {
  if (object instanceof THREE.Mesh) shapeUp(object.geometry, false);
};

/** What is too thin to draw from afar: -1 for the gaps between panels, metres across for a thin dark lip such as a roof's. 0 for everything else. */
export function thinStrips(geometry: THREE.BufferGeometry, color: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): Float32Array<ArrayBuffer> {
  const position = geometry.getAttribute('position');
  const { index } = geometry;
  const widths = new Float32Array(position.count);
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const total = index ? index.count : position.count;
  for (let i = 0; i < total; i += 3) {
    const [p, q, r] = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
    // The black of a gap, or the grey of a cabin. Grilles and trim are neither: they are meant to stay dark.
    const tone = Math.max(color.getX(p), color.getY(p), color.getZ(p));
    if (tone < 0.003) {
      widths[p] = widths[q] = widths[r] = -1;
      continue;
    }
    if (tone < 0.0125 || tone > 0.015) continue;
    a.fromBufferAttribute(position, p);
    b.fromBufferAttribute(position, q).sub(a);
    c.fromBufferAttribute(position, r).sub(a);
    const longest = Math.max(b.length(), c.length(), b.distanceTo(c));
    const width = b.cross(c).length() / Math.max(longest, 1e-6);
    if (width > THIN_M || longest < width * 3) continue;
    for (const corner of [p, q, r]) widths[corner] = Math.max(widths[corner]!, width);
  }
  return widths;
}
const THIN_M = 0.016;
