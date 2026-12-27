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

/** A headline stands behind the car, all of it at one depth that nothing else has: that is how to tell. uLetters: that depth, 0 for no headline. */
const LETTERS = 'uniform float uLetters;\nbool isLetter(float d) { return uLetters > 0.0 && abs(d - uLetters) < 3e-7; }';

/** Darkening where things meet, at half size: four looks around each point for something standing in front of its plane. */
const CONTACT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform vec3 uLens;
/** One over the lens's scale, across and up, and how far it is shifted aside. */
uniform vec4 uView;
uniform float uReach;
/** Metres past which nobody would notice. */
uniform float uSight;
/** x: share of the light the air takes, per metre. */
uniform vec2 uHaze;
${DISTANCE}
vec3 at(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0 + uView.zw) * uView.xy * z, -z); }
void main() {
  float d = textureLod(tDepth, vUv, 0.0).x;
  float z = distanceAt(d);
  // The far half of the picture has nothing to gain.
  if (z > uSight) { gl_FragColor = vec4(1.0); return; }
  vec3 p = at(vUv, z);
  vec2 t = uTexel;
  float l = distanceAt(textureLod(tDepth, vUv - vec2(t.x, 0.0), 0.0).x), r = distanceAt(textureLod(tDepth, vUv + vec2(t.x, 0.0), 0.0).x);
  float b = distanceAt(textureLod(tDepth, vUv - vec2(0.0, t.y), 0.0).x), a = distanceAt(textureLod(tDepth, vUv + vec2(0.0, t.y), 0.0).x);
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
    // Each turn looks at its own distances too, or a hard edge would cast its shade in steps.
    float k = (float(i) + 0.25 + 0.75 * fract(turn * 5.3)) / 4.0;
    float angle = turn + float(i) * 2.3999632;
    vec2 uv = vUv + vec2(cos(angle), sin(angle)) * radius * k;
    float zz = distanceAt(textureLod(tDepth, uv, 0.0).x);
    vec3 v = at(uv, zz) - p;
    float dd = dot(v, v);
    float up = dot(v, n) - 0.012 * z * 0.12 - 0.015;
    dark += max(0.0, up) / (dd + 0.02 * reach) * smoothstep(reach * reach * 2.2, reach * reach * 0.4, dd) * reach;
  }
  float open = clamp(1.0 - dark * 0.84, 0.0, 1.0);
  // Air in between is not in anything's shade.
  open = mix(1.0, open, exp(-z * uHaze.x) * (1.0 - smoothstep(uSight * 0.55, uSight, z)));
  float pack = clamp(z / 90.0, 0.0, 1.0) * 255.0;
  gl_FragColor = vec4(open, floor(pack) / 255.0, fract(pack), 1.0);
}`;

/** Averages out the grain of the pass above without leaking across edges: first over the tile, then over whatever steps are left. */
const CONTACT_BLUR = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tContact;
uniform vec2 uTexel;
uniform float uStep;
float depthOf(vec4 c) { return c.g + c.b / 255.0; }
void main() {
  vec4 here = textureLod(tContact, vUv, 0.0);
  // Sky, sea and whatever else is too far away: nothing there has shade to even out.
  if (here.g > 0.999) { gl_FragColor = vec4(1.0); return; }
  float z = depthOf(here);
  float sum = here.r, weight = 1.0;
  for (int i = 0; i < 8; i++) {
    float k = float(i < 4 ? i : i + 1);
    vec2 o = (vec2(mod(k, 3.0), floor(k / 3.0)) - 1.0) * uStep;
    vec4 c = textureLod(tContact, vUv + o * uTexel, 0.0);
    float w = max(0.0, 1.0 - abs(depthOf(c) - z) * 11.0 / (z + 0.02));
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
uniform float uSpread;
${DISTANCE}
${LETTERS}
float blurAt(vec2 uv) {
  float d = textureLod(tDepth, uv, 0.0).x;
  if (isLetter(d)) return 0.0;
  float z = distanceAt(d);
  return max(smoothstep(uFocus.y, uFocus.y + uFocus.z, z), smoothstep(uFocus.x, uFocus.x * 0.45, z) * uFocus.w);
}
vec4 pickAt(vec2 uv) {
  vec3 c = textureLod(tFrom, uv, 0.0).rgb;
  if (!(dot(c, vec3(1.0)) < 1e4)) c = vec3(0.0);
  float w = blurAt(uv) + 0.0008;
  return vec4(c * w, w);
}
void main() {
  if (uFirst > 0.5) {
    // Four looks, each between four pixels, see all sixteen that make up one of these.
    vec2 o = uTexel * 0.25;
    gl_FragColor = (pickAt(vUv - o) + pickAt(vUv + o) + pickAt(vUv + vec2(o.x, -o.y)) + pickAt(vUv + vec2(-o.x, o.y))) * 0.25;
    return;
  }
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 9; i++) {
    float k = sqrt((float(i) + 0.5) / 9.0);
    float a = float(i) * 2.3999632;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * k * uTexel * uSpread;
    sum += textureLod(tFrom, uv, 0.0);
  }
  gl_FragColor = sum / 9.0;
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
/** Reach of a few extra looks at a soft picture that is coarse. */
uniform vec2 uCoarse;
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
#ifdef CLEAR
  /** Metres over which what is far away fades to nothing. */
  uniform vec2 uFade;
#endif
${DISTANCE}
${LETTERS}
/** A film curve: toe, straight middle, long shoulder, colours paling as they burn out. */
vec3 filmCurve(vec3 c) {
  c = mat3(0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.432951) + 0.238081);
  return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0.0, 1.0);
}
void main() {
  vec4 taken = texture2D(tColor, vUv);
  vec3 c = taken.rgb;
  #ifdef CLEAR
    float cover = clamp(taken.a, 0.0, 1.0);
    c /= max(cover, 1e-4);
    cover *= 1.0 - smoothstep(uFade.x, uFade.y, distanceAt(texture2D(tDepth, vUv).x));
  #endif
  if (!(dot(c, vec3(1.0)) < 1e4)) c = vec3(0.0);
  // Shade in a crease keeps some of its colour.
  // Pale things light their own corners.
  if (uTouching > 0.0) c *= mix(uShadeTint + 0.42 * min(c, 1.0), vec3(1.0), mix(1.0, texture2D(tContact, vUv).r, uTouching));
  // Words are there to be read: sharp, and with no more than a breath of smoke over them.
  bool isWord = uLetters > 0.0 && isLetter(texture2D(tDepth, vUv).x);
  if (uSmoky > 0.0) {
    vec4 smoke = texture2D(tSmoke, vUv) * (isWord ? 0.15 : 1.0);
    #ifdef CLEAR
      c = c * cover * (1.0 - smoke.a) + smoke.rgb;
      cover = 1.0 - (1.0 - cover) * (1.0 - smoke.a);
      c /= max(cover, 1e-4);
    #else
      c = c * (1.0 - smoke.a) + smoke.rgb;
    #endif
  }
  #ifdef CLEAR
    // Fire is more light than substance. On paper it has to hide what is behind it to look as bright.
    float solid = mix(1.0, cover, exp(-cover * max(0.0, max(c.r, max(c.g, c.b)) - 3.5)));
    c *= cover / max(solid, 1e-4);
    cover = solid;
  #endif
  if (uFocusing > 0.0 && !isWord) {
    float z = distanceAt(texture2D(tDepth, vUv).x);
    float far = max(smoothstep(uFocus.y, uFocus.y + uFocus.z, z), smoothstep(uFocus.x, uFocus.x * 0.45, z) * uFocus.w) * uFocusing;
    if (far > 0.0) {
      vec4 soft = texture2D(tDefocus, vUv);
      if (uCoarse.x > 0.0) soft = (soft + texture2D(tDefocus, vUv + uCoarse) + texture2D(tDefocus, vUv - uCoarse) + texture2D(tDefocus, vUv + uCoarse.yx * vec2(-1.0, 1.0)) + texture2D(tDefocus, vUv + uCoarse.yx * vec2(1.0, -1.0))) * 0.2;
      c = mix(c, soft.rgb / max(soft.a, 1e-4), smoothstep(0.0, 0.55, far) * step(0.002, soft.a));
    }
  }
  #ifdef CLEAR
    // There is nothing around it, which must not make its edges darker. Nor do a cut-out's corners count as the picture's.
    if (uGlow > 0.0) c = max(c, mix(c, texture2D(tGlow, vUv).rgb, uGlow));
    c *= uExposure * 1.8;
  #else
    if (uGlow > 0.0) c = mix(c, texture2D(tGlow, vUv).rgb, uGlow);
    vec2 off = vUv - 0.5;
    c *= uExposure * 1.8 * (1.0 - uVignette * smoothstep(0.12, 0.62, dot(off, off) * 1.35));
  #endif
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
  #ifdef CLEAR
    gl_FragColor.a = cover;
  #endif
}`;

/** A single picture for paper instead of the next frame for the screen. */
export interface Still {
  /** Where it goes, in screen colours. Whoever asked averages several, so there is no smoothing. */
  out: THREE.WebGLRenderTarget;
  /** Leave whatever nothing covers clear: straight colour, and in alpha how much of the pixel is covered. */
  isClear: boolean;
  /** Clear pictures only: metres over which distance fades to nothing. */
  fade: THREE.Vector2;
  /** What time it is, for fire. Pictures repeat exactly. */
  seconds: number;
  /** How far the sun is moved aside, in radians: many of these make a sun of some size. */
  sway: THREE.Vector2;
  /** The light and air of this picture, given those of the place. */
  mood: (mood: Mood) => Mood;
}

type Uniforms = Record<string, THREE.IUniform>;

/** Linear light with room above white, and depth that later passes can read. */
function sceneTarget(width: number, height: number, samples: number, hasAlpha = false): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(width, height, {
    type: hasAlpha ? THREE.HalfFloatType : THREE.UnsignedInt101111Type,
    format: hasAlpha ? THREE.RGBAFormat : THREE.RGBFormat,
    depthTexture: new THREE.DepthTexture(width, height, THREE.UnsignedIntType),
    stencilBuffer: false,
    samples,
  });
}

/** The most looks per pixel, up to `wanted`, that the graphics chip has for the scene's colours. It may well have none: this kind is optional. */
export function edgesFor(renderer: THREE.WebGLRenderer, wanted: number): number {
  // Asking waits for everything still being drawn.
  if (wanted === 0) return 0;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const counts = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.R11F_G11F_B10F, gl.SAMPLES) as Int32Array | null;
  return Math.min(wanted, Math.max(0, ...(counts ?? [])));
}

/** What the glow's copies are divided by. Every step costs a millisecond's tenth or two, so there are few. */
const GLOW_SHARES = [4, 8, 32, 128] as const;
/** How much of the next smaller copy goes over each. The largest stays as it is: it doubles as the soft background of the scale model. */
const GLOW_OVER = [0, 0.5, 0.35] as const;

/** Draws the scene in linear light, adds what a lens and film would, and smooths the stair-steps last. */
export class FilmPass {
  /** For driving: one look per pixel, smoothed afterwards. */
  private readonly quick: THREE.WebGLRenderTarget;
  /** For anything parked: several looks per pixel, so that hairline panel gaps stay whole. Made when first needed. */
  private fine: THREE.WebGLRenderTarget | null = null;
  private main: THREE.WebGLRenderTarget;
  /** For cut-outs, with how they are printed. */
  private clear: { target: THREE.WebGLRenderTarget; develop: THREE.ShaderMaterial } | null = null;
  still: Still | null = null;
  private edges = 2;
  private readonly tDepth: THREE.IUniform;
  private readonly developed: THREE.WebGLRenderTarget;
  private readonly contact: THREE.WebGLRenderTarget;
  private readonly contactEven: THREE.WebGLRenderTarget;
  private readonly contactSoft: THREE.WebGLRenderTarget;
  private readonly smokeTarget: THREE.WebGLRenderTarget;
  private readonly glow: THREE.WebGLRenderTarget[] = [];
  private readonly defocus: THREE.WebGLRenderTarget[] = [];
  private readonly shared: Record<'uLens' | 'uView' | 'uFocus' | 'uLetters', THREE.IUniform>;
  private readonly materials: Record<'contact' | 'blur' | 'shrink' | 'spread' | 'defocus' | 'develop', THREE.ShaderMaterial>;
  private readonly quad: THREE.Mesh;
  private readonly stage = new THREE.Scene();
  private readonly flat = new THREE.OrthographicCamera();
  private readonly smokeStage = new THREE.Scene();
  private readonly puffs: THREE.Mesh[] = [];
  readonly smokeMaterial: THREE.ShaderMaterial;
  private readonly smooth: THREE.ShaderMaterial;
  /** Extra light on everything, for as long as lightning lasts. */
  flash = 0;
  private exposure = 1;
  /** How much of the shade where things touch is drawn. 0 also saves the time it takes. */
  touch = 1;
  /** 0 keeps everything sharp; 1 softens whatever lies outside the range in `focus`. */
  focusing = 0;
  /** Metres: softer nearer than x, softer beyond y and fully soft z further on. w: how soft the near side gets. */
  readonly focus = new THREE.Vector4(5, 11, 16, 0.8);
  /** Soften with the quarter-size copy the glow is made from. Coarser, but at speed nobody is studying the background. */
  isQuick = false;
  /** Depth of the headline on the screen, -1 to 1, if there is one. It is worked out while the scene is drawn. */
  headline: { value: number } | null = null;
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
    this.contactEven = this.contact.clone();
    this.contactSoft = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, format: THREE.RedFormat });
    this.smokeTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    for (let i = 0; i < GLOW_SHARES.length; i++) this.glow.push(new THREE.WebGLRenderTarget(1, 1, light));
    for (let i = 0; i < 2; i++) this.defocus.push(new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }));
    this.shared = { uLens: { value: new THREE.Vector3() }, uView: { value: new THREE.Vector4() }, uFocus: { value: this.focus }, uLetters: { value: 0 } };
    const make = (name: string, fragmentShader: string, own: Uniforms, blending: THREE.Blending = THREE.NoBlending): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({ name: `film-${name}`, vertexShader: VERTEX, fragmentShader, uniforms: { ...this.shared, ...own }, depthTest: false, depthWrite: false, toneMapped: false, blending, transparent: blending !== THREE.NoBlending });
    const texel = (): THREE.IUniform => ({ value: new THREE.Vector2() });
    const tDepth = (this.tDepth = { value: this.main.depthTexture });
    this.materials = {
      contact: make('contact', CONTACT, { tDepth, uTexel: texel(), uReach: { value: 0.42 }, uSight: { value: 45 }, uHaze: uniforms['uHaze']! }),
      blur: make('contact-blur', CONTACT_BLUR, { tContact: { value: this.contact.texture }, uTexel: texel(), uStep: { value: 1 } }),
      shrink: make('shrink', SHRINK, { tFrom: { value: null }, tSmoke: { value: this.smokeTarget.texture }, uTexel: texel(), uFirst: { value: 1 }, uSmoky: { value: 0 } }),
      spread: make('spread', SPREAD, { tFrom: { value: null }, uTexel: texel(), uShare: { value: 0.5 } }, THREE.NormalBlending),
      defocus: make('defocus', DEFOCUS, { tFrom: { value: null }, tDepth, uTexel: texel(), uFirst: { value: 1 }, uSpread: { value: 1.65 } }),
      develop: make('develop', DEVELOP, {
        tColor: { value: this.main.texture }, tDepth, tContact: { value: this.contactSoft.texture }, tSmoke: { value: this.smokeTarget.texture }, tGlow: { value: this.glow[1]!.texture }, tDefocus: { value: this.defocus[0]!.texture },
        uFocusing: { value: 0 }, uCoarse: { value: new THREE.Vector2() }, uSmoky: { value: 0 }, uTouching: { value: 1 }, uLast: { value: 0 }, uGlow: { value: 0.07 }, uExposure: { value: 1 }, uLift: { value: new THREE.Vector3() }, uGain: { value: new THREE.Vector3(1, 1, 1) }, uSaturation: { value: 1 }, uVignette: { value: 0.2 }, uShadeTint: { value: new THREE.Color(0.1, 0.07, 0.09) },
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

  /** What the scene is drawn into. */
  get canvas(): THREE.WebGLRenderTarget {
    return this.main;
  }

  /** Have every shader of these passes built in the background. */
  compile(renderer: THREE.WebGLRenderer): void {
    const before = renderer.getRenderTarget();
    for (const material of [...Object.values(this.materials), this.smokeMaterial, this.smooth]) {
      this.quad.material = material;
      renderer.setRenderTarget(material === this.smooth ? null : this.developed);
      renderer.compile(this.stage, this.flat);
    }
    renderer.setRenderTarget(before);
  }

  private dropFine(): void {
    this.fine?.depthTexture?.dispose();
    this.fine?.dispose();
    this.fine = null;
  }

  private makeClear(): { target: THREE.WebGLRenderTarget; develop: THREE.ShaderMaterial } {
    const { width, height } = this.quick;
    const { vertexShader, fragmentShader, uniforms } = this.materials.develop;
    uniforms['uFade'] = { value: null };
    const develop = new THREE.ShaderMaterial({ name: 'film-cut-out', vertexShader, fragmentShader, uniforms, defines: { CLEAR: 1 }, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
    return { develop, target: sceneTarget(width, height, 0, true) };
  }

  /** Take the slow, fine way to draw edges while nothing moves. */
  private choose(isStill: boolean): void {
    const { width, height } = this.quick;
    if (this.still?.isClear) this.main = (this.clear ??= this.makeClear()).target;
    else if (isStill && this.edges > 0) this.main = this.fine ??= sceneTarget(width, height, this.edges);
    else this.main = this.quick;
    this.tDepth.value = this.main.depthTexture;
    this.materials.develop.uniforms['tColor']!.value = this.main.texture;
  }

  setSize(width: number, height: number): void {
    if (this.quick.width === width && this.quick.height === height) return;
    this.quick.setSize(width, height);
    this.fine?.setSize(width, height);
    this.clear?.target.setSize(width, height);
    this.developed.setSize(width, height);
    const half = [Math.ceil(width / 2), Math.ceil(height / 2)] as const;
    for (const target of [this.contact, this.contactEven, this.contactSoft, this.smokeTarget]) target.setSize(...half);
    this.glow.forEach((target, i) => target.setSize(Math.ceil(width / GLOW_SHARES[i]!), Math.ceil(height / GLOW_SHARES[i]!)));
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
    this.exposure = mood.exposure;
    (u['uLift']!.value as THREE.Vector3).set(...mood.lift);
    (u['uGain']!.value as THREE.Vector3).set(...mood.gain);
    u['uSaturation']!.value = mood.saturation;
    u['uVignette']!.value = mood.vignette;
    this.smokeMaterial.uniforms['uPuffy']!.value = kind === 'tabletop' ? 1 : 0;
  }

  /** Smoke and flame are drawn by stand-ins that share the pool's buffers. */
  showSmoke(pools: readonly THREE.Mesh[]): void {
    for (let i = 0; i < pools.length; i++) {
      const pool = pools[i]!;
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
    }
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
    for (let i = 0; i < this.glow.length; i++) {
      const source = i === 0 ? this.main : this.glow[i - 1]!;
      from.value = source.texture;
      texel.set(1 / source.width, 1 / source.height);
      m.shrink.uniforms['uFirst']!.value = i === 0 ? 1 : 0;
      this.draw(renderer, m.shrink, this.glow[i]!);
    }
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    for (let i = this.glow.length - 1; i > 1; i--) {
      const source = this.glow[i]!;
      m.spread.uniforms['tFrom']!.value = source.texture;
      (m.spread.uniforms['uTexel']!.value as THREE.Vector2).set(1 / source.width, 1 / source.height);
      m.spread.uniforms['uShare']!.value = GLOW_OVER[i - 1]!;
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
    this.shared.uLetters.value = this.headline ? this.headline.value * 0.5 + 0.5 : 0;
    const m = this.materials;
    const touch = this.hasContact ? this.touch : 0;
    if (touch > 0) {
      m.contact.uniforms['uSight']!.value = this.isStill ? 45 : 30;
      this.draw(renderer, m.contact, this.contact);
      const { tContact, uStep } = m.blur.uniforms;
      tContact!.value = this.contact.texture;
      uStep!.value = 1;
      // Up close and parked it is worth going over twice.
      this.draw(renderer, m.blur, this.isStill ? this.contactEven : this.contactSoft);
      if (this.isStill) {
        tContact!.value = this.contactEven.texture;
        uStep!.value = 2;
        this.draw(renderer, m.blur, this.contactSoft);
      }
    }

    let isSmoky = false;
    for (const puff of this.puffs) isSmoky ||= puff.visible;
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

    m.develop.uniforms['uExposure']!.value = this.exposure * (1 + 0.8 * this.flash);
    m.develop.uniforms['uGlow']!.value = this.hasGlow ? this.glowShare : 0;
    m.develop.uniforms['uTouching']!.value = touch;
    m.develop.uniforms['uFocusing']!.value = this.focusing;
    const coarse = m.develop.uniforms['uCoarse']!.value as THREE.Vector2;
    if (this.isQuick) coarse.set(4.4 / this.main.width, 1.8 / this.main.height);
    else coarse.set(0, 0);
    m.develop.uniforms['tDefocus']!.value = (this.isQuick ? this.glow[0] : this.defocus[0])!.texture;
    if (this.isQuick && !this.hasGlow) m.develop.uniforms['uFocusing']!.value = 0;
    if (this.focusing > 0 && !this.isQuick) {
      const source = m.defocus.uniforms['tFrom']!;
      source.value = this.main.texture;
      const { uFirst } = m.defocus.uniforms;
      uFirst!.value = 1;
      this.draw(renderer, m.defocus, this.defocus[1]!);
      source.value = this.defocus[1]!.texture;
      uFirst!.value = 0;
      this.draw(renderer, m.defocus, this.defocus[0]!);
    }
    const { still, clear } = this;
    if (still) {
      m.develop.uniforms['uLast']!.value = 1;
      if (clear) m.develop.uniforms['uFade']!.value = still.fade;
      this.draw(renderer, still.isClear ? clear!.develop : m.develop, still.out);
      info.autoReset = wasAuto;
      return;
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
    this.clear?.target.depthTexture?.dispose();
    this.clear?.target.dispose();
    this.clear?.develop.dispose();
    this.quick.depthTexture?.dispose();
    for (const target of [this.quick, this.developed, this.contact, this.contactEven, this.contactSoft, this.smokeTarget, ...this.glow, ...this.defocus]) target.dispose();
    for (const material of Object.values(this.materials)) material.dispose();
    this.smokeMaterial.dispose();
    this.smooth.dispose();
    this.quad.geometry.dispose();
  }
}
