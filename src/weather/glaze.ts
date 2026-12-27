import * as THREE from 'three';
import { RAIL_LATERAL } from '../track/course-plan.ts';
import type { CoursePlan } from '../track/course-plan.ts';
import type { Course } from '../track/layout.ts';
import { SpanBuilder } from '../track/span-mesh.ts';
import type { Rgb, SpanMesh, Uv } from '../track/span-mesh.ts';
import { patchReach } from './patches.ts';
import type { PatchPlan } from './patches.ts';
import { MIRROR_GLSL, mirrorUniforms } from './wet.ts';

/**
 * Ice and standing water: flat sheets that mirror the sky. Ice is bright and cloudy with a frosted
 * rim; water is dark underfoot, all sky further off, and thins out to nothing at its edge.
 */
const VERTEX = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vUp;
  varying vec2 vSheet;
  void main() {
    vSheet = uv;
    vUp = normal;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 ice;
  uniform vec3 water;
  uniform vec3 frost;
  uniform vec3 fogColor;
  uniform vec2 fogRange;
  uniform float time;
  uniform float rain;
  varying vec3 vWorld;
  varying vec3 vUp;
  // Metres in from the rim, and 0 for ice or 1 for water.
  varying vec2 vSheet;
  ${MIRROR_GLSL}

  /** How far to the border between the two nearest of a scatter of points: 0 along the cracks. */
  float seam(vec2 p) {
    vec2 i = floor(p);
    float first = 9.0, second = 9.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 c = i + vec2(float(x), float(y));
      float d = distance(p, c + vec2(wetHash(c), wetHash(c + 31.7)));
      if (d < first) { second = first; first = d; } else second = min(second, d);
    }
    return second - first;
  }

  void main() {
    vec3 toEye = cameraPosition - vWorld;
    float range = length(toEye);
    toEye /= range;
    vec3 up = normalize(vUp);
    vec2 p = vWorld.xz;
    float ragged = wetNoise(p * 1.7) * 0.6 + wetNoise(p * 5.0) * 0.4;
    vec3 color;
    float alpha;

    if (vSheet.y > 0.5) {
      vec2 swell = vec2(wetNoise(p * 1.3 + time * 0.8), wetNoise(p.yx * 1.3 + 7.0 - time * 0.7)) - 0.5;
      swell += (vec2(wetNoise(p * 4.1 - time * 1.3), wetNoise(p.yx * 4.1 + time * 1.1)) - 0.5) * 0.5;
      // Drops landing: each one's ring tilts the water as it spreads.
      if (rain > 0.0 && range < 45.0) {
        vec2 cell = floor(p / 0.7);
        float beat = time * (1.3 + wetHash(cell) * 0.8) + wetHash(cell + 3.7) * 9.0;
        vec2 seat = (cell + 0.25 + 0.5 * vec2(wetHash(cell + floor(beat)), wetHash(cell - floor(beat)))) * 0.7;
        float grown = fract(beat);
        vec2 out_ = p - seat;
        float away = length(out_);
        float ring = smoothstep(0.05 + range * 0.001, 0.0, abs(away - grown * 0.34)) * (1.0 - grown);
        swell += out_ / max(away, 0.01) * ring * 5.0 * step(wetHash(cell + 9.1), rain);
      }
      vec3 n = normalize(up + vec3(swell.x, 0.0, swell.y) * 0.085);
      float mirror = 0.1 + 0.85 * grazing(toEye, n, 2.6);
      color = mix(water * 0.55, mirrored(reflect(-toEye, n), 0.03), mirror);
      // The lip of the pool holds a line of light.
      float lip = smoothstep(0.02, 0.1, vSheet.x) * (1.0 - smoothstep(0.1, 0.26 + range * 0.003, vSheet.x));
      color = mix(color, mix(mirrorHaze, vec3(1.0), 0.45), lip * 0.8);
      alpha = smoothstep(0.0, 0.2 + 0.15 * ragged, vSheet.x);
    } else {
      vec2 dent = vec2(wetNoise(p * 0.8), wetNoise(p.yx * 0.8 + 7.0)) - 0.5;
      vec3 n = normalize(up + vec3(dent.x, 0.0, dent.y) * 0.05);
      // Trapped air: pale clouds and a few long cracks, seen a little way down.
      vec2 below = p - toEye.xz / max(toEye.y, 0.25) * 0.05;
      float cloud = smoothstep(0.45, 0.85, wetNoise(below * 0.9) * 0.65 + wetNoise(below * 2.9) * 0.35);
      float crack = (1.0 - smoothstep(0.0, 0.022 + range * 0.0012, seam(below * vec2(0.42, 0.26)))) * smoothstep(0.42, 0.62, wetNoise(below * 0.31 + 5.0));
      vec3 body = mix(ice, ice * vec3(0.32, 0.62, 0.86), smoothstep(0.3, 1.6, vSheet.x) * 0.55);
      body = mix(body, frost, cloud * 0.28 + crack * 0.5 * (1.0 - smoothstep(25.0, 70.0, range)));
      float mirror = 0.12 + 0.6 * grazing(toEye, n, 3.0);
      color = mix(body, mirrored(reflect(-toEye, n), 0.02), mirror);
      // Never let it pass for snow: the colour stays, however flat you look across it.
      color = mix(color, ice, 0.3);
      float rime = 1.0 - smoothstep(0.1 + 0.3 * ragged, 0.3 + 0.5 * ragged, vSheet.x);
      color = mix(color, frost, rime * 0.85);
      alpha = smoothstep(0.0, 0.16 + 0.2 * ragged, vSheet.x);
    }

    color = mix(color, fogColor, smoothstep(fogRange.x, fogRange.y, range));
    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const RINGS = [1, 0.9, 0.72, 0.5, 0.25] as const;
const SECTORS = 30;
const LIFT = 0.02;
const FLAT: Rgb = [1, 1, 1];

export interface Glaze {
  span: SpanMesh;
  update(dtSeconds: number): void;
  dispose(): void;
}

export function buildGlaze(course: Course): Glaze | null {
  const { plan, spec } = course;
  const sheets = plan.patches.filter((p) => p.kind !== 'drift');
  if (sheets.length === 0) return null;
  const out = new SpanBuilder();
  if (spec.weather?.falling?.kind === 'rain') for (const gap of plan.gaps) addStream(out, course, gap);
  for (const patch of sheets) addSheet(out, course, patch);

  const uniforms = {
    ...mirrorUniforms(spec),
    ice: { value: new THREE.Color(spec.paint.ice) },
    water: { value: new THREE.Color(spec.paint.water) },
    frost: { value: new THREE.Color(spec.paint.snow[0]) },
    fogColor: { value: new THREE.Color(spec.sky.haze) },
    fogRange: { value: new THREE.Vector2(spec.light.fogNear, spec.light.fogFar) },
    time: { value: 0 },
    rain: { value: spec.weather?.falling?.kind === 'rain' ? Math.min(1, spec.weather.falling.count / 2400) : 0 },
  };
  const material = new THREE.ShaderMaterial({
    name: 'glaze',
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms,
    ...paintOnRoad(-3, -6),
  });
  const span = out.build(material, { receive: false });
  span.root.traverse((o) => (o.renderOrder = 1));
  return {
    span,
    update: (dt) => (uniforms.time.value += dt),
    dispose: () => material.dispose(),
  };
}

/** Blending for things lying flat on the road: the ink pass keeps its note of what is underneath. */
export function paintOnRoad(factor: number, units: number): THREE.ShaderMaterialParameters {
  return {
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: factor,
    polygonOffsetUnits: units,
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  };
}

/** What the rain has made of a pit: a stream across the bottom, from the cliff to the outer wall. */
function addStream(out: SpanBuilder, { line, terrain }: Course, gap: CoursePlan['gaps'][number]): void {
  const deep = Math.min(gap.depth - 0.35, STREAM_DEPTH);
  const h = deep - gap.depth;
  out.span(gap.s0, gap.s1);
  // The far wall slopes, so the water reaches further than the floor does.
  const end = Math.max(gap.s0 + 2, gap.s1 - (gap.depth - deep) * 2.1);
  const steps = Math.max(1, Math.round((end - gap.s0) / 5));
  for (let i = 0; i < steps; i++) {
    const [s0, s1] = [i, i + 1].map((k) => gap.s0 + 0.02 + ((end - gap.s0) * k) / steps) as [number, number];
    const [a, b, c, d] = [line.point(s0, terrain.cliffFoot(s0), h), line.point(s0, RAIL_LATERAL + 0.5, h), line.point(s1, RAIL_LATERAL + 0.5, h), line.point(s1, terrain.cliffFoot(s1), h)];
    const [near, far] = [line.frame(s0).up, line.frame(s1).up];
    out.quad(a, b, c, d, [[2, 1], [2, 1], [2, 1], [2, 1]], FLAT, [near, near, far, far]);
  }
}
const STREAM_DEPTH = 0.9;

function addSheet(out: SpanBuilder, { line }: Course, patch: PatchPlan): void {
  const kind = patch.kind === 'water' ? 1 : 0;
  out.span(patch.s - patch.halfLength, patch.s + patch.halfLength);
  const corner = (ring: number, sector: number): { ds: number; dl: number; uv: Uv } => {
    const angle = (sector / SECTORS) * Math.PI * 2;
    const reach = patchReach(patch, angle);
    const k = RINGS[ring] ?? 0;
    const [x, y] = [Math.cos(angle) * reach * patch.halfLength, Math.sin(angle) * reach * patch.halfWidth];
    // Distance to the rim across the shape, not along the spoke.
    const steep = Math.hypot(Math.cos(angle) / patch.halfLength, Math.sin(angle) / patch.halfWidth) ** -1;
    return { ds: x * k, dl: y * k, uv: [(1 - k) * reach * steep * 0.8, kind] };
  };
  const place = ({ ds, dl }: { ds: number; dl: number }) => line.point(patch.s + ds, patch.lateral + dl, LIFT);
  for (let j = 0; j < SECTORS; j++) {
    for (let i = 0; i < RINGS.length; i++) {
      const [a, b, c, d] = [corner(i, j), corner(i, j + 1), corner(i + 1, j + 1), corner(i + 1, j)];
      const up = line.frame(patch.s + a.ds).up;
      // Seen from above, angles run from down the course toward the right.
      out.tri(place(a), place(d), place(b), [a.uv, d.uv, b.uv], [FLAT, FLAT, FLAT], [up, up, up]);
      if (i < RINGS.length - 1) out.tri(place(d), place(c), place(b), [d.uv, c.uv, b.uv], [FLAT, FLAT, FLAT], [up, up, up]);
    }
  }
}
