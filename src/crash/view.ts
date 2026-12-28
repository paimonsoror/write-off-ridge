import * as THREE from 'three';
import type { PropState, Vec3 } from '../shared/contract.ts';
import type { TrackView } from '../shared/view-contract.ts';
import { slabTexture } from '../stages/atlas.ts';
import { Water } from '../stages/ground-mesh.ts';
import { ModelBuilder } from '../stages/model-builder.ts';
import { drawCar } from '../stages/prop-models.ts';
import { Sun } from '../stages/view.ts';
import { sceneryMaterial } from '../track/materials.ts';
import { createRng } from '../track/rng.ts';
import { HAZE_COLOR, Sky } from '../track/sky.ts';
import { rgb } from '../track/span-mesh.ts';
import { asphaltTexture, groundTexture } from '../track/textures.ts';
import { APRON, END_WALL_AFTER_M } from './layout.ts';
import type { CrashCourse } from './layout.ts';
import { BALL, BOLLARD, FORM_HALF, HALF_RAMP, KERB, SLANT_WALL, bankAt, halfRampProfile, reachOfBanks } from './plan.ts';
import type { CrashPlan, ThingPlan } from './plan.ts';
import { AD_CELLS, CELL, crashSheet, netTexture } from './sheet.ts';

export interface CrashView extends TrackView {
  /** Somebody drove through a form. */
  collect(index: number): void;
  /** The airbag went off under something that is here. */
  inflate(at: Vec3): void;
}

const YELLOW = 0xffc91a;
const DARK = 0x2b2f36;
const ORANGE = 0xf47b20;
const PAINTS = [0x3f7fc4, 0xd8483a, 0x5fae5a] as const;
/** Land beyond the banks: metres further out, and how high it lies over the yard's floor. */
const LAND = [[0.6, 5], [16, 5], [34, 3.5], [62, -3], [105, -26], [170, -70]] as const;
const LAND_FROM_M = -190;
const LAND_TO_M = 430;
const ROW_M = 10;
const FORM = { width: FORM_HALF * 2 - 0.2, height: 2.5, lift: 0.35, pole: 3.5 } as const;
/** Paper in the air: seconds, and m/s it leaves with. */
const FLUTTER_S = 1.6;
const NET_HEIGHT = 7;
/** The bag: seconds to fill, to stay and to sink, and how big it gets. */
const BAG = { fill: 0.09, stay: 0.32, sink: 0.7, radius: 2.1 } as const;

/** One crash test, drawn. Everything but the loose things and the weather stands in a frame that leans with the slope. */
export function createCrashView(course: CrashCourse, renderer: THREE.WebGLRenderer): CrashView {
  const { plan, slope } = course;
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const root = new THREE.Group(), yard = new THREE.Group();
  yard.quaternion.set(course.tilt.x, course.tilt.y, course.tilt.z, course.tilt.w);
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(thing: T): T => {
    owned.push(thing);
    return thing;
  };
  const endM = plan.lengthM + APRON.after;
  const seaLevel = slope.at(endM, 0, 0).y - 9;

  const sky = own(new Sky(renderer, seaLevel));
  const water = own(new Water(seaLevel, 300));
  const sun = own(new Sun());
  const sheet = own(crashSheet(plan.spec, anisotropy));
  const solidMaterial = own(sceneryMaterial({ map: sheet, vertexColors: true }));

  const add = (name: string, geometry: THREE.BufferGeometry, material: THREE.Material, casts: boolean, into: THREE.Object3D = yard): THREE.Mesh => {
    const mesh = new THREE.Mesh(own(geometry), material);
    material.name ||= name;
    mesh.name = name;
    mesh.castShadow = casts;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    into.add(mesh);
    return mesh;
  };
  const { road, bank, land } = drawGround(plan);
  add('road', road.build(), own(sceneryMaterial({ map: own(asphaltTexture(anisotropy)), vertexColors: true })), false);
  add('bank', bank.build(), own(sceneryMaterial({ map: own(slabTexture(anisotropy)), vertexColors: true })), false);
  add('ground', land.build(), own(sceneryMaterial({ map: own(groundTexture(anisotropy)), vertexColors: true })), false);
  const solid = new ModelBuilder();
  for (const thing of plan.things) drawThing(solid, thing);
  drawSurroundings(solid, plan);
  add('structure', solid.build(), solidMaterial, true);
  add('net', drawNets(plan), own(sceneryMaterial({ map: own(netTexture(anisotropy)), transparent: true, depthWrite: false, side: THREE.DoubleSide })), false);

  const papers = new Papers(plan, own(sceneryMaterial({ map: sheet, side: THREE.DoubleSide })), own(paperGeometry()));
  yard.add(papers.root);

  const bag = add('bag', new THREE.IcosahedronGeometry(1, 3), own(sceneryMaterial({ color: 0xfff3df, emissive: 0x4a3a2a })), true, root);
  let bagFor = Infinity;
  const stand = new THREE.Vector3();
  const placeBag = (): void => {
    const { fill, stay, sink, radius } = BAG;
    bag.visible = bagFor < fill + stay + sink;
    if (!bag.visible) return;
    const full = Math.min(1, bagFor / fill), flat = Math.max(0, (bagFor - fill - stay) / sink);
    const wide = radius * full * (1 + flat * 0.25), tall = radius * 0.72 * full * (1 - flat) ** 1.5;
    bag.scale.set(wide, Math.max(0.02, tall), wide);
    bag.position.copy(stand).y += tall * 0.8;
  };
  placeBag();

  const loose = course.props.map((spec, i) => {
    const isBall = spec.kind === 'ball';
    let geometry: THREE.BufferGeometry;
    if (isBall) geometry = beachBall();
    else {
      const b = new ModelBuilder();
      drawCar(b, { livery: 0, paint: PAINTS[i % PAINTS.length]! });
      geometry = b.build();
    }
    return add(spec.kind, geometry, solidMaterial, true, root);
  });
  const sync = (moved: readonly PropState[]): void => {
    for (const { id, position, rotation } of moved) {
      loose[id]!.position.copy(position);
      loose[id]!.quaternion.copy(rotation);
    }
  };
  sync(course.props);

  root.add(sky.root, water.mesh, yard, sun.root);
  sun.follow(course.spawn.position);
  sky.update(0, course.spawn.position);
  return {
    root,
    get environment() {
      return sky.environment;
    },
    fog: { color: HAZE_COLOR, near: 160, far: 2300 },
    update(dtSeconds, focus) {
      sun.follow(focus);
      sky.update(dtSeconds, focus);
      water.update(dtSeconds);
      papers.update(dtSeconds);
      if (!bag.visible) return;
      bagFor += dtSeconds;
      placeBag();
    },
    collect: (index) => papers.fly(index),
    inflate(at) {
      stand.set(at.x, course.groundHeight(at), at.z);
      bagFor = 0.001;
      placeBag();
    },
    syncProps: sync,
    resetProps() {
      sync(course.props);
      papers.reset();
      bagFor = Infinity;
      placeBag();
    },
    dispose() {
      for (const thing of owned) thing.dispose();
      root.removeFromParent();
      root.clear();
    },
  };
}

// ------------------------------------------------------------------ ground

/** Local axes: x to the right, y off the slope, z back up it. */
function drawGround(plan: CrashPlan): { road: ModelBuilder; bank: ModelBuilder; land: ModelBuilder } {
  const road = new ModelBuilder(), bank = new ModelBuilder(), land = new ModelBuilder();
  const reach = reachOfBanks(plan);
  const rng = createRng(31);
  const [tarmac, wall, rim] = [rgb(0xffffff), rgb(0xcfd3d6), rgb(ORANGE)];
  // The banks get plenty of corners, because they are round.
  const side = Array.from({ length: 13 }, (_, i) => plan.half + ((reach - plan.half) * i) / 12);
  const across = [...side.map((x) => -x).toReversed(), ...side];
  const [from, to] = [-APRON.before, plan.lengthM + APRON.after];
  for (let d = from; d < to - 0.01; d += 8) {
    const e = Math.min(to, d + 8);
    for (let i = 0; i + 1 < across.length; i++) {
      const [x0, x1] = [across[i]!, across[i + 1]!];
      const [h0, h1] = [bankAt(plan, x0), bankAt(plan, x1)];
      const out = Math.max(Math.abs(x0), Math.abs(x1));
      const isRoad = out <= plan.half + 0.01;
      const tone = isRoad ? tarmac : out > reach - 1.2 ? rim : wall;
      const u = isRoad ? (x: number): number => 0.5 + x / 16 : (x: number): number => (x + (x > 0 ? bankAt(plan, x) : -bankAt(plan, x))) / 8;
      const long = isRoad ? 32 : 8;
      const into = isRoad ? road : bank;
      into.tri([x0, h0, -d], [x1, h1, -d], [x1, h1, -e], [u(x0), d / long, u(x1), d / long, u(x1), e / long], tone);
      into.tri([x0, h0, -d], [x1, h1, -e], [x0, h0, -e], [u(x0), d / long, u(x1), e / long, u(x0), e / long], tone);
    }
  }

  const [grass, dry, sand] = [rgb(0x86b04a), rgb(0xa9b04e), rgb(0xe6cf9a)];
  const rows = Math.round((LAND_TO_M - LAND_FROM_M) / ROW_M);
  const inner = across.filter((_, i) => i % 3 === 0);
  const columns = [...LAND.toReversed().map(([out, h]) => ({ x: -reach - out, h })), ...inner.map((x) => ({ x, h: bankAt(plan, x) })), ...LAND.map(([out, h]) => ({ x: reach + out, h }))];
  const isOuter = (x: number): boolean => Math.abs(x) > reach + 20;
  const grid = Array.from({ length: rows + 1 }, () => columns.map(({ x, h }) => ({ h: h + (isOuter(x) ? rng.range(-1.8, 1.8) : 0), tone: rng.range(0, 1) })));
  for (let r = 0; r < rows; r++) {
    const [d, e] = [LAND_FROM_M + r * ROW_M, LAND_FROM_M + (r + 1) * ROW_M];
    for (let c = 0; c + 1 < columns.length; c++) {
      const [x0, x1] = [columns[c]!.x, columns[c + 1]!.x];
      // The yard itself is paved.
      if (Math.max(Math.abs(x0), Math.abs(x1)) <= reach + 0.01 && e > from && d < to) continue;
      const corner = (row: number, col: number, s: number) => {
        const { h, tone } = grid[row]![col]!;
        const base = h < -14 ? sand : tone > 0.6 ? dry : grass;
        return { p: [columns[col]!.x, h - 0.04, -s] as const, c: rgbScale(base, 0.86 + tone * 0.2) };
      };
      const [a, b, f, g] = [corner(r, c, d), corner(r, c + 1, d), corner(r + 1, c + 1, e), corner(r + 1, c, e)];
      const uv = (p: readonly [number, number, number]): [number, number] => [p[0] / 7, p[2] / 7];
      land.tri(a.p, b.p, f.p, [...uv(a.p), ...uv(b.p), ...uv(f.p)], [a.c, b.c, f.c]);
      land.tri(a.p, f.p, g.p, [...uv(a.p), ...uv(f.p), ...uv(g.p)], [a.c, f.c, g.c]);
    }
  }
  return { road, bank, land };
}

const rgbScale = ([r, g, b]: readonly [number, number, number], k: number): [number, number, number] => [r * k, g * k, b * k];

function drawNets(plan: CrashPlan): THREE.BufferGeometry {
  const b = new ModelBuilder();
  const x = reachOfBanks(plan) + 0.3, y = plan.bankHeight, [near, far] = [APRON.before, -(plan.lengthM + APRON.after)];
  const uv = [0, 0, (near - far) / 1.6, NET_HEIGHT / 1.6] as const;
  for (const side of [-1, 1]) b.quad([side * x, y, near], [side * x, y, far], [side * x, y + NET_HEIGHT, far], [side * x, y + NET_HEIGHT, near], { uv });
  return b.build();
}

// ------------------------------------------------------------------ things

function drawThing(b: ModelBuilder, thing: ThingPlan): void {
  b.at(thing.x, 0, -thing.d, thing.yaw ?? 0);
  switch (thing.kind) {
    case 'bollard': {
      const { radius = BOLLARD.radius, height = BOLLARD.height } = thing;
      b.drum([0, height / 2 - 0.1, 0], radius, height / 2, 16, YELLOW);
      for (const h of [0.35, 0.75]) b.drum([0, height * h, 0], radius + 0.015, height * 0.09, 16, DARK);
      b.drum([0, height - 0.07, 0], radius * 0.96, 0.04, 16, YELLOW, { top: radius * 0.6 });
      break;
    }
    case 'slant': {
      const { halfThick, height, halfLong } = SLANT_WALL;
      const side = { uv: CELL.stripes };
      b.box([0, height / 2 - 0.05, 0], [halfThick, height / 2 + 0.05, halfLong], 0xf2efe6, { left: side, right: side });
      b.box([0, 0.06, 0], [halfThick + 0.12, 0.08, halfLong], 0xb9b4a8);
      break;
    }
    case 'kerb': {
      const face = { uv: CELL.stripes };
      b.box([0, KERB.height / 2 - 0.05, 0], [thing.half!, KERB.height / 2 + 0.05, KERB.halfDeep], 0xf2efe6, { back: face, front: face });
      break;
    }
    case 'half_ramp': {
      const profile = halfRampProfile();
      profile.slice(1).forEach((q, i) => {
        const p = profile[i]!;
        b.slab([[q.back, -0.1], [p.back, -0.1], [p.back, p.h], [q.back, q.h]], HALF_RAMP.halfWidth, (edge) => (edge === 2 ? { color: i % 2 ? 0xffffff : ORANGE } : edge === 3 && i === profile.length - 2 ? { color: 0xc45c10 } : null), { color: 0xc45c10 });
      });
      break;
    }
    // Loose: these have a mesh of their own.
    case 'ball':
    case 'car':
  }
  b.at(0, 0, 0);
}

const BALL_COLORS = [0xe9372f, 0xfffaf0, 0x2f86d6, 0xfffaf0, 0xffc91a, 0xfffaf0] as const;

function beachBall(): THREE.BufferGeometry {
  const segments = 24, rings = 14;
  const b = new ModelBuilder();
  const at = (i: number, j: number): readonly [number, number, number] => {
    const [a, t] = [(i / segments) * Math.PI * 2, (j / rings) * Math.PI];
    return [Math.sin(t) * Math.cos(a) * BALL.radius, Math.cos(t) * BALL.radius, -Math.sin(t) * Math.sin(a) * BALL.radius];
  };
  for (let i = 0; i < segments; i++) for (let j = 0; j < rings; j++) {
    const color = j === 0 || j === rings - 1 ? 0xfffaf0 : BALL_COLORS[Math.floor((i / segments) * BALL_COLORS.length)]!;
    b.quad(at(i, j + 1), at(i + 1, j + 1), at(i + 1, j), at(i, j), { color });
  }
  const geometry = b.build();
  // Round, not faceted.
  const [position, normal] = [geometry.getAttribute('position'), geometry.getAttribute('normal')];
  for (let i = 0; i < position.count; i++) normal.setXYZ(i, position.getX(i) / BALL.radius, position.getY(i) / BALL.radius, position.getZ(i) / BALL.radius);
  return geometry;
}

// ------------------------------------------------------------------ around it

function drawSurroundings(b: ModelBuilder, plan: CrashPlan): void {
  const { half, bankHeight, lengthM, finaleM, forms } = plan;
  const reach = reachOfBanks(plan);
  const rng = createRng(77);
  const checker = { uv: CELL.checker };
  // Start line, and a gate over it that a fire engine fits under.
  b.quad([-half, 0.03, -3], [half, 0.03, -3], [half, 0.03, -4.6], [-half, 0.03, -4.6], checker);
  for (const side of [-1, 1]) b.box([side * (half + 2.6), 4.4, -14], [0.22, 4.4, 0.22], DARK);
  b.box([0, 7.6, -14], [half + 2.8, 1.3, 0.16], DARK, { back: { uv: CELL.title }, front: { uv: CELL.title } });

  for (const { d, x } of forms) {
    for (const side of [-1, 1]) b.drum([x + side * (FORM_HALF + 0.05), FORM.pole / 2, -d], 0.07, FORM.pole / 2, 8, 0xfffaf0);
    b.box([x, FORM.pole, -d], [FORM_HALF + 0.12, 0.07, 0.07], 0x0f5a48);
    // Two stripes on the ground lead in.
    for (const side of [-1, 1]) b.quad([x + side * FORM_HALF - 0.08, 0.03, -d + 12], [x + side * FORM_HALF + 0.08, 0.03, -d + 12], [x + side * FORM_HALF + 0.08, 0.03, -d], [x + side * FORM_HALF - 0.08, 0.03, -d], { color: 0xf8d3d9 });
  }
  // Last chance to be careful.
  b.quad([-half, 0.03, -(finaleM - 16)], [half, 0.03, -(finaleM - 16)], [half, 0.03, -(finaleM - 14)], [-half, 0.03, -(finaleM - 14)], { uv: CELL.stripes });

  // A wall of mattresses at the end.
  const z = -(lengthM + END_WALL_AFTER_M);
  const [wide, high] = [2.6, 1];
  for (let row = 0; row < 7; row++) {
    const shift = row % 2 ? wide / 2 : 0;
    for (let x = -reach - shift; x < reach; x += wide) b.box([x + wide / 2, row * high + high / 2, z + rng.range(-0.12, 0.12)], [wide / 2 - 0.03, high / 2 - 0.03, 0.6], { uv: CELL.mattress });
  }

  // Posts for the nets, and boards along the banks.
  for (let d = -APRON.before; d <= lengthM + APRON.after; d += 14) for (const side of [-1, 1]) b.box([side * (reach + 0.35), bankHeight + NET_HEIGHT / 2, -d], [0.09, NET_HEIGHT / 2, 0.09], 0xc9ced4);
  for (let i = 0, d = 30; d < finaleM - 20; i++, d += 24) for (const side of [-1, 1]) {
    const x = side * (reach + 0.75), uv = AD_CELLS[(i * 2 + (side > 0 ? 1 : 0)) % AD_CELLS.length]!;
    b.box([x, bankHeight + 1.2, -d], [0.12, 1.1, 5.2], DARK, side > 0 ? { left: { uv } } : { right: { uv } });
  }
  for (const side of [-1, 1]) drawStand(b, side, reach + 2.2, bankHeight, finaleM - 6, rng);

  for (let i = 0; i < 90; i++) {
    const side = rng.chance(0.5) ? -1 : 1, out = rng.range(17, 58), d = rng.range(-120, lengthM + 70);
    if (Math.abs(d - finaleM - 25) < 42 && out < 24) continue;
    const size = rng.range(1.3, 3), h = out < 34 ? 5 - ((out - 16) / 18) * 1.5 : 3.5 - ((out - 34) / 28) * 6.5;
    const [x, zAt] = [side * (reach + out), -d];
    b.drum([x, h + size * 0.5, zAt], size * 0.14, size * 0.7, 6, 0x7a5638);
    b.blob([x, h + size * 1.9, zAt], [size, size * 1.05, size], 0x7cab45, 0x3f7a3c);
    b.blob([x + size * 0.6, h + size * 1.4, zAt + size * 0.3], [size * 0.7, size * 0.7, size * 0.7], 0x8fba4e, 0x4a853f);
  }
}

/** Crash test dummies on their day off. */
function drawStand(b: ModelBuilder, side: number, x: number, floor: number, from: number, rng: ReturnType<typeof createRng>): void {
  const rows = 3, seats = 26, pitch = 2.3;
  const long = (seats * pitch) / 2, middle = -(from + long);
  for (let row = 0; row < rows; row++) {
    const at = x + row * 1.7, top = floor + 0.7 + row * 1.05;
    b.box([side * at, (floor + top) / 2 - 0.3, middle], [0.85, (top - floor) / 2 + 0.3, long], row % 2 ? 0xe9e3d3 : 0xd8d0bd);
    for (let i = 0; i < seats; i++) {
      if (rng.chance(0.14)) continue;
      const z = -(from + (i + 0.5) * pitch + rng.range(-0.3, 0.3)), lean = rng.range(-0.12, 0.12), tall = rng.range(0.9, 1.1);
      const mark = { uv: CELL.dummy };
      b.box([side * at, top + 0.55 * tall, z], [0.24, 0.5 * tall, 0.36], 0xf2b632, side > 0 ? { left: mark } : { right: mark });
      b.blob([side * at - side * lean, top + 1.36 * tall, z + lean], [0.3, 0.36, 0.3], 0xffcf5a, 0xd99a1c);
      // Some of them wave.
      if (rng.chance(0.3)) for (const arm of [-1, 1]) b.beam([side * at, top + 0.85 * tall, z + arm * 0.36], [side * at, top + 1.75 * tall, z + arm * 0.72], 0.08, 0xf2b632);
    }
  }
}

// ------------------------------------------------------------------ claim forms

function paperGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(FORM.width, FORM.height, 6, 4);
  const [u0, v0, u1, v1] = CELL.form;
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  return geometry;
}

/** The forms in their gates. One that was driven through flies off over the car. */
class Papers {
  readonly root = new THREE.Group();
  private readonly plan: CrashPlan;
  private readonly sheets: THREE.Mesh[];
  /** Seconds in the air, or null while it hangs. */
  private readonly flying: (number | null)[];

  constructor(plan: CrashPlan, material: THREE.Material, geometry: THREE.BufferGeometry) {
    this.plan = plan;
    material.name = 'paper';
    this.sheets = plan.forms.map(() => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = 'paper';
      mesh.castShadow = true;
      return mesh;
    });
    this.flying = plan.forms.map(() => null);
    this.root.add(...this.sheets);
    this.reset();
  }

  reset(): void {
    this.plan.forms.forEach((_, i) => {
      this.flying[i] = null;
      this.place(i, 0);
    });
  }

  fly(index: number): void {
    this.flying[index] ??= 0;
  }

  update(dt: number): void {
    this.flying.forEach((seconds, i) => {
      if (seconds === null || seconds > FLUTTER_S) return;
      this.flying[i] = seconds + dt;
      this.place(i, seconds + dt);
    });
  }

  private place(i: number, t: number): void {
    const { d, x } = this.plan.forms[i]!;
    const mesh = this.sheets[i]!;
    const side = i % 2 ? 1 : -1;
    mesh.visible = t < FLUTTER_S;
    mesh.position.set(x + side * t * 2.5, FORM.lift + FORM.height / 2 + 9 * t - 5 * t * t, -d - 14 * t + 4 * t * t);
    mesh.rotation.set(-t * 5, side * t * 2.4, side * t * 3.1);
    mesh.scale.setScalar(1 - 0.5 * Math.max(0, t / FLUTTER_S) ** 2);
  }
}
