import * as THREE from 'three';
import { CRAFT_SKY } from './craft-materials.ts';
import { AIR, SKY_MAP } from './film-glsl.ts';

export const SKY_WIDTH = 4096;
const HEIGHT = 1024;
/** Painted in strips, so no single draw keeps the GPU long enough for the browser to worry. */
const STRIPS = 16;

/** Where the heaps of cloud stand: azimuth (0 = down the course, right positive), elevation of the base, half width, height. Radians. */
const HEAPS: readonly (readonly [number, number, number, number])[] = [
  // Drawn in this order: the far, low ones first.
  [0.06, 0.028, 0.2, 0.05], [0.62, 0.03, 0.3, 0.075], [-0.52, 0.03, 0.26, 0.055], [1.2, 0.03, 0.34, 0.08], [1.9, 0.03, 0.4, 0.085], [2.7, 0.028, 0.4, 0.07], [-1.3, 0.03, 0.4, 0.07], [-2.3, 0.03, 0.5, 0.08],
  [0.3, 0.075, 0.21, 0.12], [0.98, 0.09, 0.3, 0.19], [-0.24, 0.12, 0.13, 0.06], [1.72, 0.12, 0.36, 0.2], [2.5, 0.12, 0.4, 0.18], [-0.95, 0.16, 0.3, 0.15], [-1.9, 0.13, 0.42, 0.19], [3.0, 0.2, 0.3, 0.13],
  [0.55, 0.3, 0.16, 0.055], [-0.42, 0.34, 0.2, 0.07], [1.35, 0.4, 0.24, 0.09], [0.08, 0.46, 0.14, 0.045],
];

/** The same for a storm: long banks with a level base, few and big, with sky between. */
const STORM: typeof HEAPS = [
  [0.12, 0.075, 0.44, 0.055], [-1.15, 0.085, 0.4, 0.06], [1.35, 0.09, 0.44, 0.065], [2.75, 0.1, 0.6, 0.09], [-2.6, 0.1, 0.5, 0.08], [2.05, 0.085, 0.36, 0.055],
  [-0.62, 0.18, 0.54, 0.13], [-2.1, 0.22, 0.75, 0.16], [0.55, 0.24, 0.66, 0.17], [1.95, 0.27, 0.72, 0.18], [3.05, 0.3, 0.5, 0.16],
  [-0.2, 0.46, 0.5, 0.15], [-1.45, 0.5, 0.6, 0.17], [1.15, 0.55, 0.6, 0.17],
];
/** Below the horizon: no cloud at all. */
const NOTHING = [0, -3, 0.001, 0.001] as const;
const CLOUD_WIDTH = 3072;

const VERTEX = /* glsl */ `
varying vec2 vUv;
uniform vec2 uStrip;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.x, mix(uStrip.x, uStrip.y, vUv.y) * 2.0 - 1.0, 0.0, 1.0);
  vUv.y = mix(uStrip.x, uStrip.y, vUv.y);
}`;

const FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform vec4 uHeaps[${HEAPS.length}];
uniform vec3 uZenith, uMiddle, uLow, uGlow, uCloudLit, uCloudShade, uLand, uLandLit;
/** How much there is of clouds, cirrus and headlands. */
uniform vec3 uShown;
/** 1 for storm clouds. */
uniform float uStormy;
/** 1 to paint nothing but the clouds, with how much they cover in alpha. */
uniform float uApart;
${SKY_MAP}
${AIR}
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 6; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= 0.5; }
  return s;
}
/** Swelling of heap k at q, in heights of the heap: x along, y up from its base. */
float heap(vec2 q, float wide, float seed) {
  q += (vec2(fbm(q * 2.3 + seed), fbm(q * 2.3 + seed + 31.0)) - 0.5) * 0.34;
  float top = -1.0;
  float peak = hash(vec2(seed, 3.0)) * 0.9 - 0.45;
  for (int i = 0; i < 18; i++) {
    float k = float(i);
    float x = (hash(vec2(seed, k + 11.0)) * 2.0 - 1.0);
    float rise = max(0.1, 1.0 - pow(abs(x - peak) / 1.25, 1.35));
    float r = mix(0.2, 0.44, hash(vec2(seed, k + 41.0))) * (0.55 + 0.6 * rise);
    vec2 c = vec2(x * wide * 0.86, (hash(vec2(seed, k + 71.0)) * 0.78 + 0.06) * rise);
    vec2 d = q - c;
    float h = r * r - dot(d, d);
    float z = h > 0.0 ? sqrt(h) + (hash(vec2(seed, k + 97.0)) - 0.6) * 0.22 : -length(d) + r - 0.22;
    float m = clamp(0.5 + 0.5 * (top - z) / 0.09, 0.0, 1.0);
    top = mix(z, top, m) + 0.09 * m * (1.0 - m);
  }
  return top + (fbm(q * 3.1 + seed) - 0.5) * 0.34 + (fbm(q * 10.0) - 0.5) * 0.07;
}
/** How deep q lies inside a storm's bank, in heights of the bank. Level underneath, softly heaped on top, thin at both ends. */
float bank(vec2 q, float wide, float seed) {
  float x = q.x / wide;
  float end = 1.0 - pow(min(1.0, abs(x + 0.12)), 2.4);
  float crest = end * (0.34 + 1.05 * fbm(vec2(q.x * 0.85 + seed, seed * 1.7)));
  return crest - q.y + (fbm(q * vec2(1.7, 2.3) + seed) - 0.5) * 0.5 * end;
}
#ifdef CRAFT
${CRAFT_SKY}
#endif
void main() {
  vec3 d = skyRay(vUv);
  float up = max(d.y, 0.0);
  float azimuth = atan(d.x, -d.z);
  float elevation = asin(clamp(d.y, -1.0, 1.0));
  #ifdef CRAFT
    gl_FragColor = vec4(craftSky(d, azimuth, elevation), 1.0);
    return;
  #endif
  float s = max(dot(d, uSunDir), 0.0);
  float sunAzimuth = atan(uSunDir.x, -uSunDir.z);
  float sunSide = 0.5 + 0.5 * cos(azimuth - sunAzimuth);

  // The clear sky: deep overhead, milky at the rim, warm round the sun.
  vec3 color = mix(uMiddle, uZenith, smoothstep(0.08, 0.75, up));
  color = mix(mix(uLow, airColor(normalize(vec3(d.x, 0.02, d.z))), 0.55), color, smoothstep(-0.02, 0.26, up));
  color += uGlow * (pow(s, 5.0) * 0.16 + pow(s, 24.0) * 0.3 + pow(s, 220.0) * 0.8);
  color += uGlow * 0.16 * pow(sunSide, 3.0) * exp(-up * 7.0);

  // Torn cloud, very high.
  vec2 high = d.xz / (up + 0.12);
  float streak = fbm(vec2(high.x * 0.9 + high.y * 0.5, high.y * 3.2 - high.x) + fbm(high * 1.7) * 1.4);
  float veil = smoothstep(0.5, 0.86, streak) * smoothstep(0.1, 0.4, up) * uShown.y;
  color = mix(color, uCloudLit * mix(vec3(0.72, 0.78, 0.95), vec3(1.0), sunSide), veil * 0.5);

  float cloudy = 0.0;
  if (uApart > 0.5) color = vec3(0.0);
  // Heaps.
  for (int i = 0; i < ${HEAPS.length}; i++) {
    vec4 h = uHeaps[i];
    float away = mod(azimuth - h.x + 9.42477796, 6.2831853) - 3.14159265;
    vec2 q = vec2(away * cos(elevation), elevation - h.y) / h.w;
    float wide = h.z / h.w;
    if (abs(q.x) > wide + 0.9 || q.y < -0.6 || q.y > 1.9) continue;
    float seed = float(i) * 5.7 + 1.0;
    float far = 1.0 - smoothstep(0.02, 0.3, h.y);
    if (uStormy > 0.5) {
      float deep = bank(q, wide, seed);
      float level = q.y + (fbm(vec2(q.x * 0.9, seed)) - 0.5) * 0.12 + (fbm(q * vec2(2.6, 4.0) + seed) - 0.5) * 0.1;
      float whole = smoothstep(0.0, 0.34, deep) * smoothstep(-0.03, 0.1, level) * min(1.0, uShown.x);
      if (whole < 0.003) continue;
      // Darkest underneath. What light there is comes in over the top, and rounds the billows a little.
      float high = clamp(q.y / max(0.25, q.y + max(deep, 0.0)), 0.0, 1.0) * smoothstep(0.0, 0.7, q.y);
      float turned = sunAzimuth - azimuth;
      vec2 toward = vec2(sin(turned) * 0.16, 0.13);
      float billow = clamp((bank(q, wide, seed) - bank(q + toward, wide, seed) - toward.y) * 2.6, -0.5, 0.5);
      vec3 mass = mix(uCloudShade * 0.42, uCloudShade * 1.25, smoothstep(0.0, 0.42, q.y));
      mass = mix(mass, uCloudLit, clamp(high * 0.75 + billow * 0.6, 0.0, 1.0) * smoothstep(0.12, 0.75, q.y));
      // Thin edges let some through, most of it near the sun or the moon.
      mass += uCloudLit * (1.0 - smoothstep(0.05, 0.5, deep)) * smoothstep(0.1, 0.4, q.y) * (0.1 + 0.9 * pow(s, 6.0));
      mass = mix(mass, airColor(d), far * 0.5);
      color = mix(color, mass, whole);
      cloudy = mix(cloudy, 1.0, whole);
      continue;
    }
    float t = heap(q, wide, seed);
    float base = smoothstep(-0.2, 0.06, q.y + (fbm(q * 3.0 + seed) - 0.5) * 0.3);
    float ragged = 0.12 + 0.2 * (1.0 - smoothstep(0.0, 0.5, q.y));
    float cover = min(1.0, smoothstep(0.0, ragged, t) * base * uShown.x);
    if (cover < 0.003) continue;
    const float E = 0.075;
    vec2 slope = vec2(heap(q + vec2(E, 0.0), wide, seed) - t, heap(q + vec2(0.0, E), wide, seed) - t) / E;
    vec3 n = normalize(vec3(-slope * 0.5, 1.0));
    // Sun in the heap's own frame: right, up, toward us.
    float turn = sunAzimuth - azimuth;
    vec3 l = normalize(vec3(sin(turn) * 0.9, uSunDir.y + 0.35, -cos(turn) * 0.7));
    float lit = smoothstep(-0.55, 0.9, dot(n, l));
    float thick = smoothstep(0.0, 0.42, t);
    // Undersides sit in the shade of what is above them.
    float under = smoothstep(-0.1, 0.62, q.y + slope.y * -0.02);
    float bright = lit * mix(0.45, 1.0, under);
    vec3 shade = mix(uCloudShade, uCloudShade * vec3(1.12, 0.96, 0.92) + uGlow * 0.06, under * 0.6);
    vec3 body = mix(shade, uCloudLit, bright);
    // Between the two, a blush. And thin edges let the light through.
    body += uGlow * 0.11 * smoothstep(0.1, 0.45, bright) * (1.0 - smoothstep(0.45, 0.9, bright));
    body += uCloudLit * (1.0 - thick) * 0.22 * (0.3 + pow(s, 3.0) * 1.6);
    body = mix(body, airColor(d), far * 0.5 + 0.06);
    color = mix(color, body, cover * mix(1.0, 0.92, far));
    cloudy = mix(cloudy, 1.0, cover * mix(1.0, 0.92, far));
  }
  if (uApart > 0.5) {
    gl_FragColor = vec4(min(color, vec3(60.0)), cloudy);
    return;
  }

  // Headlands beyond the water, each paler than the one in front.
  for (int i = 0; i < 3; i++) {
    float k = float(i);
    float scale = 2.2 + k * 2.1;
    float where = smoothstep(0.42, 0.62, noise(vec2(azimuth * 1.15 + k * 5.3 + 2.0, k * 3.0)));
    float rise = (0.062 - k * 0.019) * where * (0.5 + 0.75 * fbm(vec2(azimuth * scale * 2.6 + k * 9.0, k)));
    float edge = smoothstep(0.0012, -0.0012, elevation - rise + 0.004);
    float fold = fbm(vec2(azimuth * scale * 14.0 + elevation * 90.0, elevation * 70.0 + k * 4.0));
    vec3 land = mix(uLand, uLandLit, smoothstep(0.35, 0.65, fold) * (0.35 + 0.65 * sunSide));
    land = mix(land, airColor(d), clamp(0.8 - k * 0.17 + (1.0 - smoothstep(0.0, 0.02, elevation)) * 0.2, 0.0, 0.97));
    color = mix(color, land, edge * uShown.z);
  }
  // The rim melts into the haze everything else fades to.
  color = mix(airColor(d), color, smoothstep(-0.01, 0.045, d.y) * 0.75 + 0.25 * smoothstep(-0.02, 0.0, d.y));
  gl_FragColor = vec4(min(color, vec3(60.0)), 1.0);
}`;

/** Paints one place's sky, once, into a picture that is then the backdrop and what everything shiny reflects. */
export class SkyPainter {
  readonly target: THREE.WebGLRenderTarget;
  /** Clouds that move, if this place has them. */
  clouds: THREE.WebGLRenderTarget | null = null;
  private readonly material: THREE.ShaderMaterial;
  private readonly stage = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera();
  private readonly quad: THREE.Mesh;

  constructor(uniforms: Record<string, THREE.IUniform>) {
    this.target = new THREE.WebGLRenderTarget(SKY_WIDTH, HEIGHT, {
      type: THREE.UnsignedInt101111Type,
      format: THREE.RGBFormat,
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
    });
    this.material = new THREE.ShaderMaterial({
      name: 'film-sky-painter',
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { ...uniforms, uStrip: { value: new THREE.Vector2() }, uHeaps: { value: HEAPS.map((h) => new THREE.Vector4(...h)) }, uStormy: { value: 0 }, uApart: { value: 0 } },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  paint(renderer: THREE.WebGLRenderer, isCraft: boolean, isStormy: boolean): void {
    const { uniforms } = this.material;
    if ('CRAFT' in this.material.defines !== isCraft) {
      this.material.defines = isCraft ? { CRAFT: 1 } : {};
      this.material.needsUpdate = true;
    }
    const heaps = isStormy ? STORM : HEAPS;
    (uniforms['uHeaps']!.value as THREE.Vector4[]).forEach((heap, i) => heap.set(...(heaps[i] ?? NOTHING)));
    uniforms['uStormy']!.value = isStormy ? 1 : 0;
    const shown = uniforms['uShown']!.value as THREE.Vector3;
    const share = shown.x;
    this.clouds?.dispose();
    this.clouds = null;
    if (isStormy && !isCraft) {
      this.clouds = new THREE.WebGLRenderTarget(CLOUD_WIDTH, HEIGHT, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping });
      uniforms['uApart']!.value = 1;
      this.fill(renderer, this.clouds);
      uniforms['uApart']!.value = 0;
      shown.x = 0;
    }
    this.fill(renderer, this.target);
    shown.x = share;
  }

  private fill(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget): void {
    const before = renderer.getRenderTarget();
    const wasClearing = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    const strip = this.material.uniforms['uStrip']!.value as THREE.Vector2;
    const { texture } = target;
    for (let i = 0; i < STRIPS; i++) {
      strip.set(i / STRIPS, (i + 1) / STRIPS);
      // Smaller copies are only worth making once the whole picture is there.
      texture.generateMipmaps = target === this.target && i === STRIPS - 1;
      renderer.render(this.stage, this.camera);
      renderer.getContext().flush();
    }
    renderer.autoClear = wasClearing;
    renderer.setRenderTarget(before);
  }

  dispose(): void {
    this.clouds?.dispose();
    this.target.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}
