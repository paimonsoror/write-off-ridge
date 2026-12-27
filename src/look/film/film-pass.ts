import * as THREE from 'three';
import { SMOKE_FRAGMENT, SMOKE_VERTEX } from './film-backdrop.ts';
import type { FilmKind, Mood } from './moods.ts';

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/** Distance along the view axis from a depth sample. uLens: 1 / far, 1 / near - 1 / far. */
const DISTANCE = 'float distanceAt(float d) { return 1.0 / (uLens.x + (1.0 - d) * uLens.y); }';

/** Darkening where things meet, at half size: four looks around each point for something standing in front of its plane. */
const CONTACT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform vec3 uLens;
/** One over the lens's scale, across and up, and how far it is shifted aside. */
uniform vec4 uView;
uniform float uReach;
${DISTANCE}
vec3 at(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0 + uView.zw) * uView.xy * z, -z); }
void main() {
  float d = texture2D(tDepth, vUv).x;
  float z = distanceAt(d);
  // The far half of the picture has nothing to gain.
  if (z > 60.0) { gl_FragColor = vec4(1.0); return; }
  vec3 p = at(vUv, z);
  vec2 t = uTexel;
  float l = distanceAt(texture2D(tDepth, vUv - vec2(t.x, 0.0)).x), r = distanceAt(texture2D(tDepth, vUv + vec2(t.x, 0.0)).x);
  float b = distanceAt(texture2D(tDepth, vUv - vec2(0.0, t.y)).x), a = distanceAt(texture2D(tDepth, vUv + vec2(0.0, t.y)).x);
  vec3 dx = abs(l - z) < abs(r - z) ? p - at(vUv - vec2(t.x, 0.0), l) : at(vUv + vec2(t.x, 0.0), r) - p;
  vec3 dy = abs(b - z) < abs(a - z) ? p - at(vUv - vec2(0.0, t.y), b) : at(vUv + vec2(0.0, t.y), a) - p;
  vec3 n = normalize(cross(dx, dy));
  float reach = uReach * (1.0 + z * 0.045);
  vec2 radius = min(0.5 * reach / (z * uView.xy), vec2(0.12));
  // Nine turns in a three by three tile, which the blur that follows averages exactly.
  vec2 tile = mod(floor(gl_FragCoord.xy), 3.0);
  float turn = mod(tile.x * 4.0 + tile.y * 3.0, 9.0) * 0.1163552;
  float dark = 0.0;
  for (int i = 0; i < 4; i++) {
    float k = (float(i) + 0.6) / 4.0;
    float angle = turn + float(i) * 2.3999632;
    vec2 uv = vUv + vec2(cos(angle), sin(angle)) * radius * k;
    float zz = distanceAt(texture2D(tDepth, uv).x);
    vec3 v = at(uv, zz) - p;
    float dd = dot(v, v);
    float up = dot(v, n) - 0.012 * z * 0.12 - 0.015;
    dark += max(0.0, up) / (dd + 0.02 * reach) * smoothstep(reach * reach * 2.2, reach * reach * 0.4, dd) * reach;
  }
  float open = clamp(1.0 - dark * 0.84, 0.0, 1.0);
  open = mix(open, 1.0, smoothstep(35.0, 60.0, z));
  float pack = clamp(z / 90.0, 0.0, 1.0) * 255.0;
  gl_FragColor = vec4(open, floor(pack) / 255.0, fract(pack), 1.0);
}`;

/** Averages out the grain of the pass above without leaking across edges. */
const CONTACT_BLUR = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tContact;
uniform vec2 uTexel;
float depthOf(vec4 c) { return c.g + c.b / 255.0; }
void main() {
  vec4 here = texture2D(tContact, vUv);
  float z = depthOf(here);
  float sum = here.r, weight = 1.0;
  for (int i = 0; i < 8; i++) {
    float k = float(i < 4 ? i : i + 1);
    vec2 o = vec2(mod(k, 3.0), floor(k / 3.0)) - 1.0;
    vec4 c = texture2D(tContact, vUv + o * uTexel);
    float w = max(0.0, 1.0 - abs(depthOf(c) - z) * 20.0 / (z + 0.02));
    sum += c.r * w;
    weight += w;
  }
  gl_FragColor = vec4(sum / weight, here.gb, 1.0);
}`;

/** Halves the picture. The first step keeps single hot pixels from flashing. */
const SHRINK = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tFrom;
uniform sampler2D tSmoke;
uniform vec2 uTexel;
uniform float uFirst;
uniform float uSmoky;
vec3 take(vec2 o) {
  vec3 c = texture2D(tFrom, vUv + o * uTexel).rgb;
  if (uFirst > 0.5) {
    if (uSmoky > 0.0) {
      vec4 s = texture2D(tSmoke, vUv + o * uTexel);
      c = c * (1.0 - s.a) + s.rgb;
    }
    // One broken pixel would spread over the whole picture from here.
    if (!(dot(c, vec3(1.0)) < 1e4)) c = vec3(0.0);
    c /= 1.0 + max(c.r, max(c.g, c.b)) * 0.12;
  }
  return c;
}
void main() {
  vec3 c = take(vec2(-1.0, -1.0)) + take(vec2(1.0, -1.0)) + take(vec2(-1.0, 1.0)) + take(vec2(1.0, 1.0));
  gl_FragColor = vec4(c * 0.25, 1.0);
}`;

/** Doubles it again, soft-edged, on top of the next size down. */
const SPREAD = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tFrom;
uniform vec2 uTexel;
uniform float uShare;
void main() {
  vec3 c = texture2D(tFrom, vUv + vec2(-1.0, 0.0) * uTexel).rgb + texture2D(tFrom, vUv + vec2(1.0, 0.0) * uTexel).rgb
    + texture2D(tFrom, vUv + vec2(0.0, -1.0) * uTexel).rgb + texture2D(tFrom, vUv + vec2(0.0, 1.0) * uTexel).rgb;
  c = c * 0.125 + (texture2D(tFrom, vUv + vec2(-0.7) * uTexel).rgb + texture2D(tFrom, vUv + vec2(0.7) * uTexel).rgb
    + texture2D(tFrom, vUv + vec2(0.7, -0.7) * uTexel).rgb + texture2D(tFrom, vUv + vec2(-0.7, 0.7) * uTexel).rgb) * 0.125;
  gl_FragColor = vec4(c, uShare);
}`;

/** What lies out of focus, kept apart from what is sharp so that nothing sharp bleeds into it. */
const DEFOCUS = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tFrom;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform vec3 uLens;
uniform vec4 uFocus;
uniform float uFirst;
${DISTANCE}
float blurAt(vec2 uv) {
  float z = distanceAt(texture2D(tDepth, uv).x);
  return max(smoothstep(uFocus.y, uFocus.y + uFocus.z, z), smoothstep(uFocus.x, uFocus.x * 0.45, z) * uFocus.w);
}
void main() {
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 12; i++) {
    float k = sqrt((float(i) + 0.5) / 12.0);
    float a = float(i) * 2.3999632;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * k * uTexel * (uFirst > 0.5 ? 1.6 : 2.6);
    vec4 c = texture2D(tFrom, uv);
    if (!(dot(c.rgb, vec3(1.0)) < 1e4)) c = vec4(0.0);
    if (uFirst > 0.5) { float w = blurAt(uv) + 0.0008; c = vec4(c.rgb * w, w); }
    sum += c;
  }
  gl_FragColor = sum / 12.0;
}`;

/** Puts the picture together, then prints it: contact shade, smoke, focus, glow, film curve, grade. */
const DEVELOP = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform sampler2D tContact;
uniform sampler2D tSmoke;
uniform sampler2D tGlow;
uniform sampler2D tDefocus;
uniform vec3 uLens;
uniform vec4 uFocus;
uniform float uFocusing;
uniform float uSmoky;
uniform float uTouching;
uniform float uLast;
uniform float uGlow;
uniform float uExposure;
uniform vec3 uLift;
uniform vec3 uGain;
uniform float uSaturation;
uniform float uVignette;
uniform vec3 uShadeTint;
${DISTANCE}
/** A film curve: toe, straight middle, long shoulder, colours paling as they burn out. */
vec3 filmCurve(vec3 c) {
  c = mat3(0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.432951) + 0.238081);
  return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0.0, 1.0);
}
void main() {
  vec3 c = texture2D(tColor, vUv).rgb;
  if (!(dot(c, vec3(1.0)) < 1e4)) c = vec3(0.0);
  // Shade in a crease keeps some of its colour.
  if (uTouching > 0.0) c *= mix(uShadeTint, vec3(1.0), texture2D(tContact, vUv).r);
  if (uSmoky > 0.0) {
    vec4 smoke = texture2D(tSmoke, vUv);
    c = c * (1.0 - smoke.a) + smoke.rgb;
  }
  if (uFocusing > 0.0) {
    float z = distanceAt(texture2D(tDepth, vUv).x);
    float far = max(smoothstep(uFocus.y, uFocus.y + uFocus.z, z), smoothstep(uFocus.x, uFocus.x * 0.45, z) * uFocus.w) * uFocusing;
    vec4 soft = texture2D(tDefocus, vUv);
    c = mix(c, soft.rgb / max(soft.a, 1e-4), smoothstep(0.0, 0.55, far) * step(0.002, soft.a));
  }
  if (uGlow > 0.0) c = mix(c, texture2D(tGlow, vUv).rgb, uGlow);
  vec2 off = vUv - 0.5;
  c *= uExposure * 1.8 * (1.0 - uVignette * smoothstep(0.12, 0.62, dot(off, off) * 1.35));
  c = filmCurve(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSaturation);
  c = c * uGain + uLift * (1.0 - l);
  c = clamp(c, 0.0, 1.0);
  // To screen colour, by square roots instead of a power.
  vec3 r = sqrt(c), r2 = sqrt(r), r3 = sqrt(r2);
  c = max(vec3(0.0), 0.662002687 * r + 0.68412206 * r2 - 0.323583601 * r3 - 0.022541147 * c);
  // The smoothing pass that follows reads brightness from alpha. Straight to the screen, alpha must be 1.
  gl_FragColor = vec4(c, uLast > 0.0 ? 1.0 : dot(c, vec3(0.299, 0.587, 0.114)));
}`;

type Uniforms = Record<string, THREE.IUniform>;

/** Linear light with room above white, and depth that later passes can read. */
function sceneTarget(width: number, height: number, samples: number): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(width, height, {
    type: THREE.UnsignedInt101111Type,
    format: THREE.RGBFormat,
    depthTexture: new THREE.DepthTexture(width, height, THREE.UnsignedIntType),
    stencilBuffer: false,
    samples,
  });
}

const GLOW_SIZES = 5;

/** Draws the scene in linear light, adds what a lens and film would, and smooths the stair-steps last. */
export class FilmPass {
  /** For driving: one look per pixel, smoothed afterwards. */
  private readonly quick: THREE.WebGLRenderTarget;
  /** For anything parked: several looks per pixel, so that hairline panel gaps stay whole. Made when first needed. */
  private fine: THREE.WebGLRenderTarget | null = null;
  private main: THREE.WebGLRenderTarget;
  private edges = 2;
  private readonly tDepth: THREE.IUniform;
  private readonly developed: THREE.WebGLRenderTarget;
  private readonly contact: THREE.WebGLRenderTarget;
  private readonly contactSoft: THREE.WebGLRenderTarget;
  private readonly smokeTarget: THREE.WebGLRenderTarget;
  private readonly glow: THREE.WebGLRenderTarget[] = [];
  private readonly defocus: THREE.WebGLRenderTarget[] = [];
  private readonly shared: Record<'uLens' | 'uView' | 'uFocus', THREE.IUniform>;
  private readonly materials: Record<'contact' | 'blur' | 'shrink' | 'spread' | 'defocus' | 'develop', THREE.ShaderMaterial>;
  private readonly quad: THREE.Mesh;
  private readonly stage = new THREE.Scene();
  private readonly flat = new THREE.OrthographicCamera();
  private readonly smokeStage = new THREE.Scene();
  private readonly puffs: THREE.Mesh[] = [];
  readonly smokeMaterial: THREE.ShaderMaterial;
  private readonly smooth: THREE.ShaderMaterial;
  /** 0 keeps everything sharp; 1 softens whatever lies outside the range in `focus`. */
  focusing = 0;
  /** Metres: softer nearer than x, softer beyond y and fully soft z further on. w: how soft the near side gets. */
  readonly focus = new THREE.Vector4(5, 11, 16, 0.8);
  /** Nothing is moving, so there is time for finer edges. */
  isStill = false;
  private readonly clearColor = new THREE.Color();
  private hasContact = true;
  private hasGlow = true;
  private glowShare = 0.07;

  constructor(uniforms: Uniforms, smooth: THREE.ShaderMaterial) {
    this.smooth = smooth;
    const light = { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat, depthBuffer: false } as const;
    this.main = this.quick = sceneTarget(1, 1, 0);
    this.developed = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    this.contact = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });
    this.contactSoft = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, format: THREE.RedFormat });
    this.smokeTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    for (let i = 0; i < GLOW_SIZES; i++) this.glow.push(new THREE.WebGLRenderTarget(1, 1, light));
    for (let i = 0; i < 2; i++) this.defocus.push(new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }));
    this.shared = { uLens: { value: new THREE.Vector3() }, uView: { value: new THREE.Vector4() }, uFocus: { value: this.focus } };
    const make = (name: string, fragmentShader: string, own: Uniforms, blending: THREE.Blending = THREE.NoBlending): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({ name: `film-${name}`, vertexShader: VERTEX, fragmentShader, uniforms: { ...this.shared, ...own }, depthTest: false, depthWrite: false, toneMapped: false, blending, transparent: blending !== THREE.NoBlending });
    const texel = (): THREE.IUniform => ({ value: new THREE.Vector2() });
    const tDepth = (this.tDepth = { value: this.main.depthTexture });
    this.materials = {
      contact: make('contact', CONTACT, { tDepth, uTexel: texel(), uReach: { value: 0.75 } }),
      blur: make('contact-blur', CONTACT_BLUR, { tContact: { value: this.contact.texture }, uTexel: texel() }),
      shrink: make('shrink', SHRINK, { tFrom: { value: null }, tSmoke: { value: this.smokeTarget.texture }, uTexel: texel(), uFirst: { value: 1 }, uSmoky: { value: 0 } }),
      spread: make('spread', SPREAD, { tFrom: { value: null }, uTexel: texel(), uShare: { value: 0.5 } }, THREE.NormalBlending),
      defocus: make('defocus', DEFOCUS, { tFrom: { value: null }, tDepth, uTexel: texel(), uFirst: { value: 1 } }),
      develop: make('develop', DEVELOP, {
        tColor: { value: this.main.texture }, tDepth, tContact: { value: this.contactSoft.texture }, tSmoke: { value: this.smokeTarget.texture }, tGlow: { value: this.glow[0]!.texture }, tDefocus: { value: this.defocus[0]!.texture },
        uFocusing: { value: 0 }, uSmoky: { value: 0 }, uTouching: { value: 1 }, uLast: { value: 0 }, uGlow: { value: 0.07 }, uExposure: { value: 1 }, uLift: { value: new THREE.Vector3() }, uGain: { value: new THREE.Vector3(1, 1, 1) }, uSaturation: { value: 1 }, uVignette: { value: 0.2 }, uShadeTint: { value: new THREE.Color(0.1, 0.07, 0.09) },
      }),
    };
    this.smokeMaterial = new THREE.ShaderMaterial({
      name: 'film-smoke',
      vertexShader: SMOKE_VERTEX,
      fragmentShader: SMOKE_FRAGMENT,
      uniforms: { ...uniforms, ...this.shared, tDepth, uHalfTexel: texel(), uSunView: { value: new THREE.Vector3() }, uUpView: { value: new THREE.Vector3() }, uBlazeView: { value: new THREE.Vector4(0, 0, 0, 1) }, uNear: { value: new THREE.Vector2(1.2, 4.5) }, uPuffy: { value: 0 }, uTime: { value: 0 } },
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(triangle, this.materials.develop);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  private dropFine(): void {
    this.fine?.depthTexture?.dispose();
    this.fine?.dispose();
    this.fine = null;
  }

  /** Take the slow, fine way to draw edges while nothing moves. */
  private choose(isStill: boolean): void {
    const { width, height } = this.quick;
    if (isStill && this.edges > 0) this.main = this.fine ??= sceneTarget(width, height, this.edges);
    else this.main = this.quick;
    this.tDepth.value = this.main.depthTexture;
    this.materials.develop.uniforms['tColor']!.value = this.main.texture;
  }

  setSize(width: number, height: number): void {
    if (this.quick.width === width && this.quick.height === height) return;
    this.quick.setSize(width, height);
    this.fine?.setSize(width, height);
    this.developed.setSize(width, height);
    const half = [Math.ceil(width / 2), Math.ceil(height / 2)] as const;
    for (const target of [this.contact, this.contactSoft, this.smokeTarget]) target.setSize(...half);
    this.glow.forEach((target, i) => target.setSize(Math.max(1, width >> (i + 2)), Math.max(1, height >> (i + 2))));
    for (const target of this.defocus) target.setSize(Math.ceil(width / 4), Math.ceil(height / 4));
    const texelOf = (m: THREE.ShaderMaterial, name: string, w: number, h: number): void => void (m.uniforms[name]!.value as THREE.Vector2).set(1 / w, 1 / h);
    texelOf(this.materials.contact, 'uTexel', ...half);
    texelOf(this.materials.blur, 'uTexel', ...half);
    texelOf(this.materials.defocus, 'uTexel', width / 4, height / 4);
    texelOf(this.smokeMaterial, 'uHalfTexel', ...half);
  }

  /** Switch the costly parts on or off. */
  setExtras(edges: number, hasContact: boolean, hasGlow: boolean): void {
    this.edges = edges;
    if (this.fine && this.fine.samples !== edges) this.dropFine();
    this.hasContact = hasContact;
    this.hasGlow = hasGlow;
  }

  setMood(mood: Mood, kind: FilmKind): void {
    const u = this.materials.develop.uniforms;
    this.glowShare = mood.glow;
    u['uExposure']!.value = mood.exposure;
    (u['uLift']!.value as THREE.Vector3).set(...mood.lift);
    (u['uGain']!.value as THREE.Vector3).set(...mood.gain);
    u['uSaturation']!.value = mood.saturation;
    u['uVignette']!.value = mood.vignette;
    this.smokeMaterial.uniforms['uPuffy']!.value = kind === 'tabletop' ? 1 : 0;
  }

  /** Smoke and flame are drawn by stand-ins that share the pool's buffers. */
  showSmoke(pools: readonly THREE.Mesh[]): void {
    pools.forEach((pool, i) => {
      let puff = this.puffs[i];
      if (!puff) {
        puff = new THREE.Mesh(pool.geometry, this.smokeMaterial);
        puff.frustumCulled = false;
        puff.matrixAutoUpdate = false;
        this.puffs.push(puff);
        this.smokeStage.add(puff);
      }
      puff.geometry = pool.geometry;
      puff.matrix.copy(pool.matrixWorld);
      puff.visible = pool.visible;
    });
    for (let i = pools.length; i < this.puffs.length; i++) this.puffs[i]!.visible = false;
  }

  private draw(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(this.stage, this.flat);
  }

  /** Down through ever smaller copies, then back up, each laid over the next. */
  private spreadGlow(renderer: THREE.WebGLRenderer): void {
    const m = this.materials;
    const from = m.shrink.uniforms['tFrom']!;
    const texel = m.shrink.uniforms['uTexel']!.value as THREE.Vector2;
    this.glow.forEach((target, i) => {
      const source = i === 0 ? this.main : this.glow[i - 1]!;
      from.value = source.texture;
      texel.set(1 / source.width, 1 / source.height);
      m.shrink.uniforms['uFirst']!.value = i === 0 ? 1 : 0;
      this.draw(renderer, m.shrink, target);
    });
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    for (let i = GLOW_SIZES - 1; i > 0; i--) {
      const source = this.glow[i]!;
      m.spread.uniforms['tFrom']!.value = source.texture;
      (m.spread.uniforms['uTexel']!.value as THREE.Vector2).set(1 / source.width, 1 / source.height);
      m.spread.uniforms['uShare']!.value = 0.62;
      this.draw(renderer, m.spread, this.glow[i - 1]!);
    }
    renderer.autoClear = auto;
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const { info } = renderer;
    const wasAuto = info.autoReset;
    this.choose(this.isStill);
    renderer.setRenderTarget(this.main);
    renderer.render(scene, camera);
    info.autoReset = false;

    const { near, far, projectionMatrix: p } = camera;
    (this.shared.uLens.value as THREE.Vector3).set(1 / far, 1 / near - 1 / far, 0);
    (this.shared.uView.value as THREE.Vector4).set(1 / p.elements[0]!, 1 / p.elements[5]!, p.elements[8]!, p.elements[9]!);
    const m = this.materials;
    if (this.hasContact) {
      this.draw(renderer, m.contact, this.contact);
      this.draw(renderer, m.blur, this.contactSoft);
    }

    const isSmoky = this.puffs.some((puff) => puff.visible);
    m.develop.uniforms['uSmoky']!.value = m.shrink.uniforms['uSmoky']!.value = isSmoky ? 1 : 0;
    if (isSmoky) {
      renderer.getClearColor(this.clearColor);
      const alpha = renderer.getClearAlpha();
      renderer.setClearColor(0, 0);
      renderer.setRenderTarget(this.smokeTarget);
      renderer.render(this.smokeStage, camera);
      renderer.setClearColor(this.clearColor, alpha);
    }

    if (this.hasGlow) this.spreadGlow(renderer);

    m.develop.uniforms['uGlow']!.value = this.hasGlow ? this.glowShare : 0;
    m.develop.uniforms['uTouching']!.value = this.hasContact ? 1 : 0;
    m.develop.uniforms['uFocusing']!.value = this.focusing;
    if (this.focusing > 0) {
      const source = m.defocus.uniforms['tFrom']!;
      source.value = this.main.texture;
      m.defocus.uniforms['uFirst']!.value = 1;
      this.draw(renderer, m.defocus, this.defocus[1]!);
      source.value = this.defocus[1]!.texture;
      m.defocus.uniforms['uFirst']!.value = 0;
      this.draw(renderer, m.defocus, this.defocus[0]!);
    }
    m.develop.uniforms['uLast']!.value = this.main.samples;
    if (this.main.samples > 0) {
      this.draw(renderer, m.develop, null);
      info.autoReset = wasAuto;
      return;
    }
    this.draw(renderer, m.develop, this.developed);
    this.smooth.uniforms['tInked']!.value = this.developed.texture;
    (this.smooth.uniforms['uTexel']!.value as THREE.Vector2).set(1 / this.main.width, 1 / this.main.height);
    this.draw(renderer, this.smooth, null);
    info.autoReset = wasAuto;
  }

  dispose(): void {
    this.dropFine();
    this.quick.depthTexture?.dispose();
    for (const target of [this.quick, this.developed, this.contact, this.contactSoft, this.smokeTarget, ...this.glow, ...this.defocus]) target.dispose();
    for (const material of Object.values(this.materials)) material.dispose();
    this.smokeMaterial.dispose();
    this.smooth.dispose();
    this.quad.geometry.dispose();
  }
}
