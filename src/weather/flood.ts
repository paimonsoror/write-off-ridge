import * as THREE from 'three';
import type { Vec3 } from '../shared/contract.ts';
import { RAIL_LATERAL } from '../track/course-plan.ts';
import { MOUTH } from '../track/idols.ts';
import type { Course } from '../track/layout.ts';
import { duckGeometry } from '../track/props.ts';
import { createRng, lerp } from '../track/rng.ts';
import { DEEP_S, DRAIN_S, FLOOD_MS, FRONT_M, MOUTH_M, PERIOD_S, RIVER_BELOW_M, SWELL_DEEP_M, SWELL_M } from './flood-clock.ts';
import type { FloodClock } from './flood-clock.ts';
import { Powder } from './powder.ts';
import { MIRROR_GLSL, mirrorUniforms } from './wet.ts';

const ROW_M = 3;
/** Spray thrown up along the front, and out of the mouth. */
const FRONT_PUFFS = 90;
const MOUTH_PUFFS = 60;
const DUCKS = 12;
/** The water from the mouth lands this far across the road. */
const LANDING = 1.5;

const float = (n: number): string => n.toFixed(3);

/** The same sums as `FloodClock`, so the water you see is the water that lifts you. */
const VERTEX = /* glsl */ `
  attribute vec4 flow;
  attribute vec2 kind;
  uniform float burst;
  /** What the physics counts, so that a car rides the waves you see. */
  uniform float waves;
  varying vec3 vAt;
  varying vec2 vRoad;
  varying float vFill;
  varying float vLead;
  varying float vDepth;
  varying float vEdge;
  varying float vKind;
  varying float vOut;
  float fillAt(float down) {
    float lag = burst - max(down, 0.0) / ${float(FLOOD_MS)};
    vLead = lag < 0.0 ? -1.0 : mod(lag, ${float(PERIOD_S)}) * ${float(FLOOD_MS)};
    if (lag < 0.0) return 0.0;
    lag = mod(lag, ${float(PERIOD_S)});
    return clamp(lag * ${float(FLOOD_MS)} / ${float(FRONT_M)}, 0.0, 1.0) * (1.0 - smoothstep(0.0, 1.0, (lag - ${float(DEEP_S)}) / ${float(DRAIN_S)}));
  }
  void main() {
    // flow: metres down from the mouth, metres across, full depth, foam at this edge.
    // kind: 0 on the road, 1 over the pit, 2 out of the mouth; then how far along that jet.
    float fill = fillAt(flow.x);
    vec3 at = position;
    float swell = sin(flow.x * 0.42 - waves * 5.1 + flow.y * 0.5) * 0.5 + sin(flow.x * 0.9 + flow.y * 1.3 - waves * 7.7) * 0.3 + sin(flow.y * 1.9 + waves * 3.3) * 0.2;
    float level = flow.z * fill;
    vOut = kind.y;
    if (kind.x > 1.5) {
      vFill = clamp(burst * 1.6 - kind.y, 0.0, 1.0) * (1.0 - smoothstep(0.0, 1.0, (mod(max(burst, 0.0), ${float(PERIOD_S)}) - ${float(DEEP_S)}) / ${float(DRAIN_S)})) * step(0.0, burst);
      at.y += swell * 0.25;
    } else {
      if (kind.x > 0.5) {
        level = mix(-${float(RIVER_BELOW_M)}, flow.z, fill);
        vFill = 1.0;
        swell *= mix(0.25, 1.0, fill);
      } else {
        vFill = smoothstep(0.02, 0.2, level);
        if (level < 0.02) level = -0.6;
      }
      at.y += level + swell * (${float(SWELL_M)} + ${float(SWELL_DEEP_M)} * fill) + smoothstep(${float(FRONT_M)}, 0.0, vLead) * fill * 0.5;
    }
    vDepth = flow.z * fill;
    vEdge = flow.w;
    vKind = kind.x;
    vRoad = flow.xy;
    vAt = at;
    gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 water;
  uniform vec3 mud;
  uniform vec3 foam;
  uniform vec3 fogColor;
  uniform vec2 fogRange;
  uniform float time;
  varying vec3 vAt;
  varying vec2 vRoad;
  varying float vFill;
  varying float vLead;
  varying float vDepth;
  varying float vEdge;
  varying float vKind;
  varying float vOut;
  ${MIRROR_GLSL}
  void main() {
    if (vFill < 0.01) discard;
    vec3 toEye = cameraPosition - vAt;
    float range = length(toEye);
    toEye /= range;
    bool isJet = vKind > 1.5;
    float isRiver = vKind > 0.5 && !isJet ? 1.0 - clamp(vDepth, 0.0, 1.0) : 0.0;
    // Everything in it is going down the road at the speed of the car it carries.
    vec2 p = isJet ? vec2(vRoad.y * 1.3, vOut * 9.0 - time * 5.0) : mix(vec2(vRoad.y, vRoad.x - time * ${float(FLOOD_MS)}), vec2(vRoad.x, vRoad.y - time * 2.6), isRiver);
    float a = wetNoise(p * vec2(0.9, 0.22));
    float b = wetNoise(p * vec2(2.3, 0.6) + a * 2.0 + time * 0.6);
    float c = wetNoise(p * vec2(5.5, 1.7) - time * 0.9);
    vec3 n = normalize(vec3((b - 0.5) * 0.7 + (c - 0.5) * 0.4, 1.0, (a - 0.5) * 0.6 + (c - 0.5) * 0.3));
    vec3 body = mix(water, mud, 0.35 + 0.4 * a);
    float sun = max(dot(n, mirrorToSun), 0.0);
    body *= 0.55 + 0.6 * sun;
    vec3 color = mix(body, mirrored(reflect(-toEye, n), 0.12), 0.08 + 0.6 * grazing(toEye, n, 3.0));
    // Foam: in streaks along the current, thick where it is breaking and where it rubs along the sides.
    float breaking = 1.0 - smoothstep(4.0, 24.0, vLead);
    float want = isJet ? 0.72 + 0.2 * vOut : 0.2 + 0.75 * breaking * step(0.0, vLead) + 0.55 * vEdge + 0.6 * (1.0 - smoothstep(0.1, 0.9, vDepth));
    want = mix(want, 0.12 + 0.35 * vEdge, isRiver);
    float streak = b * 0.55 + c * 0.45;
    float froth = smoothstep(1.0 - want, 1.28 - want, streak + 0.12);
    color = mix(color, foam * (0.72 + 0.4 * sun), froth * 0.92);
    color = mix(color, fogColor, smoothstep(fogRange.x, fogRange.y, range));
    float ragged = isJet ? smoothstep(0.0, 0.3, 1.0 - abs(vRoad.y) + (b - 0.5) * 0.7) : 1.0;
    // The road goes underneath the jet, and whoever drives through it must still see the road.
    float near = isJet ? smoothstep(4.0, 16.0, range) : 1.0;
    // A look that outlines things would still outline what is too thin to see.
    if (near < 0.15) discard;
    gl_FragColor = vec4(color, vFill * ragged * near * (isJet ? 0.94 : 0.96));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** A river that comes out of a stone face, takes the road for itself and pours off the end of it. */
export class Flood {
  readonly root = new THREE.Group();
  private readonly clock: FloodClock;
  private readonly course: Course;
  private readonly surface: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly spray: Powder;
  private readonly ducks: THREE.InstancedMesh;
  private readonly seeds: Float32Array;
  private readonly mouth: Vec3;
  private readonly landing: Vec3;
  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly spin = new THREE.Euler();
  private readonly unit = new THREE.Vector3(1, 1, 1);

  constructor(course: Course, clock: FloodClock, propMaterial: THREE.Material) {
    this.course = course;
    this.clock = clock;
    const { spec, plan, line } = course;
    const { s } = clock.plan;
    const rng = createRng(plan.seed + 1500);
    this.seeds = Float32Array.from({ length: (FRONT_PUFFS + MOUTH_PUFFS + DUCKS) * 3 }, () => rng.next());
    const idol = course.idols.find((face) => Math.abs(face.spec.s - s) < 12);
    this.mouth = idol ? idol.at(0, MOUTH.up, 0.4) : line.point(s, -10, 4);
    this.landing = line.point(s + 7, LANDING, clock.plan.depth);

    const { sky, light, paint } = spec;
    const uniforms = {
      ...mirrorUniforms(spec),
      water: { value: new THREE.Color(paint.water) },
      mud: { value: new THREE.Color(paint.pitFloor).lerp(new THREE.Color(paint.water), 0.35) },
      foam: { value: new THREE.Color(sky.haze).lerp(new THREE.Color(0xffffff), 0.72) },
      fogColor: { value: new THREE.Color(sky.haze) },
      fogRange: { value: new THREE.Vector2(light.fogNear, light.fogFar) },
      burst: { value: -1 },
      waves: { value: 0 },
      time: { value: 0 },
    };
    const material = new THREE.ShaderMaterial({ name: 'flood', vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms, transparent: true, side: THREE.DoubleSide });
    this.surface = new THREE.Mesh(this.sheet(), material);
    this.surface.frustumCulled = false;
    this.surface.matrixAutoUpdate = false;
    this.surface.renderOrder = 2;
    this.spray = new Powder(spec, FRONT_PUFFS + MOUTH_PUFFS, { lit: new THREE.Color(0xffffff).lerp(new THREE.Color(sky.haze), 0.25), shade: new THREE.Color(paint.water).lerp(new THREE.Color(sky.haze), 0.6) });
    this.ducks = new THREE.InstancedMesh(duckGeometry(), propMaterial, DUCKS);
    this.ducks.frustumCulled = false;
    this.ducks.castShadow = true;
    this.root.add(this.surface, this.spray.mesh, this.ducks);
  }

  private sheet(): THREE.BufferGeometry {
    const { line, terrain } = this.course;
    const { plan, pit } = this.clock;
    const positions: number[] = [];
    const flow: number[] = [];
    const kind: number[] = [];
    const index: number[] = [];
    const put = (p: Vec3, f: readonly [number, number, number, number], k: readonly [number, number]): void => {
      positions.push(p.x, p.y, p.z);
      flow.push(...f);
      kind.push(...k);
    };
    const strip = (columns: number, rows: number, first: number): void => {
      for (let r = 0; r < rows - 1; r++) {
        for (let c = 0; c < columns - 1; c++) {
          const a = first + r * columns + c;
          index.push(a, a + 1, a + columns + 1, a, a + columns + 1, a + columns);
        }
      }
    };
    // On the road and along the ledge beside it, then over the brink.
    const from = plan.s - MOUTH_M;
    const stations: { s: number; isPit: boolean }[] = [];
    const run = (a: number, b: number, isPit: boolean): void => {
      const count = Math.max(1, Math.round((b - a) / ROW_M));
      for (let i = 0; i <= count; i++) stations.push({ s: lerp(a, b, i / count), isPit });
    };
    if (pit) {
      run(from, pit.s0, false);
      run(pit.s0, pit.s1, true);
      run(pit.s1, plan.endS, false);
    } else run(from, plan.endS, false);
    for (const { s, isPit } of stations) {
      const full = this.clock.fullDepthAt(s);
      const edge = terrain.ledgeEdge(s);
      const wall = RAIL_LATERAL + 0.5;
      const laterals = [terrain.cliffFoot(s) - 0.1, -8.4, -5, -1.7, 1.7, 5, 8, wall, lerp(wall, edge, 0.6), edge + 0.5, edge + 1.6];
      laterals.forEach((lateral, i) => {
        const isOver = i === laterals.length - 1;
        const rim = isOver ? 1 : i === 0 || i === laterals.length - 2 ? 0.9 : i === 1 || i === 6 ? 0.35 : 0;
        // The ledge lies higher than the road, so the river in the pit stops at its wall.
        const isBeside = i > 7;
        put(line.point(s, lateral, isOver ? -3.4 : 0), [s - plan.s, lateral, full, rim], [isPit && !isBeside ? 1 : 0, 0]);
      });
    }
    strip(11, stations.length, 0);

    // Out of the mouth in an arc: wide, and wider where it lands.
    const first = positions.length / 3;
    const steps = 12;
    const idol = this.course.idols.find((face) => Math.abs(face.spec.s - plan.s) < 12);
    const across = idol?.across ?? line.frame(plan.s).tangent;
    const half = idol ? MOUTH.half * idol.spec.size : 2;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const w = half * (0.94 + 0.7 * t * t);
      const y = lerp(this.mouth.y, this.landing.y - 0.4, t * t) + 1.1 * Math.sin(Math.PI * t);
      for (const side of [-1, -0.4, 0.4, 1]) {
        put({ x: lerp(this.mouth.x, this.landing.x, t) + across.x * side * w, y: y - Math.abs(side) * 0.5, z: lerp(this.mouth.z, this.landing.z, t) + across.z * side * w }, [0, side, 1, 0], [2, t]);
      }
    }
    strip(4, steps + 1, first);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('flow', new THREE.Float32BufferAttribute(flow, 4));
    geometry.setAttribute('kind', new THREE.Float32BufferAttribute(kind, 2));
    geometry.setIndex(index);
    return geometry;
  }

  /** Put everything where it is at the clock's time; `seconds` keeps the river moving before it starts. */
  show(carS: number, seconds: number): void {
    const { clock } = this;
    const { plan } = clock;
    const isNear = carS > plan.s - 900 && carS < plan.endS + 160;
    this.root.visible = isNear;
    if (!isNear) return;
    const { uniforms } = this.surface.material;
    const burst = clock.time < 0 ? -1 : clock.burst;
    uniforms.burst!.value = burst;
    uniforms.waves!.value = clock.time;
    uniforms.time!.value = seconds % 600;
    this.showSpray(burst);
    this.showDucks(burst, seconds);
  }

  private showSpray(burst: number): void {
    const { clock, spray, seeds, course } = this;
    const { time, plan } = clock;
    spray.mesh.visible = time >= 0;
    if (time < 0) return;
    const { line } = course;
    const surge = burst < 0 ? -1 : burst % PERIOD_S;
    const front = plan.s + surge * FLOOD_MS;
    const isRunning = surge >= 0 && front < plan.endS + 14;
    for (let i = 0; i < FRONT_PUFFS; i++) {
      const [a, b, c] = [seeds[i * 3]!, seeds[i * 3 + 1]!, seeds[i * 3 + 2]!];
      const age = (time * (1.1 + 0.6 * c) + b) % 1;
      if (!isRunning) {
        spray.place(i, 0, 0, 0, 0, 0, 0, 0);
        continue;
      }
      const s = Math.min(plan.endS + 6, front + 2.5 - age * 15 - b * 3);
      const lateral = -9.6 + 21 * a;
      const p = line.point(Math.max(plan.s - 6, s), lateral);
      const left = 1 - Math.max(0, front - plan.endS + 20) / 34;
      spray.place(i, p.x, p.y + 0.6 + Math.sin(Math.PI * age) * (1.2 + 2.6 * c), p.z, (0.7 + 2.2 * Math.sqrt(age)) * (0.7 + 0.6 * b), p.y, Math.min(1, age * 7) * (1 - age) * 0.95 * Math.max(0, left), b);
    }
    // A cough and a dribble first, then all of it.
    const cough = burst < 0 ? 0.35 + 0.3 * Math.sin(time * 14) : surge < DEEP_S ? 1 : Math.max(0, 1 - (surge - DEEP_S) / DRAIN_S);
    const { mouth, landing } = this;
    for (let i = 0; i < MOUTH_PUFFS; i++) {
      const k = FRONT_PUFFS + i;
      const [a, b, c] = [seeds[k * 3]!, seeds[k * 3 + 1]!, seeds[k * 3 + 2]!];
      const age = (time * (0.9 + 0.5 * c) + b) % 1;
      const t = age * (burst < 0 ? 0.55 : 1.15);
      const y = lerp(mouth.y, landing.y, Math.min(1, t * t)) + (t > 0.85 ? (t - 0.85) * 7 : 0) + (a - 0.5) * 1.4;
      const out = (c - 0.5) * (2.5 + 5 * age);
      spray.place(k, lerp(mouth.x, landing.x, t) + out, y, lerp(mouth.z, landing.z, t) + (a - 0.5) * (2.5 + 5 * age), 0.5 + (burst < 0 ? 1.1 : 2.6) * age * (0.6 + 0.8 * b), landing.y - 1.4, Math.min(1, age * 8) * (1 - age) ** 0.8 * cough, a);
    }
    spray.commit(time);
  }

  /** Someone was having a bath up there. They ride at the front, well ahead of the car. */
  private showDucks(burst: number, seconds: number): void {
    const { clock, seeds, ducks, course } = this;
    const { plan } = clock;
    const surge = burst < 0 ? -1 : burst % PERIOD_S;
    ducks.visible = surge >= 0 && plan.s + surge * FLOOD_MS < plan.endS + 60;
    if (!ducks.visible) return;
    for (let i = 0; i < DUCKS; i++) {
      const k = FRONT_PUFFS + MOUTH_PUFFS + i;
      const [a, b, c] = [seeds[k * 3]!, seeds[k * 3 + 1]!, seeds[k * 3 + 2]!];
      const s = plan.s + (surge - 0.45 - 0.9 * a) * FLOOD_MS;
      const isOut = s > plan.s && s < plan.endS + 20;
      if (isOut) {
        // Over the edge at the end, one after another.
        const beyond = Math.max(0, s - plan.endS + 30);
        const lateral = -6.6 + 13.2 * b + beyond * 0.32;
        const p = course.line.point(Math.min(s, plan.endS), lateral);
        const depth = clock.fullDepthAt(s) + (clock.isPit(s) ? -0.1 : 0);
        this.position.set(p.x, p.y + depth + 0.22 + 0.16 * Math.sin(seconds * 4 + b * 20) - Math.max(0, beyond - 14) ** 1.6 * 0.12, p.z);
        this.rotation.setFromEuler(this.spin.set(0.22 * Math.sin(seconds * 3.1 + a * 9), a * 6 + seconds * (c - 0.5) * 1.6, 0.25 * Math.sin(seconds * 3.7 + c * 9)));
      }
      this.unit.setScalar(isOut ? 1 : 0.0001);
      ducks.setMatrixAt(i, this.matrix.compose(this.position, this.rotation, this.unit));
    }
    ducks.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.surface.geometry.dispose();
    this.surface.material.dispose();
    this.spray.dispose();
    this.ducks.geometry.dispose();
    this.ducks.dispose();
  }
}
