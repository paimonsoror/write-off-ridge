import * as THREE from 'three';
import { CRAFT_CLEAR, CRAFT_HEAP, CRAFT_LAND } from './craft-materials.ts';
import { AIR, SKY_MAP } from './film-glsl.ts';

export const SKY_WIDTH = 4096;
const HEIGHT = 1024;
const CLOUD_WIDTH = 3072;

/** Where the heaps of cloud stand: azimuth (0 = down the course, right positive), elevation of the base, half width, height. Radians. */
const HEAPS: readonly (readonly [number, number, number, number])[] = [
  // Drawn in this order: the far, low ones first.
  [0.06, 0.028, 0.2, 0.05], [0.62, 0.03, 0.3, 0.075], [-0.52, 0.03, 0.26, 0.055], [1.2, 0.03, 0.34, 0.08], [1.9, 0.03, 0.4, 0.085], [2.7, 0.028, 0.4, 0.07], [-1.3, 0.03, 0.4, 0.07], [-2.3, 0.03, 0.5, 0.08],
  [0.3, 0.075, 0.21, 0.12], [0.98, 0.09, 0.3, 0.19], [-0.24, 0.12, 0.13, 0.06], [1.72, 0.12, 0.36, 0.2], [2.5, 0.12, 0.4, 0.18], [-0.95, 0.16, 0.3, 0.15], [-1.9, 0.13, 0.42, 0.19], [3.0, 0.2, 0.3, 0.13],
  [0.55, 0.3, 0.16, 0.055], [-0.42, 0.34, 0.2, 0.07], [1.35, 0.4, 0.24, 0.09], [0.08, 0.46, 0.14, 0.045],
];

/** The same for a storm: long banks with a level base, few and big, with sky between. Where a night course hangs its moon there is a gap. */
const STORM: typeof HEAPS = [
  [0.12, 0.075, 0.44, 0.055], [-1.15, 0.085, 0.4, 0.06], [1.35, 0.09, 0.44, 0.065], [2.75, 0.1, 0.6, 0.09], [-2.6, 0.1, 0.5, 0.08], [2.05, 0.085, 0.36, 0.055],
  [-0.62, 0.18, 0.54, 0.13], [-2.1, 0.22, 0.75, 0.16], [0.98, 0.2, 0.52, 0.13], [1.95, 0.27, 0.72, 0.18], [3.05, 0.3, 0.5, 0.16],
  [-0.2, 0.46, 0.5, 0.15], [-1.45, 0.5, 0.6, 0.17], [1.15, 0.55, 0.6, 0.17],
];
/** Balls that make up a heap. */
const PUFFS = 18;
/** Cells of the noise before it repeats. */
const NOISE = 256;

const { clamp, lerp } = THREE.MathUtils;
const fract = (v: number): number => v - Math.floor(v);

/** One number between 0 and 1 for each point. */
function hash(x: number, y: number): number {
  const [a, b] = [fract(x * 0.1031), fract(y * 0.1031)];
  const mix = a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33);
  return fract((a + b + mix * 2) * (a + mix));
}

/** `hash` at every whole point. The chip blends between them by itself, which keeps the shaders short: Windows is slow to compile long ones. */
function noiseTexture(): THREE.DataTexture {
  const values = new Uint16Array(NOISE * NOISE);
  const middle = NOISE / 2;
  for (let y = -middle; y < middle; y++) {
    for (let x = -middle; x < middle; x++) values[((y + NOISE) % NOISE) * NOISE + ((x + NOISE) % NOISE)] = THREE.DataUtils.toHalfFloat(hash(x, y));
  }
  const texture = new THREE.DataTexture(values, NOISE, NOISE, THREE.RedFormat, THREE.HalfFloatType);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
uniform vec4 uRect;
void main() {
  vUv = mix(uRect.xy, uRect.zw, position.xy * 0.5 + 0.5);
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`;
const PARS = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uNoise;
uniform vec3 uZenith, uMiddle, uLow, uGlow, uCloudLit, uCloudShade, uLand, uLandLit;
/** How much there is of clouds, cirrus and headlands. */
uniform vec3 uShown;
${SKY_MAP}
${AIR}
float noise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return textureLod(uNoise, (i + f + 0.5) / ${NOISE}.0, 0.0).r;
}
const mat2 TURN = mat2(1.6, 1.2, -1.2, 1.6);
float fbm(vec2 p) {
  float s = 0.5 * noise(p);
  p = TURN * p + 7.3; s += 0.25 * noise(p);
  p = TURN * p + 7.3; s += 0.125 * noise(p);
  p = TURN * p + 7.3; s += 0.0625 * noise(p);
  p = TURN * p + 7.3; s += 0.03125 * noise(p);
  p = TURN * p + 7.3; return s + 0.015625 * noise(p);
}
/** At the rim everything melts into the haze that the ground fades to. */
float clearOfHaze(vec3 d) { return smoothstep(-0.01, 0.045, d.y) * 0.75 + 0.25 * smoothstep(-0.02, 0.0, d.y); }
`;

/** Deep overhead, milky at the rim, warm round the sun, with torn cloud very high up. */
const CLEAR = /* glsl */ `
void main() {
  vec3 d = skyRay(vUv);
  float up = max(d.y, 0.0);
  float azimuth = atan(d.x, -d.z);
  float s = max(dot(d, uSunDir), 0.0);
  float sunSide = 0.5 + 0.5 * cos(azimuth - atan(uSunDir.x, -uSunDir.z));
  vec3 color = mix(uMiddle, uZenith, smoothstep(0.08, 0.75, up));
  color = mix(mix(uLow, airColor(normalize(vec3(d.x, 0.02, d.z))), 0.55), color, smoothstep(-0.02, 0.26, up));
  color += uGlow * (pow(s, 5.0) * 0.16 + pow(s, 24.0) * 0.3 + pow(s, 220.0) * 0.8);
  color += uGlow * 0.16 * pow(sunSide, 3.0) * exp(-up * 7.0);
  vec2 high = d.xz / (up + 0.12);
  float streak = fbm(vec2(high.x * 0.9 + high.y * 0.5, high.y * 3.2 - high.x) + fbm(high * 1.7) * 1.4);
  float veil = smoothstep(0.5, 0.86, streak) * smoothstep(0.1, 0.4, up) * uShown.y;
  color = mix(color, uCloudLit * mix(vec3(0.72, 0.78, 0.95), vec3(1.0), sunSide), veil * 0.5);
  color = mix(airColor(d), color, clearOfHaze(d));
  gl_FragColor = vec4(min(color, vec3(60.0)), 1.0);
}`;

/** What every kind of heap starts with. uHeap: azimuth, height of the base, half the width in heights of the heap, that height. */
const HEAP_PARS = /* glsl */ `
uniform vec4 uHeap;
uniform float uSeed;
/** Place, size and how far each ball stands out. */
uniform vec4 uPuffs[${PUFFS}];
/** Swelling of the heap at q, in heights of the heap: x along, y up from its base. */
float heap(vec2 q) {
  q += (vec2(fbm(q * 2.3 + uSeed), fbm(q * 2.3 + uSeed + 31.0)) - 0.5) * 0.34;
  float top = -1.0;
  for (int i = 0; i < ${PUFFS}; i++) {
    vec4 puff = uPuffs[i];
    vec2 d = q - puff.xy;
    float h = puff.z * puff.z - dot(d, d);
    float z = h > 0.0 ? sqrt(h) + puff.w : puff.z - 0.22 - length(d);
    float m = clamp(0.5 + 0.5 * (top - z) / 0.09, 0.0, 1.0);
    top = mix(z, top, m) + 0.09 * m * (1.0 - m);
  }
  return top + (fbm(q * 3.1 + uSeed) - 0.5) * 0.34 + (fbm(q * 10.0) - 0.5) * 0.07;
}
vec2 inHeap(float azimuth, float elevation) {
  float away = mod(azimuth - uHeap.x + 9.42477796, 6.2831853) - 3.14159265;
  return vec2(away * cos(elevation), elevation - uHeap.y) / uHeap.w;
}
`;

const HEAP = /* glsl */ `
${HEAP_PARS}
/** \`heap\` at three points at once. Calling it three times takes Windows three times as long to compile, more than a second in Firefox. */
vec3 heaps(vec3 x, vec3 y) {
  vec3 rough;
  for (int k = 0; k < 3; k++) {
    vec2 q = vec2(x[k], y[k]);
    q += (vec2(fbm(q * 2.3 + uSeed), fbm(q * 2.3 + uSeed + 31.0)) - 0.5) * 0.34;
    x[k] = q.x;
    y[k] = q.y;
    rough[k] = (fbm(q * 3.1 + uSeed) - 0.5) * 0.34 + (fbm(q * 10.0) - 0.5) * 0.07;
  }
  vec3 top = vec3(-1.0);
  for (int i = 0; i < ${PUFFS}; i++) {
    vec4 puff = uPuffs[i];
    vec3 dx = x - puff.x, dy = y - puff.y;
    vec3 away = dx * dx + dy * dy;
    vec3 h = puff.z * puff.z - away;
    vec3 z = mix(puff.z - 0.22 - sqrt(away), sqrt(max(h, 0.0)) + puff.w, vec3(greaterThan(h, vec3(0.0))));
    vec3 m = clamp(0.5 + 0.5 * (top - z) / 0.09, 0.0, 1.0);
    top = mix(z, top, m) + 0.09 * m * (1.0 - m);
  }
  return top + rough;
}
void main() {
  vec3 d = skyRay(vUv);
  float azimuth = atan(d.x, -d.z);
  float elevation = asin(clamp(d.y, -1.0, 1.0));
  vec2 q = inHeap(azimuth, elevation);
  gl_FragColor = vec4(0.0);
  if (abs(q.x) > uHeap.z + 0.9) return;
  const float E = 0.075;
  vec3 around = heaps(q.x + vec3(0.0, E, 0.0), q.y + vec3(0.0, 0.0, E));
  float t = around.x;
  float base = smoothstep(-0.2, 0.06, q.y + (fbm(q * 3.0 + uSeed) - 0.5) * 0.3);
  float ragged = 0.12 + 0.2 * (1.0 - smoothstep(0.0, 0.5, q.y));
  float cover = min(1.0, smoothstep(0.0, ragged, t) * base * uShown.x);
  if (cover < 0.003) return;
  vec2 slope = (around.yz - t) / E;
  // A crisp edge still takes two or three texels, or it would show them.
  cover *= smoothstep(0.0, length(slope) * 0.0045 / uHeap.w, t);
  vec3 n = normalize(vec3(-slope * 0.5, 1.0));
  // Sun in the heap's own frame: right, up, toward us.
  float turn = atan(uSunDir.x, -uSunDir.z) - azimuth;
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
  body += uCloudLit * (1.0 - thick) * 0.22 * (0.3 + pow(max(dot(d, uSunDir), 0.0), 3.0) * 1.6);
  float far = 1.0 - smoothstep(0.02, 0.3, uHeap.y);
  body = mix(body, airColor(d), far * 0.5 + 0.06);
  body = mix(airColor(d), body, clearOfHaze(d));
  cover *= mix(1.0, 0.92, far);
  gl_FragColor = vec4(min(body, vec3(60.0)) * cover, cover);
}`;

const STORM_BANK = /* glsl */ `
${HEAP_PARS}
/** How deep q lies inside a storm's bank. Level underneath, softly heaped on top, thin at both ends. */
float bank(vec2 q) {
  float end = 1.0 - pow(min(1.0, abs(q.x / uHeap.z + 0.12)), 2.4);
  float crest = end * (0.34 + 1.05 * fbm(vec2(q.x * 0.85 + uSeed, uSeed * 1.7)));
  return crest - q.y + (fbm(q * vec2(1.7, 2.3) + uSeed) - 0.5) * 0.5 * end;
}
void main() {
  vec3 d = skyRay(vUv);
  float azimuth = atan(d.x, -d.z);
  float elevation = asin(clamp(d.y, -1.0, 1.0));
  vec2 q = inHeap(azimuth, elevation);
  gl_FragColor = vec4(0.0);
  if (abs(q.x) > uHeap.z + 0.9) return;
  float deep = bank(q);
  float level = q.y + (fbm(vec2(q.x * 0.9, uSeed)) - 0.5) * 0.12 + (fbm(q * vec2(2.6, 4.0) + uSeed) - 0.5) * 0.1;
  float cover = smoothstep(0.0, 0.34, deep) * smoothstep(-0.03, 0.1, level) * min(1.0, uShown.x);
  if (cover < 0.003) return;
  // Darkest underneath. What light there is comes in over the top, and rounds the billows a little.
  float high = clamp(q.y / max(0.25, q.y + max(deep, 0.0)), 0.0, 1.0) * smoothstep(0.0, 0.7, q.y);
  vec2 toward = vec2(sin(atan(uSunDir.x, -uSunDir.z) - azimuth) * 0.16, 0.13);
  float billow = clamp((deep - bank(q + toward) - toward.y) * 2.6, -0.5, 0.5);
  vec3 mass = mix(uCloudShade * 0.42, uCloudShade * 1.25, smoothstep(0.0, 0.42, q.y));
  mass = mix(mass, uCloudLit, clamp(high * 0.75 + billow * 0.6, 0.0, 1.0) * smoothstep(0.12, 0.75, q.y));
  // Thin edges let some through, most of it near the sun or the moon.
  mass += uCloudLit * (1.0 - smoothstep(0.05, 0.5, deep)) * smoothstep(0.1, 0.4, q.y) * (0.1 + 0.9 * pow(max(dot(d, uSunDir), 0.0), 6.0));
  mass = mix(mass, airColor(d), (1.0 - smoothstep(0.02, 0.3, uHeap.y)) * 0.5);
  gl_FragColor = vec4(mass * cover, cover);
}`;

/** Headlands beyond the water, each paler than the one in front. */
const LAND = /* glsl */ `
void main() {
  vec3 d = skyRay(vUv);
  float azimuth = atan(d.x, -d.z);
  float elevation = asin(clamp(d.y, -1.0, 1.0));
  float sunSide = 0.5 + 0.5 * cos(azimuth - atan(uSunDir.x, -uSunDir.z));
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 3; i++) {
    float k = float(i);
    float scale = 2.2 + k * 2.1;
    float where = smoothstep(0.42, 0.62, noise(vec2(azimuth * 1.15 + k * 5.3 + 2.0, k * 3.0)));
    float rise = (0.062 - k * 0.019) * where * (0.5 + 0.75 * fbm(vec2(azimuth * scale * 2.6 + k * 9.0, k)));
    float edge = smoothstep(0.0012, -0.0012, elevation - rise + 0.004) * uShown.z;
    float fold = fbm(vec2(azimuth * scale * 14.0 + elevation * 90.0, elevation * 70.0 + k * 4.0));
    vec3 land = mix(uLand, uLandLit, smoothstep(0.35, 0.65, fold) * (0.35 + 0.65 * sunSide));
    land = mix(land, airColor(d), clamp(0.8 - k * 0.17 + (1.0 - smoothstep(0.0, 0.02, elevation)) * 0.2, 0.0, 0.97));
    sum = mix(sum, vec4(land, 1.0), edge);
  }
  sum.rgb = mix(airColor(d) * sum.a, sum.rgb, clearOfHaze(d));
  gl_FragColor = sum;
}`;

/** The picture is laid down in parts, back to front. Each is a small program of its own. */
const PARTS = {
  clear: CLEAR, heap: HEAP, storm: STORM_BANK, land: LAND,
  'craft-clear': CRAFT_CLEAR, 'craft-heap': `${HEAP_PARS}${CRAFT_HEAP}`, 'craft-land': CRAFT_LAND,
} as const;
type Part = keyof typeof PARTS;
const LAYERS: Record<'film' | 'storm' | 'craft', readonly Part[]> = { film: ['clear', 'heap', 'land'], storm: ['clear', 'storm', 'land'], craft: ['craft-clear', 'craft-heap', 'craft-land'] };

const heightOf = (elevation: number): number => Math.sqrt(clamp(Math.sin(elevation) * 0.98 + 0.02, 0, 1));

/** Paints one place's sky, once, into a picture that is then the backdrop and what everything shiny reflects. */
export class SkyPainter {
  readonly target: THREE.WebGLRenderTarget;
  /** Clouds that move, if this place has them. */
  clouds: THREE.WebGLRenderTarget | null = null;
  private readonly parts = new Map<Part, THREE.ShaderMaterial>();
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly rect = new THREE.Vector4();
  private readonly heap = new THREE.Vector4();
  private readonly puffs = Array.from({ length: PUFFS }, () => new THREE.Vector4());
  private readonly noise = noiseTexture();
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
    this.uniforms = { ...uniforms, uNoise: { value: this.noise }, uRect: { value: this.rect }, uHeap: { value: this.heap }, uPuffs: { value: this.puffs }, uSeed: { value: 0 }, uHung: { value: 0 } };
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  private part(name: Part): THREE.ShaderMaterial {
    let material = this.parts.get(name);
    if (!material) {
      material = new THREE.ShaderMaterial({
        name: `film-sky-${name}`,
        vertexShader: VERTEX,
        fragmentShader: PARS + PARTS[name],
        uniforms: this.uniforms,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        transparent: true,
        // Every part has its own cover multiplied in, so that clouds can be kept in a picture apart.
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.OneFactor,
        blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      });
      this.parts.set(name, material);
    }
    return material;
  }

  /** Have the shaders built in the background, so that nobody waits for them when it is time to paint. */
  compile(renderer: THREE.WebGLRenderer, kind: keyof typeof LAYERS): void {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    for (const name of LAYERS[kind]) {
      if (this.parts.has(name)) continue;
      this.quad.material = this.part(name);
      renderer.compile(this.stage, this.camera);
    }
    renderer.setRenderTarget(before);
  }

  paint(renderer: THREE.WebGLRenderer, isCraft: boolean, isStormy: boolean): void {
    this.clouds?.dispose();
    this.clouds = isStormy && !isCraft ? new THREE.WebGLRenderTarget(CLOUD_WIDTH, HEIGHT, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping }) : null;
    const [clear, heap, land] = LAYERS[isCraft ? 'craft' : isStormy ? 'storm' : 'film'] as [Part, Part, Part];
    const before = renderer.getRenderTarget();
    const wasClearing = renderer.autoClear;
    renderer.autoClear = false;
    const { texture } = this.target;
    // Smaller copies are only worth making once the whole picture is there.
    texture.generateMipmaps = false;
    renderer.setRenderTarget(this.target);
    this.lay(renderer, clear, 0, 0, 1, 1);
    if (this.clouds) renderer.setRenderTarget(this.clouds);
    (isStormy ? STORM : HEAPS).forEach((place, i) => this.layHeap(renderer, heap, place, i, isCraft));
    renderer.setRenderTarget(this.target);
    texture.generateMipmaps = true;
    this.lay(renderer, land, 0, 0, 1, heightOf(0.14));
    renderer.autoClear = wasClearing;
    renderer.setRenderTarget(before);
  }

  private layHeap(renderer: THREE.WebGLRenderer, part: Part, [azimuth, base, half, height]: (typeof HEAPS)[number], i: number, isCraft: boolean): void {
    // Cut from wadding they come out smaller, and the higher ones hang from the ceiling.
    const tall = isCraft ? height * 0.92 : height;
    const wide = (half / tall) * (isCraft ? 0.72 : 1);
    const foot = isCraft ? base + 0.02 : base;
    const isHung = isCraft && i > 7;
    this.heap.set(azimuth, foot, wide, tall);
    this.uniforms['uHung']!.value = isHung ? 1 : 0;
    this.shape(i * 5.7 + 1, wide);
    const [low, high] = [heightOf(foot - 0.6 * tall), isHung ? 1 : heightOf(foot + 1.9 * tall)];
    if (isHung) return this.lay(renderer, part, 0, low, 1, high);
    const middle = azimuth / (2 * Math.PI) + 0.5;
    const reach = ((wide + 0.9) * tall) / Math.cos(Math.min(1.4, foot + 1.9 * tall)) / (2 * Math.PI);
    if (reach >= 0.5) return this.lay(renderer, part, 0, low, 1, high);
    this.lay(renderer, part, middle - reach, low, middle + reach, high);
    // What sticks out over one side comes back in on the other.
    if (middle - reach < 0) this.lay(renderer, part, middle - reach + 1, low, middle + reach + 1, high);
    if (middle + reach > 1) this.lay(renderer, part, middle - reach - 1, low, middle + reach - 1, high);
  }

  /** Where the balls of a heap are. */
  private shape(seed: number, wide: number): void {
    this.uniforms['uSeed']!.value = seed;
    const peak = hash(seed, 3) * 0.9 - 0.45;
    this.puffs.forEach((puff, k) => {
      const x = hash(seed, k + 11) * 2 - 1;
      const rise = Math.max(0.1, 1 - (Math.abs(x - peak) / 1.25) ** 1.35);
      puff.set(x * wide * 0.86, (hash(seed, k + 71) * 0.78 + 0.06) * rise, lerp(0.2, 0.44, hash(seed, k + 41)) * (0.55 + 0.6 * rise), (hash(seed, k + 97) - 0.6) * 0.22);
    });
  }

  private lay(renderer: THREE.WebGLRenderer, part: Part, x0: number, y0: number, x1: number, y1: number): void {
    this.rect.set(x0, y0, x1, y1);
    this.quad.material = this.part(part);
    renderer.render(this.stage, this.camera);
  }

  dispose(): void {
    this.clouds?.dispose();
    this.target.dispose();
    this.noise.dispose();
    for (const material of this.parts.values()) material.dispose();
    this.quad.geometry.dispose();
  }
}
