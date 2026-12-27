import * as THREE from 'three';
import type { CourseSpec } from '../track/course-spec.ts';
import { sunDirection } from '../track/sky.ts';

/**
 * What a wet or frozen surface mirrors: the course's own sky, its sun, and the cliff on the left.
 * Worked out from the direction alone, so it costs a few sums and never shows the car.
 */
export const MIRROR_GLSL = /* glsl */ `
  uniform vec3 mirrorZenith;
  uniform vec3 mirrorMiddle;
  uniform vec3 mirrorHaze;
  uniform vec3 mirrorRock;
  uniform vec3 mirrorToSun;
  uniform vec3 mirrorSun;

  float wetHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float wetNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(wetHash(i), wetHash(i + vec2(1.0, 0.0)), f.x), mix(wetHash(i + vec2(0.0, 1.0)), wetHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  /** Two of them for the price of one. */
  vec2 wetHash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * vec2(43758.5453, 22578.1459)); }
  vec2 wetNoise2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(wetHash2(i), wetHash2(i + vec2(1.0, 0.0)), f.x), mix(wetHash2(i + vec2(0.0, 1.0)), wetHash2(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  /**
   * The scene in direction r. blur: 0.02 like glass, 0.3 like damp asphalt. Looking along the road
   * a true mirror shows only the haze; this one tips up a little, to where the sky has colour.
   */
  vec3 mirrored(vec3 r, float blur) {
    float h = max(r.y * 1.25 + 0.09, 0.0);
    vec3 c = mix(mirrorHaze, mirrorMiddle, smoothstep(0.0, 0.22, h));
    c = mix(c, mirrorZenith, smoothstep(0.14, 0.78, h));
    float edge = 0.04 + blur;
    c = mix(c, mirrorRock, 0.75 * (1.0 - smoothstep(-edge, edge, r.y + r.x * 1.7 + 0.07)));
    float s = max(dot(r, mirrorToSun), 0.0);
    return c + mirrorSun * (pow(s, 6.0 / (blur + 0.02)) * 0.9 + pow(s, 8.0) * 0.12);
  }
  float grazing(vec3 toEye, vec3 n, float power) { return pow(1.0 - clamp(dot(toEye, n), 0.0, 1.0), power); }
`;

export function mirrorUniforms({ sky, light, paint }: CourseSpec): Record<string, THREE.IUniform> {
  return {
    mirrorZenith: { value: new THREE.Color(sky.zenith) },
    mirrorMiddle: { value: new THREE.Color(sky.middle) },
    mirrorHaze: { value: new THREE.Color(sky.haze) },
    mirrorRock: { value: new THREE.Color(paint.strata[0]).multiplyScalar(0.6) },
    mirrorToSun: { value: sunDirection(sky) },
    mirrorSun: { value: new THREE.Color(light.sun).multiplyScalar(Math.min(1.6, light.sunPower / 2.4)) },
  };
}

type Extend = (shader: THREE.WebGLProgramParametersWithUniforms) => void;

/** Both extensions need to know where in the world they are, and leave three's own chunks in place for the look to find. */
function withWorld(shader: THREE.WebGLProgramParametersWithUniforms, pars: string, finish: string): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vAt;\n${pars}`)
    .replace('#include <opaque_fragment>', `{\n${finish}\n}\n#include <opaque_fragment>`);
}

/** How wet rain leaves the road. */
export const wetnessOf = ({ weather }: CourseSpec): number => (weather?.falling?.kind === 'rain' ? Math.min(1, 0.6 + weather.falling.count / 6000) : 0);

/** A film of water on the road: dull underfoot, a mirror toward the horizon. `wetness` 0..1. */
export function wetFilm(spec: CourseSpec, wetness: number): Extend {
  const uniforms = { ...mirrorUniforms(spec), wetness: { value: wetness } };
  return (shader) => {
    Object.assign(shader.uniforms, uniforms);
    withWorld(shader, `uniform float wetness;\n${MIRROR_GLSL}`, /* glsl */ `
      vec3 toEye = cameraPosition - vAt;
      float range = length(toEye);
      toEye /= range;
      vec3 up = inverseTransformDirection(normal, viewMatrix);
      float pool = wetNoise(vAt.xz * vec2(0.55, 0.16)) * 0.7 + (range < 70.0 ? wetNoise(vAt.xz * vec2(1.9, 0.7)) : 0.5) * 0.3;
      float film = mix(0.35, 1.0, smoothstep(0.34, 0.62, pool));
      // Grit breaks the mirror up close by; further off it averages out.
      vec2 grit = range < 45.0 ? (wetNoise2(vAt.xz * 9.0) - 0.5) * 0.1 / (1.0 + range * 0.12) : vec2(0.0);
      vec3 r = reflect(-toEye, normalize(up + vec3(grit.x, 0.0, grit.y)));
      float amount = wetness * film * (0.05 + 0.8 * grazing(toEye, up, 3.6));
      // A shine lies on top of the road's own colour; mixed in, a warm sky would turn it to mud.
      outgoingLight = outgoingLight * (1.0 - 0.45 * amount) + mirrored(r, mix(0.3, 0.09, film)) * amount;`);
  };
}

/** Snow in sunlight: crystals that catch the light one at a time as you pass. */
export function snowSparkle(spec: CourseSpec): Extend {
  const uniforms = { sparkleToSun: { value: sunDirection(spec.sky) }, sparkleSun: { value: new THREE.Color(spec.light.sun) } };
  return (shader) => {
    Object.assign(shader.uniforms, uniforms);
    withWorld(shader, /* glsl */ `
  uniform vec3 sparkleToSun;
  uniform vec3 sparkleSun;
  vec3 crystal(vec3 p) { return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5453); }`, /* glsl */ `
      vec3 toEye = cameraPosition - vAt;
      float range = length(toEye);
      if (range < 60.0) {
        // Crystals keep about the same size on the screen: each band of distance has its own.
        float cell = 0.035 * exp2(floor(log2(max(range, 3.0) / 3.0)));
        vec3 at = vAt / cell;
        vec3 id = floor(at);
        vec3 k = crystal(id);
        vec3 facing = normalize(k * 2.0 - 1.0 + vec3(0.0, 0.6, 0.0));
        float lined = dot(facing, normalize(toEye / range + sparkleToSun));
        float dotted = 1.0 - smoothstep(0.12, 0.42, length((fract(at) - 0.5 - (k.zxy - 0.5) * 0.3).xz));
        float lit = smoothstep(0.12, 0.5, dot(reflectedLight.directDiffuse, vec3(0.333)));
        outgoingLight += sparkleSun * smoothstep(0.975, 0.995, lined) * dotted * lit * 3.0 * (1.0 - smoothstep(35.0, 60.0, range));
      }`);
  };
}
