import * as THREE from 'three';
import type { Course } from '../track/layout.ts';
import { ROAD_HALF } from '../track/course-plan.ts';
import { createRng, hash2, noise2 } from '../track/rng.ts';
import { Powder } from './powder.ts';
import { SLIDE_FALL_S, WARN_S } from './slide-clock.ts';
import type { SlideClock } from './slide-clock.ts';

const LUMPS = 170;
const PUFFS = 160;
/** The warning: snow shaken off the cliff's edge hangs over the road, where you can see it round the bend, and bits run across. */
const PLUME = 90;
const LOOSE = 56;
/** The bits come down over this long, and the plume is gone soon after the front has landed. */
const LOOSE_S = 2.2;
const GRAVITY = 9.8;
/** The powder hangs in the air this long after the front has reached the road, then thins out. */
const HANG_S = 1.6;
const CLEAR_S = 4;
/** How deep the tumbling edge is, front to back. */
const BODY = 14;
/** The snow that stays has reached the far edge once the front is this far out. */
const REST = ROAD_HALF + 1.2;
const COLUMNS = 14;
/** Numbers kept per lump: the road's middle beside it, the way across, and its distance down the course. */
const PLACE = 7;

/** One slope coming down: some loose snow, a wall of tumbling lumps, then the heap it leaves on the road. */
export class Avalanche {
  readonly root = new THREE.Group();
  private readonly clock: SlideClock;
  private readonly lumps: THREE.InstancedMesh;
  private readonly loose: THREE.InstancedMesh;
  private readonly powder: Powder;
  private readonly heap: THREE.Mesh;
  private readonly seeds: Float32Array;
  private readonly places: Float32Array;
  /** Where on the cliff's edge each puff of the plume comes from. */
  private readonly crest: readonly THREE.Vector3[];
  private readonly rowsCount: number;
  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly spin = new THREE.Euler();
  private readonly size = new THREE.Vector3();

  /** Draws whatever `clock` says. */
  constructor(course: Course, clock: SlideClock, material: THREE.Material) {
    const { plan } = clock;
    const index = course.plan.slides.indexOf(plan);
    this.clock = clock;
    const rng = createRng(course.plan.seed + 1400 + index);
    this.seeds = Float32Array.from({ length: LUMPS * 4 }, () => rng.next());
    this.rowsCount = Math.ceil((plan.halfLength * 2) / 3) + 1;
    this.places = new Float32Array(LUMPS * PLACE);
    for (let i = 0; i < LUMPS; i++) {
      const s = plan.s + (this.seeds[i * 4]! * 2 - 1) * plan.halfLength * 0.96;
      const f = course.line.frame(s);
      const o = course.line.point(s, 0);
      const flat = Math.hypot(f.right.x, f.right.z);
      this.places.set([o.x, o.y, o.z, f.right.x / flat, f.right.y / flat, f.right.z / flat, s], i * PLACE);
    }

    this.lumps = new THREE.InstancedMesh(lumpGeometry(), material, LUMPS);
    this.lumps.frustumCulled = false;
    this.lumps.castShadow = true;
    this.loose = new THREE.InstancedMesh(this.lumps.geometry, material, LOOSE);
    this.loose.frustumCulled = false;
    this.loose.castShadow = true;
    this.crest = Array.from({ length: PLUME }, (_, i) => {
      const { x, y, z } = course.terrain.ledge(this.places[i * PLACE + 6]!, i % 3 === 0 ? 5 : 13);
      return new THREE.Vector3(x, y, z);
    });
    const { sky, paint } = course.spec;
    this.powder = new Powder(course.spec, PUFFS + PLUME, { lit: paint.snow[0], shade: new THREE.Color(paint.snow[1]).lerp(new THREE.Color(sky.middle), 0.25) });
    this.heap = new THREE.Mesh(this.heapGeometry(course), material);
    this.heap.frustumCulled = false;
    this.heap.receiveShadow = true;
    this.heap.matrixAutoUpdate = false;
    this.root.add(this.lumps, this.heap, this.powder.mesh, this.loose);
    this.root.visible = false;
  }

  /** Columns run from the cliff to the rail, so a longer draw range is a heap that has got further. */
  private heapGeometry({ line, plan: { slides, seed } }: Course): THREE.BufferGeometry {
    const plan = this.clock.plan;
    const rows = this.rowsCount;
    const positions: number[] = [];
    const colors: number[] = [];
    const key = slides.indexOf(plan) * 31 + seed;
    for (let c = 0; c <= COLUMNS; c++) {
      const lateral = -ROAD_HALF - 1.6 + ((REST + ROAD_HALF + 1.4) * c) / COLUMNS;
      for (let r = 0; r < rows; r++) {
        const u = r / (rows - 1);
        const ragged = (hash2(c, r, key) - 0.5) * 2.4;
        const s = plan.s + (u * 2 - 1) * plan.halfLength + (r === 0 || r === rows - 1 ? ragged : 0);
        const isRim = r === 0 || r === rows - 1 || c === COLUMNS;
        const h = isRim ? -0.05 : plan.depth * (0.75 + 0.75 * Math.max(0, noise2(s / 2.3, lateral / 1.9, key))) * (c < 3 ? 1.6 : 1);
        const p = line.point(s, lateral, h);
        positions.push(p.x, p.y, p.z);
        const k = isRim ? 0.55 : 0.9 + 0.1 * hash2(r, c, key + 3);
        colors.push(k, k, isRim ? 0.8 : 1);
      }
    }
    const index: number[] = [];
    for (let c = 0; c < COLUMNS; c++) {
      for (let r = 0; r < rows - 1; r++) {
        const [a, b, d, e] = [c * rows + r, (c + 1) * rows + r, c * rows + r + 1, (c + 1) * rows + r + 1];
        index.push(a, b, e, a, e, d);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
  }

  /** Put everything where it is at the clock's time. `carS` is where the car is. */
  show(carS: number): void {
    const { front, fallen: time } = this.clock;
    this.root.visible = this.clock.time >= 0;
    if (this.clock.time < 0) return;
    this.showLoose();
    const reached = Math.min(COLUMNS, Math.max(0, Math.floor(((Math.min(front, REST) + ROAD_HALF + 1.6) / (REST + ROAD_HALF + 1.4)) * COLUMNS)));
    this.heap.geometry.setDrawRange(0, reached * (this.rowsCount - 1) * 6);
    this.heap.visible = reached > 0;
    // Over the edge and away: the wall thins out as it falls into the valley.
    const fade = Math.max(0, 1 - Math.max(0, front - REST) / 34);
    this.lumps.visible = time > 0 && fade > 0;
    this.showPowder(time, front);
    if (!this.lumps.visible) return;
    for (let i = 0; i < LUMPS; i++) {
      const a = this.seeds[i * 4 + 1]!;
      const b = this.seeds[i * 4 + 2]!;
      const c = this.seeds[i * 4 + 3]!;
      const o = i * PLACE;
      const lateral = front - a * BODY + Math.sin(time * 5 + b * 20) * 0.7;
      // Tumbling: up the face, over the top and down behind.
      const roll = (time * (0.7 + 0.5 * c) + b) % 1;
      const hill = lateral < -ROAD_HALF - 1.5 ? (-lateral - ROAD_HALF - 1.5) * 0.85 : 0;
      const pit = lateral > REST ? (lateral - REST) ** 1.5 * 0.35 : 0;
      const radius = (0.7 + 1.5 * c) * (0.5 + 0.5 * Math.sin(roll * Math.PI)) * (0.35 + 0.65 * fade) * Math.min(1, time * 3);
      // Small beside and behind the car, where the camera is.
      const ahead = this.places[o + 6]! - carS;
      const room = ahead > -13 && ahead < 2 ? 0.34 : 1;
      const y = Math.sin(roll * Math.PI) * (1.1 + 3.4 * b * b) * (0.5 + a) + hill - pit;
      this.position.set(
        this.places[o]! + this.places[o + 3]! * lateral,
        this.places[o + 1]! + this.places[o + 4]! * lateral + y,
        this.places[o + 2]! + this.places[o + 5]! * lateral,
      );
      this.rotation.setFromEuler(this.spin.set(time * 3 + a * 6, b * 6, time * 4 * c));
      this.size.setScalar(Math.max(0.001, radius * room));
      this.lumps.setMatrixAt(i, this.matrix.compose(this.position, this.rotation, this.size));
    }
    this.lumps.instanceMatrix.needsUpdate = true;
  }

  /** Bits that drop off the cliff, bounce, and roll out across the road. The heap buries most of them. */
  private showLoose(): void {
    const { seeds, places, loose } = this;
    const { time } = this.clock;
    for (let i = 0; i < LOOSE; i++) {
      const a = seeds[i * 4 + 1]!;
      const b = seeds[i * 4 + 2]!;
      const c = seeds[i * 4 + 3]!;
      const o = i * PLACE;
      const age = Math.max(0, time - b * LOOSE_S);
      const height = 3.5 + 5 * a;
      const drop = Math.sqrt((2 * height) / GRAVITY);
      const rolling = Math.max(0, age - drop);
      const out = (5 + 6 * c) * (Math.min(age, drop) + (1 - Math.exp(-1.5 * rolling)) / 1.5);
      const lateral = -ROAD_HALF - 4.2 + out;
      const radius = 0.14 + 0.3 * a * a + 0.12 * c;
      const y = rolling > 0 ? radius * 0.8 + Math.abs(Math.sin(rolling * 6)) * 0.9 * Math.exp(-2.4 * rolling) : height - (GRAVITY / 2) * age * age;
      this.position.set(places[o]! + places[o + 3]! * lateral, places[o + 1]! + places[o + 4]! * lateral + y, places[o + 2]! + places[o + 5]! * lateral);
      this.rotation.setFromEuler(this.spin.set(a * 6, b * 6, -out / radius / 2));
      this.size.setScalar(age > 0 ? radius : 0.0001);
      loose.setMatrixAt(i, this.matrix.compose(this.position, this.rotation, this.size));
    }
    loose.instanceMatrix.needsUpdate = true;
  }

  private showPlume(): void {
    const { time } = this.clock;
    const { powder, seeds, places } = this;
    const left = Math.max(0, 1 - Math.max(0, time - WARN_S - SLIDE_FALL_S * 0.8) / 1.5);
    for (let i = 0; i < PLUME; i++) {
      const b = seeds[i * 4 + 1]!;
      const c = seeds[i * 4 + 2]!;
      const o = i * PLACE;
      const since = time - (i / PLUME) * 1.5;
      const age = since > 0 ? (since * (0.36 + 0.12 * c)) % 1 : 0;
      const from = this.crest[i]!;
      const out = 3 + (6 + 11 * c) * (1 - (1 - age) ** 2);
      const y = from.y + 1 + (6 + 12 * b) * age - 14 * age * age;
      powder.place(
        PUFFS + i,
        from.x + places[o + 3]! * out,
        y,
        from.z + places[o + 5]! * out,
        (1.4 + 4.8 * Math.sqrt(age)) * (0.75 + 0.5 * c),
        y - 40,
        Math.min(1, age * 7) * (1 - age) ** 0.8 * 0.9 * left,
        c,
      );
    }
  }

  /** The cloud it pushes ahead and drags behind: born at the front, it swells, rises and is left hanging. */
  private showPowder(time: number, front: number): void {
    const { powder, seeds, places } = this;
    const late = time - SLIDE_FALL_S - HANG_S;
    const left = late < 0 ? 1 : 1 - late / CLEAR_S;
    powder.mesh.visible = left > 0;
    if (left <= 0) return;
    this.showPlume();
    if (time < 0) for (let i = 0; i < PUFFS; i++) powder.place(i, 0, 0, 0, 0, 0, 0, 0);
    else for (let i = 0; i < PUFFS; i++) {
      const a = seeds[i * 4 + 3]!;
      const b = seeds[i * 4 + 1]!;
      const c = seeds[i * 4 + 2]!;
      const o = i * PLACE;
      const age = (time * (0.32 + 0.2 * c) + b) % 1;
      const reach = Math.min(front, REST + 5) + 2.5;
      const lateral = reach - a * (BODY + 7);
      const hill = lateral < -ROAD_HALF - 1.5 ? (-lateral - ROAD_HALF - 1.5) * 0.85 : 0;
      const pit = lateral > REST ? (lateral - REST) * 0.7 : 0;
      const ground = places[o + 1]! + places[o + 4]! * lateral + hill - pit;
      const swell = Math.sqrt(age);
      const alpha = Math.min(1, age * 6) * (1 - age) ** 0.7 * 0.85 * left * Math.min(1, time * 2);
      powder.place(
        i,
        places[o]! + places[o + 3]! * lateral,
        ground + 0.4 + swell * (0.8 + 4.4 * c * c),
        places[o + 2]! + places[o + 5]! * lateral,
        (1.5 + 3 * swell) * (0.75 + 0.5 * b),
        ground,
        alpha,
        b,
      );
    }
    powder.commit(time);
  }

  dispose(): void {
    this.lumps.geometry.dispose();
    this.lumps.dispose();
    this.loose.dispose();
    this.powder.dispose();
    this.heap.geometry.dispose();
  }
}

/** A ball somebody has sat on: gentle dents, and normals that run smoothly over its few faces. */
function lumpGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  geometry.deleteAttribute('uv');
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const p = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    const dent = 0.94 + 0.13 * noise2(p.x * 1.7 + p.z * 0.9 + 4, p.y * 1.7 - p.z * 0.6 + 9, 5);
    position.setXYZ(i, p.x * dent, p.y * dent * 0.92, p.z * dent);
    normal.setXYZ(i, p.x, p.y, p.z);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(position.count * 3).fill(1), 3));
  return geometry;
}
