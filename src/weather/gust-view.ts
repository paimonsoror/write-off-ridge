import * as THREE from 'three';
import { RAIL_LATERAL } from '../track/course-plan.ts';
import type { Course } from '../track/layout.ts';
import { sceneryMaterial } from '../track/materials.ts';
import { gullGeometry, hatGeometry } from '../track/models/gull.ts';
import { clamp, hash2, lerp, smoothstep } from '../track/rng.ts';
import { SpanBuilder, rgb } from '../track/span-mesh.ts';
import type { SpanMesh } from '../track/span-mesh.ts';
import type { GustClock } from './gust-clock.ts';
import { Onlookers } from './onlookers.ts';
import { Powder } from './powder.ts';

/** Stretch around a gust's place where there is anything to see, and how finely the road is sampled there. */
const BACK_M = 100;
const FORTH_M = 100;
const STEP_M = 5;
const STATIONS = (BACK_M + FORTH_M) / STEP_M + 1;
/** Numbers kept per station: a point on the centreline and the way across. */
const PLACE = 5;

const SOCK = { rings: 5, pitch: 0.92, mouth: 0.6, tip: 0.27, height: 6.2, lateral: RAIL_LATERAL + 0.7 } as const;
/** Socks along both rails, metres from the place: thickest where you are choosing a ramp. */
const SOCKS_AT = [-74, -50, -28, -9, 34, 60] as const;
/** Arrow boards over the road, this far ahead of the place. */
const BOARD = { ahead: 80, near: 58, bottom: 7.4, height: 1.9, halfWidth: 5.4, arrows: 5 } as const;
/** Or beside it, lower and smaller, where jumps follow each other and there is a face to be seen behind. */
const ASIDE = { lateral: 13.3, bottom: 3.2, size: 0.58 } as const;
const STREAKS = 60;
const STREAKS_EACH = 30;
const RIBBON = 44;
const PUFFS = 90;
const PUFFS_EACH = 45;
const HATS = 28;
const HATS_EACH = 14;
const GULLS_EACH = 3;
/** Drawn when the car is this close, metres before and after the place. */
const SEEN_BEFORE_M = 420;
const SEEN_AFTER_M = 150;
const HAT_COLORS = [0x2f2a3a, 0xe2382c, 0xffc62e, 0x2f7fd6, 0xf5efe2, 0x3aa65a, 0xd6589a] as const;

/** One wind line: along the wind, with a loop in it if it is feeling flamboyant. */
const STREAK_VERTEX = /* glsl */ `
  attribute vec4 from;
  attribute vec4 way;
  varying float vAlpha;
  varying float vRange;
  vec3 path(float t) {
    float loop = way.w;
    float a = 0.28, b = 0.72;
    float x, y;
    if (loop < 0.01) { x = t; y = 0.0; }
    else if (t < a) { x = t / a * 0.55; y = 0.0; }
    else if (t < b) { float k = (t - a) / (b - a) * 6.2832; x = 0.55 + sin(k) * loop / 15.0; y = (1.0 - cos(k)) * loop; }
    else { x = 0.55 + (t - b) / (1.0 - b) * 0.45; y = 0.0; }
    return from.xyz + vec3(way.x, 0.0, way.y) * x * 15.0 + vec3(0.0, y + sin(t * 7.0 + from.x) * 0.22, 0.0);
  }
  void main() {
    float t = position.x;
    float head = way.z * 1.5;
    float body = smoothstep(head - 0.5, head - 0.06, t) * (1.0 - smoothstep(head - 0.03, head, t));
    vec3 at = path(t);
    vec3 along = path(min(1.0, t + 0.01)) - path(max(0.0, t - 0.01));
    vec4 seen = viewMatrix * vec4(at, 1.0);
    vec3 side = normalize(cross((viewMatrix * vec4(along, 0.0)).xyz, seen.xyz));
    vRange = -seen.z;
    // Never thinner than a line you can see.
    seen.xyz += side * position.y * body * max(0.05, vRange * 0.0016);
    vAlpha = from.w * body * smoothstep(3.0, 9.0, vRange);
    gl_Position = projectionMatrix * seen;
    if (vAlpha < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
`;
const STREAK_FRAGMENT = /* glsl */ `
  uniform vec3 color;
  uniform vec3 fogColor;
  uniform vec2 fogRange;
  varying float vAlpha;
  varying float vRange;
  void main() {
    gl_FragColor = vec4(mix(color, fogColor, smoothstep(fogRange.x, fogRange.y, vRange)), vAlpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface Site {
  clock: GustClock;
  /** 1 blows to the right, -1 to the left. */
  side: number;
  /** 0..1, against the hardest gust of the course. */
  power: number;
  stations: Float32Array;
  socks: { ds: number; lateral: number; up: number; scale: number }[];
  board: number;
  /** The arrow board's middle, bottom edge and size. */
  aside: number;
  bottom: number;
  size: number;
  seed: number;
}

/**
 * Everything that tells you about the wind before it reaches you. Follows from the clocks and the
 * run's seconds alone, so a replay can jump to any moment. About ten draw calls, however many gusts.
 */
export class GustView {
  readonly root = new THREE.Group();
  private readonly sites: Site[];
  private readonly masts: SpanMesh;
  private readonly socks: THREE.InstancedMesh;
  private readonly arrows: THREE.InstancedMesh;
  private readonly hats: THREE.InstancedMesh;
  private readonly gulls: THREE.InstancedMesh;
  private readonly streaks: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly from: THREE.InstancedBufferAttribute;
  private readonly way: THREE.InstancedBufferAttribute;
  private readonly mist: Powder;
  private readonly onlookers: Onlookers;
  private readonly trash: { dispose(): void }[] = [];
  private readonly at = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly turn = new THREE.Euler();
  private readonly size = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();
  private readonly tint = new THREE.Color();
  private readonly dim: THREE.Color;
  private readonly lit: THREE.Color;
  private readonly right = { x: 1, z: 0 };

  constructor(course: Course, clocks: readonly GustClock[]) {
    const { spec } = course;
    const most = Math.max(...clocks.map((clock) => Math.abs(clock.plan.push)), 1);
    this.sites = clocks.map((clock, i) => this.survey(course, clock, most, i));

    const cloth = sceneryMaterial({ name: 'prop', vertexColors: true, side: THREE.DoubleSide });
    const lamps = new THREE.MeshBasicMaterial({ name: 'lamp', side: THREE.DoubleSide });
    this.trash.push(cloth, lamps);

    const out = new SpanBuilder();
    for (const site of this.sites) this.addMasts(out, course, site);
    this.masts = out.build(cloth, { shadowRange: 90 });
    this.root.add(this.masts.root);

    const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number, casts: boolean): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = casts;
      mesh.count = 0;
      this.root.add(mesh);
      this.trash.push(geometry, mesh);
      return mesh;
    };
    const socks = this.sites.reduce((sum, site) => sum + site.socks.length, 0) * SOCK.rings;
    this.socks = instanced(ringGeometry(), cloth, socks, true);
    for (let i = 0; i < socks; i++) this.socks.setColorAt(i, this.tint.set(i % SOCK.rings % 2 ? 0xfaf6ea : 0xff5a1f));
    const bulbs = this.sites.length * BOARD.arrows;
    this.arrows = instanced(arrowGeometry(), lamps, bulbs, false);
    this.dim = new THREE.Color(0x4a2a12);
    this.lit = new THREE.Color(0xffb020);
    for (let i = 0; i < bulbs; i++) this.arrows.setColorAt(i, this.dim);
    this.hats = instanced(hatGeometry(), cloth, HATS, true);
    for (let i = 0; i < HATS; i++) this.hats.setColorAt(i, this.tint.set(HAT_COLORS[i % HAT_COLORS.length]!));
    this.gulls = instanced(gullGeometry(), cloth, this.sites.length * GULLS_EACH, true);

    const ribbon = new THREE.InstancedBufferGeometry();
    const strip = new Float32Array(RIBBON * 2 * 3);
    const index: number[] = [];
    for (let i = 0; i < RIBBON; i++) {
      for (const k of [0, 1]) strip.set([i / (RIBBON - 1), k * 2 - 1, 0], (i * 2 + k) * 3);
      if (i > 0) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
    }
    ribbon.setAttribute('position', new THREE.BufferAttribute(strip, 3));
    ribbon.setIndex(index);
    this.from = new THREE.InstancedBufferAttribute(new Float32Array(STREAKS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.way = new THREE.InstancedBufferAttribute(new Float32Array(STREAKS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    ribbon.setAttribute('from', this.from);
    ribbon.setAttribute('way', this.way);
    ribbon.instanceCount = 0;
    const ink = new THREE.ShaderMaterial({
      name: 'wind',
      vertexShader: STREAK_VERTEX,
      fragmentShader: STREAK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        color: { value: new THREE.Color(0xffffff) },
        fogColor: { value: new THREE.Color(spec.sky.haze) },
        fogRange: { value: new THREE.Vector2(spec.light.fogNear, spec.light.fogFar) },
      },
    });
    this.streaks = new THREE.Mesh(ribbon, ink);
    this.streaks.frustumCulled = false;
    this.streaks.renderOrder = 5;
    this.root.add(this.streaks);
    this.trash.push(ribbon, ink);

    this.mist = new Powder(spec, PUFFS, { lit: 0xffffff, shade: 0xa9bccd });
    this.root.add(this.mist.mesh);
    this.trash.push(this.mist);
    this.onlookers = new Onlookers(course, clocks);
    this.root.add(this.onlookers.root);
    this.trash.push(this.onlookers);
    this.show(0, 0);
  }

  private survey({ line, plan, spec }: Course, clock: GustClock, most: number, i: number): Site {
    const { s, push } = clock.plan;
    const stations = new Float32Array(STATIONS * PLACE);
    for (let k = 0; k < STATIONS; k++) {
      const at = s - BACK_M + k * STEP_M;
      const { position } = line.frame(at);
      const h = line.heading(at);
      stations.set([position.x, position.y, position.z, Math.cos(h), Math.sin(h)], k * PLACE);
    }
    const isOpen = (at: number): boolean => (spec.land.open ?? []).some(([from, to]) => at > from + 2 && at < to - 2);
    const isMissing = (at: number): boolean => [...plan.gaps, ...plan.drops].some((g) => at > g.s0 - 2 && at < g.s1 + 2);
    const socks: Site['socks'] = [];
    for (const ds of SOCKS_AT) {
      if (isMissing(s + ds)) continue;
      // None in front of a sign: people want to read those.
      const isInTheWay = spec.signs.billboards.some((b) => b.s - s - ds > -2 && b.s - s - ds < 20);
      for (const side of [-1, 1]) if (side === 1 ? !isInTheWay : isOpen(s + ds)) socks.push({ ds, lateral: side * SOCK.lateral, up: SOCK.height, scale: 1 });
    }
    const crowded = clock.plan.leadSeconds < 3.6 && isOpen(s);
    return { clock, side: Math.sign(push), power: Math.abs(push) / most, stations, socks, board: crowded ? -BOARD.near : -BOARD.ahead, aside: crowded ? -Math.sign(push) * ASIDE.lateral : 0, bottom: crowded ? ASIDE.bottom : BOARD.bottom, size: crowded ? ASIDE.size : 1, seed: plan.seed + i * 13 };
  }

  private addMasts(out: SpanBuilder, course: Course, site: Site): void {
    const { s } = site.clock.plan;
    const steel = rgb(0xe9e4dc);
    const dark = rgb(0x23242c);
    const box = (ds: number, lateral: number, up: number, hx: number, hy: number, hz: number, color = steel): void => {
      this.locate(site, ds, lateral, up);
      const { x: c, z: n } = this.right;
      out.box({ x: this.at.x, y: this.at.y, z: this.at.z }, { x: c * hx, y: 0, z: n * hx }, { x: 0, y: hy, z: 0 }, { x: -n * hz, y: 0, z: c * hz }, color);
    };
    for (const { ds, lateral, up } of site.socks) {
      out.span(s + ds - 1, s + ds + 1);
      const foot = -1.1;
      box(ds, lateral, (up + 0.3 + foot) / 2, 0.075, (up + 0.3 - foot) / 2, 0.075);
      box(ds, lateral, up + 0.36, 0.13, 0.09, 0.13, rgb(0xe2382c));
    }
    out.span(s + site.board - 1, s + site.board + 1);
    const { board, aside, bottom } = site;
    const [height, halfWidth] = [BOARD.height * site.size, BOARD.halfWidth * site.size];
    const middle = bottom + height / 2;
    if (aside === 0) {
      const isBridge = (course.spec.land.open ?? []).some(([from, to]) => s + board > from && s + board < to);
      const [left, right] = [isBridge ? -SOCK.lateral - 0.2 : -8.6, SOCK.lateral + 0.2];
      for (const lateral of [left, right]) box(board, lateral, bottom / 2, 0.14, bottom / 2 + 1.1, 0.14);
      box(board, (left + right) / 2, bottom - 0.12, (right - left) / 2, 0.12, 0.12);
    } else {
      // Out over the sea on an arm.
      const post = Math.sign(aside) * (SOCK.lateral + 0.2);
      box(board, post, middle / 2 - 0.5, 0.14, middle / 2 + 0.6, 0.14);
      box(board, (post + aside) / 2, bottom - 0.1, Math.abs(aside - post) / 2 + halfWidth * 0.8, 0.1, 0.1);
    }
    box(board, aside, middle, halfWidth, height / 2, 0.16, dark);
    for (const edge of [-1, 1]) {
      box(board, aside, middle + (edge * height) / 2, halfWidth + 0.1, 0.07, 0.24, rgb(0xffc62e));
      box(board, aside + edge * halfWidth, middle, 0.07, height / 2, 0.24, rgb(0xffc62e));
    }
  }

  /** Puts `this.at` beside the road near a site, and `this.right` across it there. */
  private locate({ stations }: Site, ds: number, lateral: number, up: number): void {
    const f = clamp((ds + BACK_M) / STEP_M, 0, STATIONS - 1.001);
    const i = Math.floor(f);
    const k = f - i;
    const mix = (n: number): number => stations[i * PLACE + n]! + (stations[(i + 1) * PLACE + n]! - stations[i * PLACE + n]!) * k;
    this.right.x = mix(3);
    this.right.z = mix(4);
    this.at.set(mix(0) + this.right.x * lateral, mix(1) + up, mix(2) + this.right.z * lateral);
  }

  show(carS: number, seconds: number): void {
    let socks = 0;
    let arrows = 0;
    let streaks = 0;
    let puffs = 0;
    let hats = 0;
    let gulls = 0;
    for (const site of this.sites) {
      const ahead = site.clock.plan.s - carS;
      if (ahead > SEEN_BEFORE_M || ahead < -SEEN_AFTER_M) continue;
      const blow = site.clock.blow * lerp(0.75, 1, site.power);
      for (const sock of site.socks) socks = this.hangSock(site, sock, blow, seconds, socks);
      arrows = this.light(site, seconds, arrows);
      gulls = this.fly(site, seconds, gulls);
      // It goes on blowing behind you, but nobody is looking.
      if (blow < 0.02 || ahead < -70) continue;
      for (let i = 0; i < STREAKS_EACH && streaks < STREAKS; i++) this.streak(site, i, blow, seconds, streaks++);
      for (let i = 0; i < PUFFS_EACH && puffs < PUFFS; i++) this.puff(site, i, blow, seconds, puffs++);
      for (let i = 0; i < HATS_EACH && hats < HATS; i++) this.toss(site, i, blow, seconds, hats++);
    }
    for (let i = puffs; i < PUFFS; i++) this.mist.place(i, 0, -1e4, 0, 0, 0, 0, 0);
    this.mist.mesh.visible = puffs > 0;
    if (puffs > 0) this.mist.commit(seconds);
    this.streaks.geometry.instanceCount = streaks;
    this.streaks.visible = streaks > 0;
    if (streaks > 0) this.from.needsUpdate = this.way.needsUpdate = true;
    for (const [mesh, count] of [[this.socks, socks], [this.arrows, arrows], [this.hats, hats], [this.gulls, gulls]] as const) {
      mesh.count = count;
      mesh.visible = count > 0;
      if (count > 0) mesh.instanceMatrix.needsUpdate = true;
    }
    if (arrows > 0) this.arrows.instanceColor!.needsUpdate = true;
    this.masts.setWindow(carS - 90, carS, carS + 1200);
    this.onlookers.show(carS, seconds);
  }

  /** Hangs limp, leaning a little the way it is going to go, then stands straight out. */
  private hangSock(site: Site, { ds, lateral, up, scale }: Site['socks'][number], blow: number, seconds: number, from: number): number {
    // It gets to the windward side first, and up the road before down it.
    const phase = ds * 0.37 + lateral;
    const wind = clamp(0.2 + 0.05 * Math.sin(seconds * 1.3 + phase) + blow * 0.86, 0, 1);
    this.locate(site, ds, lateral, up);
    const heading = Math.atan2(this.right.z, this.right.x);
    let droop = 0;
    for (let i = 0; i < SOCK.rings; i++) {
      const slack = 1 - wind;
      droop = Math.min(1.45, droop + (i === 0 ? 0.35 : 0.62) * slack ** 0.8 * 1.5);
      const flutter = Math.sin(seconds * 13 - i * 1.25 + phase) * (0.02 + 0.085 * wind) * (0.4 + i * 0.3);
      const pitch = droop + flutter;
      const yaw = Math.sin(seconds * 8.3 - i * 0.9 + phase * 2) * 0.05 * (1 + i * 0.5) * wind;
      const length = SOCK.pitch * scale;
      const flat = Math.cos(pitch) * site.side;
      const [dx, dy, dz] = [Math.cos(heading + yaw) * flat, -Math.sin(pitch), Math.sin(heading + yaw) * flat];
      // The ring's own axis is +Y, wide end at the bottom.
      this.rotation.setFromUnitVectors(Y, this.size.set(dx, dy, dz));
      const wide = lerp(SOCK.mouth, SOCK.tip, i / (SOCK.rings - 1)) * scale;
      this.matrix.compose(this.at, this.rotation, this.size.set(wide, length * 1.06, wide));
      this.socks.setMatrixAt(from + i, this.matrix);
      this.at.set(this.at.x + dx * length, this.at.y + dy * length, this.at.z + dz * length);
    }
    return from + SOCK.rings;
  }

  /** Arrows run across the board the way the wind goes, faster than you would like. */
  private light(site: Site, seconds: number, from: number): number {
    const { blow, time } = site.clock;
    const isOn = time >= 0 && blow > 0.001;
    for (let i = 0; i < BOARD.arrows; i++) {
      this.locate(site, site.board, site.aside + (i - (BOARD.arrows - 1) / 2) * 2 * site.side * site.size, site.bottom + (BOARD.height / 2) * site.size);
      const h = Math.atan2(this.right.z, this.right.x);
      this.at.set(this.at.x + Math.sin(h) * -0.2, this.at.y, this.at.z + Math.cos(h) * 0.2);
      this.rotation.setFromEuler(this.turn.set(0, -h, 0));
      this.matrix.compose(this.at, this.rotation, this.size.set(site.side * site.size, site.size, 1));
      this.arrows.setMatrixAt(from + i, this.matrix);
      const run = isOn ? 0.35 + 0.65 * smoothstep(1 - Math.abs(((seconds * 1.9 - i / BOARD.arrows + 8) % 1) - 0.5) * 2.6) : 0;
      this.arrows.setColorAt(from + i, this.tint.copy(this.dim).lerp(this.lit, run));
    }
    return from + BOARD.arrows;
  }

  private streak(site: Site, i: number, blow: number, seconds: number, slot: number): void {
    const rate = 0.75 + 0.35 * hash2(i, 1, site.seed);
    const turn = seconds * rate + hash2(i, 2, site.seed);
    const round = Math.floor(turn);
    const ds = lerp(-85, 70, hash2(i, round, 3));
    const up = 0.7 + 6.5 * hash2(i, round, 4) ** 1.5;
    this.locate(site, ds, -site.side * lerp(16, 3, hash2(i, round, 5)), up);
    const a = this.from.array as Float32Array;
    const b = this.way.array as Float32Array;
    a[slot * 4] = this.at.x; a[slot * 4 + 1] = this.at.y; a[slot * 4 + 2] = this.at.z; a[slot * 4 + 3] = 0.62 * blow;
    b[slot * 4] = this.right.x * site.side; b[slot * 4 + 1] = this.right.z * site.side; b[slot * 4 + 2] = turn - round;
    b[slot * 4 + 3] = hash2(i, round, 6) < 0.35 ? 0.5 + 0.7 * hash2(i, round, 7) : 0;
  }

  /** Mist comes up over the windward rail, lies down across the road and goes off the other side. */
  private puff(site: Site, i: number, blow: number, seconds: number, slot: number): void {
    const turn = seconds * (0.7 + 0.3 * hash2(i, 11, site.seed)) + hash2(i, 12, site.seed);
    const round = Math.floor(turn);
    const t = turn - round;
    const across = lerp(-15, 21, t);
    const ds = lerp(-75, 65, hash2(i, round, 13)) + t * 3;
    const over = smoothstep((across + 15) / 7);
    const radius = lerp(0.7, 2.7, t) * (0.7 + 0.6 * hash2(i, round, 14));
    this.locate(site, ds, across * site.side, lerp(-3.5, 0.7 + 1.6 * hash2(i, round, 15), over));
    const outside = Math.max(0, Math.abs(across) - 9.4);
    const alpha = 0.34 * blow * smoothstep(t * 5) * (1 - smoothstep((t - 0.6) / 0.4));
    this.mist.place(slot, this.at.x, this.at.y, this.at.z, radius, this.at.y - 1.2 - outside * 2, alpha, hash2(i, 16, 1));
  }

  /** Free hats. */
  private toss(site: Site, i: number, blow: number, seconds: number, slot: number): void {
    const turn = seconds * (0.38 + 0.16 * hash2(i, 21, site.seed)) + hash2(i, 22, site.seed);
    const round = Math.floor(turn);
    const t = turn - round;
    const across = lerp(-17, 26, t);
    const hops = Math.abs(Math.sin(t * Math.PI * (2 + Math.floor(3 * hash2(i, round, 23)))));
    this.locate(site, lerp(-80, 55, hash2(i, round, 24)) + 6 * t, across * site.side, 0.4 + hops * (0.8 + 2.4 * hash2(i, round, 25)) - Math.max(0, across - 11) * 0.5);
    const spin = seconds * (5 + 5 * hash2(i, 26, 1));
    this.rotation.setFromEuler(this.turn.set(spin * 0.6 + i, i * 1.7, -spin * site.side));
    const size = 1.05 * smoothstep(t * 8) * (1 - smoothstep((t - 0.88) / 0.12)) * smoothstep(blow * 2.5);
    this.matrix.compose(this.at, this.rotation, this.size.setScalar(Math.max(1e-4, size)));
    this.hats.setMatrixAt(slot, this.matrix);
  }

  /** Hangs over the rail, nose to the wind. Then the wind has the better of it. */
  private fly(site: Site, seconds: number, from: number): number {
    const { time } = site.clock;
    for (let i = 0; i < GULLS_EACH; i++) {
      const key = i + (site.seed % 97) * 3;
      const gone = Math.max(0, time - 0.35 - 0.45 * i);
      const slide = 1.6 * gone + 3.4 * gone * gone;
      const lateral = -site.side * (4.5 + 3 * hash2(i, 31, site.seed)) + site.side * slide;
      const up = 4.4 + i * 1.1 + 0.35 * Math.sin(seconds * 1.7 + key) + 0.5 * gone;
      this.locate(site, -34 + i * 19 + 4 * hash2(i, 32, site.seed) + gone * 3, lateral, up);
      const h = Math.atan2(this.right.z, this.right.x);
      const wobble = Math.min(1, gone) * Math.sin(seconds * 15 + key) * 0.45 + 0.12 * Math.sin(seconds * 2.1 + key);
      const tumble = Math.max(0, gone - 1.1) * 5;
      // Nose along the way across, against the wind.
      this.rotation.setFromEuler(this.turn.set(-0.15 - Math.min(0.5, gone * 0.5) - tumble, -h - site.side * Math.PI / 2, wobble, 'YXZ'));
      const isThere = slide < 60;
      this.matrix.compose(this.at, this.rotation, this.size.setScalar(isThere ? 1 : 1e-4));
      this.gulls.setMatrixAt(from + i, this.matrix);
    }
    return from + GULLS_EACH;
  }

  dispose(): void {
    this.masts.dispose();
    for (const item of this.trash) item.dispose();
    this.root.removeFromParent();
    this.root.clear();
  }
}

const Y = new THREE.Vector3(0, 1, 0);

/** An open cuff, one unit long and wide at the bottom, so that each fits inside the last. */
function ringGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(0.86, 1, 1, 12, 1, true).translate(0, 0.5, 0);
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 3).fill(1), 3));
  return geometry;
}

/** A fat chevron pointing along +X. */
function arrowGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape([[-0.62, 0.66], [-0.1, 0.66], [0.56, 0], [-0.1, -0.66], [-0.62, -0.66], [0.04, 0]].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ShapeGeometry(shape);
}
