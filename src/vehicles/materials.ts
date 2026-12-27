import * as THREE from 'three';
import { LIGHT_COUNT, PANE_COUNT } from './mesh/surfaces.ts';
import { lattice, tileNoise } from './noise.ts';

/** Draws liveries in chassis metres; text always reads the right way round on both flanks. */
export interface LiveryBrush {
  ctx: CanvasRenderingContext2D;
  /** Pixels per metre along the car and up (or across) it. */
  sx: number;
  sy: number;
  X(z: number): number;
  /** Height on the flanks, or x across the car on the top view. */
  Y(v: number): number;
  text(str: string, z: number, v: number, size: number, color: string, font?: string, width?: number): void;
  poly(points: readonly (readonly [number, number])[], color: string): void;
  /** On the top view: a line of text to read from behind the vehicle. */
  across(str: string, z: number, size: number, color: string, width?: number): void;
}

export interface Livery {
  /** Vertical range covered by the flank art. */
  y0: number;
  y1: number;
  /** Twice the pixels, for vehicles long enough to need them. */
  isLarge?: boolean;
  flank?: (b: LiveryBrush) => void;
  top?: (b: LiveryBrush) => void;
}

function liveryTexture(livery: Livery, hx: number, hz: number): THREE.CanvasTexture {
  const ATLAS = livery.isLarge ? 2048 : 1024;
  const FLANK_PX = ATLAS / 4;
  const TOP_PX = ATLAS / 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS;
  const ctx = canvas.getContext('2d')!;
  const brush = (oy: number, h: number, dir: 1 | -1, v0: number, v1: number): LiveryBrush => {
    const X = (z: number): number => (dir > 0 ? (z + hz) / (2 * hz) : (hz - z) / (2 * hz)) * ATLAS;
    const Y = (v: number): number => oy + h * (1 - (v - v0) / (v1 - v0));
    return {
      ctx,
      sx: ATLAS / (2 * hz),
      sy: h / (v1 - v0),
      X,
      Y,
      text(str, z, v, size, color, font = '900 italic', width) {
        ctx.save();
        ctx.translate(X(z), Y(v));
        ctx.scale(ATLAS / (2 * hz) / (h / (v1 - v0)), 1);
        ctx.fillStyle = color;
        ctx.font = `${font} ${(size * h) / (v1 - v0)}px "Arial Black", Impact, "DejaVu Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(str, 0, 0, width === undefined ? undefined : (width * h) / (v1 - v0));
        ctx.restore();
      },
      across(str, z, size, color, width) {
        ctx.save();
        ctx.setTransform(0, -h / (v1 - v0), ATLAS / (2 * hz), 0, X(z), Y(0));
        // Fonts below a pixel come out ragged, so draw big and shrink.
        ctx.scale(size / 100, size / 100);
        ctx.fillStyle = color;
        ctx.font = '900 100px "Arial Black", Impact, "DejaVu Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(str, 0, 0, width === undefined ? undefined : (width * 100) / size);
        ctx.restore();
      },
      poly(points, color) {
        ctx.fillStyle = color;
        ctx.beginPath();
        points.forEach(([z, v], i) => (i ? ctx.lineTo(X(z), Y(v)) : ctx.moveTo(X(z), Y(v))));
        ctx.closePath();
        ctx.fill();
      },
    };
  };
  const clip = (y: number, h: number, fn: () => void): void => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y, ATLAS, h);
    ctx.clip();
    fn();
    ctx.restore();
  };
  if (livery.flank) {
    clip(0, FLANK_PX, () => livery.flank!(brush(0, FLANK_PX, 1, livery.y0, livery.y1)));
    clip(FLANK_PX, FLANK_PX, () => livery.flank!(brush(FLANK_PX, FLANK_PX, -1, livery.y0, livery.y1)));
  }
  if (livery.top) clip(FLANK_PX * 2, TOP_PX, () => livery.top!(brush(FLANK_PX * 2, TOP_PX, 1, -hx, hx)));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

let wearPixels: Uint8Array<ArrayBuffer> | null = null;
const WEAR = 128;

/** R: blotches, G: lengthwise scratches, B: fine speckle. */
function wearTexture(): THREE.DataTexture {
  if (!wearPixels) {
    wearPixels = new Uint8Array(WEAR * WEAR * 4);
    for (let y = 0; y < WEAR; y++) {
      for (let x = 0; x < WEAR; x++) {
        let f = 0;
        let amp = 0.5;
        for (let o = 0; o < 4; o++) {
          const p = 4 << o;
          f += amp * tileNoise((x / WEAR) * p, (y / WEAR) * p, p, o + 1);
          amp *= 0.5;
        }
        const streak = tileNoise((x / WEAR) * 4, (y / WEAR) * 64, 64, 9) * 0.6 + tileNoise((x / WEAR) * 8, (y / WEAR) * 32, 32, 12) * 0.4;
        const i = (y * WEAR + x) * 4;
        wearPixels[i] = Math.min(255, f * 272);
        wearPixels[i + 1] = streak * 255;
        wearPixels[i + 2] = lattice(x, y, WEAR, 5) * 255;
        wearPixels[i + 3] = 255;
      }
    }
  }
  const tex = new THREE.DataTexture(wearPixels, WEAR, WEAR);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Metres of glass covered by the crack texture. */
const CRACK_SPAN = 1.5;
const CRACK_PX = 512;
let crackCanvas: HTMLCanvasElement | null = null;

/** One spider-web fracture with the blow at its centre, white on black. Placed wherever glass is hit. */
function crackTexture(): THREE.CanvasTexture {
  if (!crackCanvas) {
    crackCanvas = document.createElement('canvas');
    crackCanvas.width = crackCanvas.height = CRACK_PX;
    const ctx = crackCanvas.getContext('2d')!;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, CRACK_PX, CRACK_PX);
    let seed = 7;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const c = CRACK_PX / 2;
    const stroke = (pts: readonly (readonly [number, number])[], w: number, a: number): void => {
      ctx.strokeStyle = `rgba(255,255,255,${a})`;
      ctx.lineWidth = w;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    };
    const n = 19;
    const spokes: [number, number][][] = [];
    for (let i = 0; i < n; i++) {
      let bend = ((i + rnd() * 0.8) / n) * Math.PI * 2;
      const line: [number, number][] = [[c, c]];
      const reach = CRACK_PX * (0.26 + rnd() * 0.24);
      for (let r = 9; r < reach; r *= 1.24 + rnd() * 0.12) {
        bend += (rnd() - 0.5) * 0.2;
        line.push([c + Math.cos(bend) * r, c + Math.sin(bend) * r]);
      }
      spokes.push(line);
      stroke(line, 1.7, 0.95);
      // Some fractures fork on the way out.
      const fork = line[Math.floor(line.length * 0.55)];
      if (fork && rnd() > 0.35) {
        const a = bend + (rnd() > 0.5 ? 0.5 : -0.5);
        const far = 30 + rnd() * 70;
        stroke([fork, [fork[0] + Math.cos(a) * far * 0.5, fork[1] + Math.sin(a) * far * 0.5], [fork[0] + Math.cos(a * 1.04) * far, fork[1] + Math.sin(a * 1.04) * far]], 1.2, 0.7);
      }
    }
    for (let ring = 1; ring < 11; ring++) {
      for (let i = 0; i < n; i++) {
        const a = spokes[i]![ring];
        const b = spokes[(i + 1) % n]![ring];
        if (a && b && rnd() > ring * 0.075) stroke([a, b], ring < 4 ? 1.5 : 1.1, 0.8);
      }
    }
    const g = ctx.createRadialGradient(c, c, 0, c, c, 18);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(c - 18, c - 18, 36, 36);
  }
  const tex = new THREE.CanvasTexture(crackCanvas);
  tex.anisotropy = 4;
  return tex;
}

const VERTEX_PARS = /* glsl */ `
attribute vec3 aRest;
attribute vec4 aSurf;
attribute float aWear;
varying vec3 vRest;
varying vec3 vBodyNormal;
varying vec4 vSurf;
varying float vWear;
`;
const VERTEX_MAIN = /* glsl */ `
vRest = aRest;
vSurf = aSurf;
vWear = aWear;
vBodyNormal = objectNormal;
`;

const BODY_PARS = /* glsl */ `
varying vec3 vRest;
varying vec3 vBodyNormal;
varying vec4 vSurf;
varying float vWear;
uniform sampler2D uWearMap;
uniform sampler2D uLivery;
uniform vec4 uLiveryBox;
uniform float uLights[${LIGHT_COUNT}];
uniform float uGrime;
uniform float uChar;
uniform vec3 uFire;
`;

const BODY_COLOR = /* glsl */ `
#include <color_fragment>
vec4 wearTex = texture2D(uWearMap, vRest.zy * vec2(0.9, 1.5) + vRest.xx * vec2(0.55, 1.1));
float isPaint = step(0.95, vSurf.z);
#ifndef USE_INSTANCING
if (isPaint > 0.5) {
  vec3 bn = abs(normalize(vBodyNormal));
  vec2 luv;
  if (bn.x > max(bn.y, bn.z)) {
    float along = vRest.x < 0.0 ? vRest.z : -vRest.z;
    float up = (vRest.y - uLiveryBox.z) / (uLiveryBox.w - uLiveryBox.z);
    luv = vec2(along / (2.0 * uLiveryBox.y) + 0.5, 1.0 - 0.25 * (vRest.x < 0.0 ? 1.0 : 2.0) + 0.25 * clamp(up, 0.01, 0.99));
  } else {
    luv = vec2(vRest.z / (2.0 * uLiveryBox.y) + 0.5, 0.5 * clamp(vRest.x / (2.0 * uLiveryBox.x) + 0.5, 0.005, 0.995));
  }
  vec4 art = texture2D(uLivery, luv);
  if (bn.z > max(bn.x, bn.y)) art.a = 0.0;
  diffuseColor.rgb = mix(diffuseColor.rgb, art.rgb, art.a);
}
#endif
float wear = clamp(vWear, 0.0, 1.0);
float scratch = smoothstep(0.66, 0.74, wearTex.g + wear * 0.16) * smoothstep(0.03, 0.28, wear);
float bare = smoothstep(0.62, 0.7, wear * 0.62 + wearTex.r * 0.62) * smoothstep(0.12, 0.3, wear);
float primer = smoothstep(0.5, 0.6, wear * 0.62 + wearTex.r * 0.62) * smoothstep(0.12, 0.3, wear);
vec3 worn = mix(diffuseColor.rgb, isPaint > 0.5 ? vec3(0.16, 0.15, 0.145) : diffuseColor.rgb * 1.7 + 0.015, max(scratch, primer) * 0.85);
worn = mix(worn, isPaint > 0.5 ? vec3(0.42, 0.43, 0.45) : worn, bare);
diffuseColor.rgb = worn;
float grime = uGrime * smoothstep(0.42, 0.78, wearTex.r + 0.16 - vRest.y * 0.2) * (vSurf.w > 0.5 ? 0.4 : 1.0);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.068, 0.05), grime * 0.72);
float soot = uChar * smoothstep(1.55, 0.25, distance(vRest, uFire) + (0.5 - wearTex.r) * 1.1);
diffuseColor.rgb *= 1.0 - 0.93 * soot;
int lamp = int(vSurf.w + 0.5);
float lampLevel = uLights[lamp];
if (lampLevel < 0.0) diffuseColor.rgb = vec3(0.025) + diffuseColor.rgb * 0.12;
`;

const BODY_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
vec3 facet = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
normal = normalize(mix(normal, facet, 0.8 * smoothstep(0.25, 0.8, wear)));
nonPerturbedNormal = normal;
`;

export interface BodyUniforms {
  uLights: { value: number[] };
  uGrime: { value: number };
  uChar: { value: number };
}

/** How many separate blows each pane can show. */
export const CRACKS_PER_PANE = 3;

export interface GlassUniforms {
  /** Per pane: 0 whole, 0..1 cracked, >= 1 gone. */
  uPanes: { value: number[] };
  /** Blows on each pane: across, up the slope, reach (metres), turn. Reach 0 means unused. */
  uSites: { value: THREE.Vector4[] };
  /** Metres of glass per metre of height, for panes that lie back. */
  uSlope: { value: number[] };
}

const GLASS_VERTEX_PARS = /* glsl */ `
attribute vec4 aSurf;
attribute vec3 aRest;
varying float vPane;
varying vec2 vPaneUv;
varying vec2 vPaneAt;
uniform float uSlope[${PANE_COUNT}];
`;
const GLASS_VERTEX_MAIN = /* glsl */ `
vPane = aSurf.w;
vPaneUv = uv;
vPaneAt = vec2(aSurf.w < 1.5 ? aRest.x : aRest.z, aRest.y * uSlope[int(aSurf.w + 0.5)]);
`;
const GLASS_PARS = /* glsl */ `
varying float vPane;
varying vec2 vPaneUv;
varying vec2 vPaneAt;
uniform sampler2D uCrack;
uniform sampler2D uWearMap;
uniform float uPanes[${PANE_COUNT}];
uniform vec4 uSites[${PANE_COUNT * CRACKS_PER_PANE}];
/** Fracture lines around every blow this pane has taken. */
float crackWeb(int pane) {
  float web = 0.0;
  for (int k = 0; k < ${CRACKS_PER_PANE}; k++) {
    vec4 site = uSites[pane * ${CRACKS_PER_PANE} + k];
    vec2 d = vPaneAt - site.xy;
    float r = length(d);
    vec2 turn = vec2(cos(site.w), sin(site.w));
    vec2 q = vec2(d.x * turn.x - d.y * turn.y, d.x * turn.y + d.y * turn.x) / ${CRACK_SPAN.toFixed(2)} + 0.5;
    web = max(web, texture2D(uCrack, q).r * smoothstep(site.z, site.z * 0.6, r + 0.001));
  }
  return web;
}
/** True where a shattered pane still has teeth in its frame. */
bool isShard() {
  vec2 rim = min(vPaneUv, 1.0 - vPaneUv);
  float teeth = 0.02 + 0.13 * texture2D(uWearMap, vPaneUv * 1.3).r * step(0.35, texture2D(uWearMap, vPaneUv.yx * 0.9 + 0.3).r);
  return min(rim.x, rim.y) <= teeth;
}
/** Just before it goes, the glass falls out around the worst blow. */
bool isHole(int pane, float broken) {
  vec4 site = uSites[pane * ${CRACKS_PER_PANE}];
  float ragged = texture2D(uWearMap, vPaneAt * 1.9).r;
  return broken > 0.72 && length(vPaneAt - site.xy) < (broken - 0.72) * 1.3 * (0.35 + ragged);
}
`;

/** The two materials a car uses, with everything they own. */
export class CarMaterials {
  readonly body: THREE.MeshPhysicalMaterial;
  readonly glass: THREE.MeshStandardMaterial;
  /** The same panes from the driver's seat: clear until something hits them. */
  readonly glassInside: THREE.ShaderMaterial;
  readonly wear: THREE.Texture;
  readonly bodyUniforms: BodyUniforms;
  readonly glassUniforms: GlassUniforms;
  private readonly textures: THREE.Texture[];

  constructor(livery: Livery, hx: number, hz: number, fire: THREE.Vector3) {
    const wear = wearTexture();
    const art = liveryTexture(livery, hx, hz);
    const crack = crackTexture();
    this.wear = wear;
    this.textures = [wear, art, crack];

    const bodyUniforms = {
      uWearMap: { value: wear },
      uLivery: { value: art },
      uLiveryBox: { value: new THREE.Vector4(hx, hz, livery.y0, livery.y1) },
      uLights: { value: new Array<number>(LIGHT_COUNT).fill(0) },
      uGrime: { value: 0 },
      uChar: { value: 0 },
      uFire: { value: fire },
    };
    this.bodyUniforms = bodyUniforms;
    this.body = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 1,
      metalness: 1,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      // The lacquer carries the reflections; a full-strength base layer would wash the colour out.
      specularIntensity: 0.5,
    });
    this.body.customProgramCacheKey = () => 'car-body';
    this.body.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, bodyUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${BODY_PARS}`)
        .replace('#include <color_fragment>', BODY_COLOR)
        .replace(
          '#include <roughnessmap_fragment>',
          'float roughnessFactor = mix(vSurf.x, 0.6, max(max(scratch, primer) * 0.8, max(grime, soot)));\nroughnessFactor = mix(roughnessFactor, 0.36, bare * isPaint);',
        )
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(vSurf.y, 0.85, bare * isPaint) * (1.0 - soot);')
        .replace('#include <normal_fragment_maps>', BODY_NORMAL)
        .replace(
          '#include <emissivemap_fragment>',
          `if (lampLevel > 0.0) totalEmissiveRadiance += lampLevel * (lamp == 6 ? vec3(1.0, 0.11, 0.004) : diffuseColor.rgb);`,
        )
        .replace(
          '#include <lights_physical_fragment>',
          '#include <lights_physical_fragment>\nmaterial.clearcoat *= vSurf.z * (1.0 - max(max(scratch, primer), max(grime, soot)));',
        );
    };

    const glassUniforms = {
      uCrack: { value: crack },
      uWearMap: { value: wear },
      uPanes: { value: new Array<number>(PANE_COUNT).fill(0) },
      uSites: { value: Array.from({ length: PANE_COUNT * CRACKS_PER_PANE }, () => new THREE.Vector4()) },
      uSlope: { value: new Array<number>(PANE_COUNT).fill(1) },
    };
    this.glassUniforms = glassUniforms;
    this.glass = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.05,
      metalness: 0,
      transparent: true,
      opacity: 0.66,
      depthWrite: false,
    });
    this.glass.customProgramCacheKey = () => 'car-glass';
    this.glass.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, glassUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${GLASS_VERTEX_PARS}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${GLASS_VERTEX_MAIN}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${GLASS_PARS}`)
        .replace(
          '#include <color_fragment>',
          /* glsl */ `#include <color_fragment>
int pane = int(vPane + 0.5);
float broken = uPanes[pane];
float web = 0.0;
if (broken > 0.0) {
  if (broken >= 1.0) {
    if (!isShard()) discard;
    web = 0.6;
  } else {
    if (isHole(pane, broken)) discard;
    float haze = texture2D(uWearMap, vPaneUv * 2.0).b;
    web = clamp(crackWeb(pane) * (0.6 + broken) + haze * 0.3 * broken * broken, 0.0, 1.0);
  }
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.82, 0.84), web);
  diffuseColor.a = mix(diffuseColor.a, 0.95, web);
}`,
        )
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.7, web);')
        .replace(
          '#include <opaque_fragment>',
          'diffuseColor.a = clamp(diffuseColor.a + max(totalSpecular.r, max(totalSpecular.g, totalSpecular.b)), 0.0, 1.0);\n#include <opaque_fragment>',
        );
    };

    this.glassInside = new THREE.ShaderMaterial({
      uniforms: glassUniforms,
      vertexShader: `${GLASS_VERTEX_PARS}
void main() {
${GLASS_VERTEX_MAIN}
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
      fragmentShader: `${GLASS_PARS}
void main() {
  int pane = int(vPane + 0.5);
  float broken = uPanes[pane];
  // A breath of sky on clean glass, so it reads as glass at all.
  vec3 color = vec3(0.72, 0.84, 0.92);
  float alpha = 0.035 + 0.06 * smoothstep(0.7, 1.0, vPaneUv.y);
  if (broken >= 1.0) {
    if (!isShard()) discard;
    color = vec3(0.62, 0.74, 0.78);
    alpha = 0.55;
  } else if (broken > 0.0) {
    if (isHole(pane, broken)) discard;
    float web = crackWeb(pane) * (0.75 + 0.4 * broken);
    // Safety glass goes milky as it fails, but never so much that the road disappears.
    float crazed = texture2D(uWearMap, vPaneAt * 5.0).b * smoothstep(0.35, 1.0, broken) * 0.34;
    color = mix(color, vec3(0.93, 0.97, 1.0), max(web, crazed));
    alpha = clamp(alpha + web * 0.85 + crazed, 0.0, 0.92);
  }
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.a = alpha;
}`,
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
    });
  }

  dispose(): void {
    this.body.dispose();
    this.glass.dispose();
    this.glassInside.dispose();
    for (const t of this.textures) t.dispose();
  }
}
