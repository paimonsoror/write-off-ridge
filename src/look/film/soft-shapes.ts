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

/** Numbers the places where corners stand: corners at one place get one number. `scale`: steps to a metre. */
function weld(position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, scale: number): { place: Uint32Array; count: number } {
  const n = position.count;
  const at = new Int32Array(n * 3);
  let size = 16;
  while (size < n * 2) size *= 2;
  const table = new Int32Array(size).fill(-1);
  const place = new Uint32Array(n);
  let count = 0;
  for (let i = 0; i < n; i++) {
    const x = (at[i * 3] = Math.round(position.getX(i) * scale));
    const y = (at[i * 3 + 1] = Math.round(position.getY(i) * scale));
    const z = (at[i * 3 + 2] = Math.round(position.getZ(i) * scale));
    let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
    h = (h ^ (h >>> 15)) & (size - 1);
    let j = table[h]!;
    while (j >= 0 && (at[j * 3] !== x || at[j * 3 + 1] !== y || at[j * 3 + 2] !== z)) {
      h = (h + 1) & (size - 1);
      j = table[h]!;
    }
    if (j < 0) {
      table[h] = i;
      place[i] = count++;
    } else place[i] = place[j]!;
  }
  return { place, count };
}

/** Averages normals, and colours if asked, over every corner that stands at the same point. */
function soften(geometry: THREE.BufferGeometry, isColorToo: boolean): Record<string, THREE.BufferAttribute> {
  const position = geometry.getAttribute('position');
  const known = shared.get(position);
  if (known) return known;
  const normal = geometry.getAttribute('normal');
  const color = geometry.getAttribute('color');
  const { place, count } = weld(position, 50);
  const sums = new Float64Array(count * 7);
  for (let i = 0; i < position.count; i++) {
    const g = place[i]! * 7;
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
    const g = place[i]! * 7;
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
  const { place } = weld(position, 50);
  let faces: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const at = place[i]!;
    if (at === points.length) {
      points.push(new THREE.Vector3().fromBufferAttribute(position, i));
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

/**
 * What is too thin to draw from afar, and what to draw instead: the colour next to it. The fourth number says what it is:
 * -1 a gap between panels, -0.5 one between painted panels, more than 0 the metres across a thin dark lip such as a roof's. 0 for everything else.
 * `facing`: which way that neighbour looks.
 */
export function thinStrips(geometry: THREE.BufferGeometry): { beside: THREE.BufferAttribute; facing: THREE.BufferAttribute } | null {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const color = geometry.getAttribute('color');
  const surf = geometry.getAttribute('aSurf');
  if (!color || !surf) return null;
  const { index } = geometry;
  const n = position.count;
  const kinds = new Float32Array(n);
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const total = index ? index.count : n;
  const strips: number[] = [];
  for (let i = 0; i < total; i += 3) {
    const [p, q, r] = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
    // The black of a gap, or the grey of a cabin. Grilles and trim are neither: they are meant to stay dark.
    const tone = Math.max(color.getX(p), color.getY(p), color.getZ(p));
    if (tone < 0.003) {
      kinds[p] = kinds[q] = kinds[r] = -1;
      strips.push(p, q, r);
      continue;
    }
    if (tone < 0.0125 || tone > 0.015) continue;
    a.fromBufferAttribute(position, p);
    b.fromBufferAttribute(position, q).sub(a);
    c.fromBufferAttribute(position, r).sub(a);
    const longest = Math.max(b.length(), c.length(), b.distanceTo(c));
    const width = b.cross(c).length() / Math.max(longest, 1e-6);
    if (width > THIN_M || longest < width * 3) continue;
    for (const corner of [p, q, r]) kinds[corner] = Math.max(kinds[corner]!, width);
    strips.push(p, q, r);
  }
  if (strips.length === 0) return null;
  // What stands at the same point but isn't thin. Paint goes before trim: a gap in a door is a gap in the paint.
  const { place, count } = weld(position, 1000);
  const sums = new Float32Array(count * STRIDE);
  for (const isPaint of [true, false]) {
    const isOpen = (g: number): boolean => isPaint || sums[g + 4] === 0;
    for (let i = 0; i < n; i++) {
      const g = place[i]! * STRIDE;
      if (kinds[i] !== 0 || surf.getZ(i) > 0.95 !== isPaint || !isOpen(g)) continue;
      for (let j = 0; j < 3; j++) {
        sums[g + j]! += color.getComponent(i, j);
        sums[g + 5 + j]! += normal.getComponent(i, j);
      }
      sums[g + 3]!++;
      if (isPaint) sums[g + 4] = 1;
    }
    // A door is a part of its own, so its side of the gap knows no neighbour, nor does the bottom. The colour spreads to them across the groove, step by step.
    for (let isSpreading = true; isSpreading; ) {
      const reached: number[] = [];
      for (let i = 0; i < strips.length; i += 3) {
        if (isPaint && kinds[strips[i]!]! > 0) continue;
        for (let k = 0; k < 3; k++) {
          const [to, from] = [place[strips[i + k]!]! * STRIDE, place[strips[i + ((k + 1) % 3)]!]! * STRIDE];
          if (sums[to + 3] === 0 && sums[from + 3]! > 0) reached.push(to, from);
          else if (sums[from + 3] === 0 && sums[to + 3]! > 0) reached.push(from, to);
        }
      }
      for (let i = 0; i < reached.length; i += 2) sums.copyWithin(reached[i]!, reached[i + 1]!, reached[i + 1]! + STRIDE);
      isSpreading = reached.length > 0;
    }
  }
  // A groove that touches nothing of this part at all goes by what the rest of it is painted.
  const paint = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    if (surf.getZ(i) <= 0.95) continue;
    for (let j = 0; j < 3; j++) paint[j]! += color.getComponent(i, j);
    paint[3]!++;
  }
  const beside = new Int16Array(n * 4);
  const facing = new Int8Array(n * 4);
  for (const k of strips) {
    const g = place[k]! * STRIDE;
    const isAlone = sums[g + 3] === 0;
    const long = Math.hypot(sums[g + 5]!, sums[g + 6]!, sums[g + 7]!) || 1;
    for (let j = 0; j < 3; j++) facing[k * 4 + j] = Math.round((sums[g + 5 + j]! / long) * 127);
    if (isAlone && paint[3] === 0) continue;
    for (let j = 0; j < 3; j++) beside[k * 4 + j] = Math.round(Math.min(1, isAlone ? paint[j]! / paint[3]! : sums[g + j]! / sums[g + 3]!) * 32767);
    beside[k * 4 + 3] = Math.round((kinds[k]! < 0 && (isAlone || sums[g + 4]! > 0) ? -0.5 : kinds[k]!) * 32767);
  }
  return { beside: new THREE.BufferAttribute(beside, 4, true), facing: new THREE.BufferAttribute(facing, 4, true) };
}
const THIN_M = 0.016;
/** Kept for each place: colour, how many corners, whether it is paint, and which way it looks. */
const STRIDE = 8;
