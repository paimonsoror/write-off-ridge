import * as THREE from 'three';
import { changeInto } from './wardrobe.ts';
import { backdropFragment, particleFragment, seaFragment, skyFragment } from './ink-backdrop.ts';

/** Uniforms every inked material shares. */
export interface InkUniforms {
  uInkMap: { value: THREE.Texture };
  /** cel, shade, hatch, scuffs */
  uInkTone: { value: THREE.Vector4 };
  /** x: printed dots, y: height of the picture in pixels, z: calm */
  uInkPrint: { value: THREE.Vector3 };
}

/** How far backdrop pictures sit in front of the sky, in depth-buffer terms: enough to find their edge. */
export const BACKDROP_STEP = 1e-6;

const VERTEX_PARS = /* glsl */ `
varying vec2 vInk;
/** Lays the pen sheet through the object along one slanted direction, so no side of a box, road or wall is edge-on to it. */
const mat3x2 INK_LAY = mat3x2(0.68, 0.36, -0.73, 0.42, 0.06, -0.83);
`;

const FRAGMENT_PARS = /* glsl */ `
varying vec2 vInk;
uniform sampler2D uInkMap;
uniform vec4 uInkTone;
uniform vec3 uInkPrint;
const vec3 INK_LUMA = vec3(0.2126, 0.7152, 0.0722);
/** Brush ink; and the adjuster's blue ballpoint, as a filter, so that it can only ever darken. */
const vec3 INK = vec3(0.004, 0.017, 0.014);
const vec3 PEN = vec3(0.1, 0.17, 0.52);

vec3 inkSun = vec3(0.0);
/** Light reaching this point, 0..1, before and after it is cut into steps. */
float inkLit = 0.0;
float inkBand = 0.0;
vec4 inkMark = vec4(0.0);
/** 1 on mirrors and chrome, which show the world and take no pen. */
float inkShine = 0.0;

#ifdef STANDARD
/** What shiny things reflect, as a sign painter would do chrome: pale sky, blue overhead, and a hard dark horizon. */
vec3 inkMirror(vec3 ray, float roughness) {
  float up = transformDirectionByInverseViewMatrix(ray, viewMatrix).y + (inkMark.b - 0.5) * 0.05;
  float soft = 0.012 + roughness * roughness * 0.5;
  vec3 low = mix(vec3(0.3, 0.27, 0.24), vec3(0.07, 0.07, 0.08), smoothstep(-0.42 - soft, -0.42 + soft, up));
  vec3 high = mix(vec3(0.86, 0.95, 1.05), vec3(0.3, 0.55, 0.98), smoothstep(0.4 - soft, 0.4 + soft, up));
  return mix(low, high, smoothstep(-soft, soft, up - 0.02));
}
#endif

#ifdef STANDARD
/** A highlight is there or it is not. */
vec3 inkGloss(vec3 c) {
  float l = dot(c, INK_LUMA);
  float w = clamp(fwidth(l), 0.03, 0.4);
  float level = 0.22 * smoothstep(0.16 - w, 0.16 + w, l) + 0.9 * smoothstep(0.9 - w, 0.9 + w, l);
  return c * mix(1.0, level / max(l, 1e-3), uInkTone.x);
}

float inkFresnel(vec3 n, vec3 v) {
  float f = 1.0 - saturate(dot(n, v));
  return f * f * f * f * f;
}

/*
 * A small lighting model in place of the physical one. Its answers are about to be cut into three
 * tones, so energy bookkeeping would be paid for and thrown away.
 */
void inkDirect(const in IncidentLight light, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cn, const in PhysicalMaterial m, inout ReflectedLight r) {
  vec3 lit = saturate(dot(n, light.direction)) * light.color;
  r.directDiffuse += lit * RECIPROCAL_PI * m.diffuseContribution;
  float h = saturate(dot(n, normalize(light.direction + v)));
  float a = pow2(pow2(m.roughness));
  r.directSpecular += inkGloss(lit * mix(m.specularColor, m.diffuseColor, m.metalness) * (0.13 * a / pow2(h * h * (a - 1.0) + 1.0)));
  #ifdef USE_CLEARCOAT
    float c = pow2(pow2(m.clearcoatRoughness));
    clearcoatSpecularDirect += inkGloss(lit * (0.0052 * c / pow2(h * h * (c - 1.0) + 1.0)));
  #endif
}

void inkAround(const in vec3 light, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cn, const in PhysicalMaterial m, inout ReflectedLight r) {
  r.indirectDiffuse += light * RECIPROCAL_PI * m.diffuseContribution;
}

void inkReflect(const in vec3 radiance, const in vec3 lacquer, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cn, const in PhysicalMaterial m, inout ReflectedLight r) {
  float f = inkFresnel(n, v);
  vec3 base = mix(m.specularColor, m.diffuseColor, m.metalness);
  #ifdef USE_CLEARCOAT
    // The lacquer does the reflecting. Twice over, red paint turns pink.
    r.indirectSpecular += radiance * base;
    clearcoatSpecularIndirect += lacquer * (0.04 + 0.4 * f);
  #else
    r.indirectSpecular += radiance * mix(base, max(vec3(1.0 - m.roughness), base), f);
  #endif
}
#undef RE_Direct
#undef RE_IndirectDiffuse
#undef RE_IndirectSpecular
#define RE_Direct inkDirect
#define RE_IndirectDiffuse inkAround
#define RE_IndirectSpecular inkReflect
#endif

#if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_PCF) && NUM_DIR_LIGHT_SHADOWS > 0
/** One filtered tap. A drawn shadow has an edge, so the soft penumbra three samples five times for would only be cut off again. */
float inkShadow(sampler2DShadow map, vec2 size, float intensity, float bias, float radius, vec4 at) {
  vec3 p = at.xyz / at.w;
  p.z += bias;
  bool isInside = p.x >= 0.0 && p.x <= 1.0 && p.y >= 0.0 && p.y <= 1.0 && p.z <= 1.0;
  float lit = texture(map, p);
  return isInside ? mix(1.0, lit, intensity) : 1.0;
}
#define INK_SHADOW inkShadow
#else
#define INK_SHADOW getShadow
#endif

/** Recolours a light so that Lambert's cosine comes out in hard steps, shadows included. */
vec3 inkCel(vec3 color, vec3 n, vec3 l) {
  float cosine = saturate(dot(n, l));
  float open = dot(color, INK_LUMA) / max(dot(inkSun, INK_LUMA), 1e-4);
  inkLit = cosine * smoothstep(0.1, 0.9, open);
  inkMark = texture2D(uInkMap, vInk);
  // Three steps, ragged by the grain of the paper and one pixel soft at any distance.
  float ragged = inkLit + (inkMark.b - 0.5) * 0.09;
  float w = clamp(fwidth(ragged), 0.004, 0.2);
  inkBand = dot(smoothstep(vec3(0.13, 0.4, 0.86) - w, vec3(0.13, 0.4, 0.86) + w, vec3(ragged)), vec3(0.36, 0.44, 0.12));
  return mix(color, inkSun * inkBand / max(cosine, 0.05), uInkTone.x);
}

/** Last touch before the light becomes a colour on paper: cool shade, pen strokes, scuffs. */
vec3 inkFinish(vec3 c) {
  float dark = 1.0 - smoothstep(0.02, 0.56, inkLit);
  float shade = 1.0 - smoothstep(0.0, 0.4, inkBand);
  // Shade is a cool wash, never mud: painted stripes stay readable in it.
  c *= mix(vec3(1.0), vec3(1.08, 1.2, 1.52), shade * uInkTone.y * INK_COOL);
  float metres = vViewPosition.z;
  float stroke = mix(inkMark.r, inkMark.g, smoothstep(5.0 / INK_SCALE, 26.0 / INK_SCALE, metres));
  float cut = 1.04 - 0.5 * dark;
  float w = clamp(fwidth(stroke) * 0.8, 0.05, 0.5);
  float near = 1.0 - smoothstep(45.0, 130.0, metres);
  float pen = smoothstep(cut - w, cut + w, stroke) * uInkTone.z * smoothstep(0.02, 0.2, dark) * near * (1.0 - inkShine) * INK_HATCH;
  if (uInkPrint.z > 0.0) pen *= mix(1.0, smoothstep(0.82, 1.0, dark) * 0.75, uInkPrint.z);
  c = mix(c, c * PEN, pen);
  if (uInkPrint.x > 0.0) {
    vec2 g = mat2(0.7071, -0.7071, 0.7071, 0.7071) * gl_FragCoord.xy * (170.0 / uInkPrint.y);
    float dotted = 1.0 - smoothstep(-0.1, 0.1, length(fract(g) - 0.5) - 0.6 * sqrt(dark));
    c = mix(c, c * vec3(0.12, 0.16, 0.4), dotted * uInkPrint.x * step(0.04, dark));
  }
  return mix(c, INK, inkMark.a * uInkTone.w * 0.6 * near * (1.0 - inkShine));
}

/** Two bars of light sliding over glass, as every comic draws it. */
float inkGlint(vec3 n) {
  vec3 r = reflect(normalize(vViewPosition), n);
  float t = fract((r.x * 0.8 + r.y * 1.7 + (vInk.x - vInk.y) * 0.4) * 0.9);
  float w = clamp(fwidth(t), 0.004, 0.05);
  return smoothstep(0.42 - w, 0.42 + w, t) * smoothstep(0.55 + w, 0.55 - w, t) + smoothstep(0.59 - w, 0.59 + w, t) * smoothstep(0.62 + w, 0.62 - w, t);
}
`;

/** Lighting code with the sun's light cut into steps. */
function celLights(source: string): string {
  const loop = source.indexOf('NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
  if (loop < 0) return source;
  // The physical model's lookup table: nothing here reads it.
  const head = source.slice(0, loop).replace(/#ifdef STANDARD(?=\s+float dotNVms)/, '#if 0');
  const body = source
    .slice(loop)
    .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tinkSun = directLight.color;')
    .replaceAll('getShadow( directionalShadowMap', 'INK_SHADOW( directionalShadowMap')
    .replace('RE_Direct( directLight,', '#if defined( OPAQUE ) || ! defined( STANDARD )\n\t\tdirectLight.color = inkCel( directLight.color, geometryNormal, directLight.direction );\n\t\t#endif\n\t\tRE_Direct( directLight,');
  return `${head}${body}`;
}

/** For the calm hand: strokes painted into the land washed out, and its colour turned down. */
const QUIET_LAND = /* glsl */ `
if (uInkPrint.z > 0.0) {
  #ifdef USE_MAP
    vec3 washed = texture2D(map, vMapUv, 3.5).rgb;
    diffuseColor.rgb *= mix(vec3(1.0), washed / max(texture2D(map, vMapUv).rgb, vec3(0.02)), 0.72 * uInkPrint.z);
  #endif
  float landGrey = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(landGrey) * vec3(1.2, 1.04, 0.86), 0.55 * uInkPrint.z);
}`;

/** Ink a lit material, on top of whatever it already does to its shader. `scale` shrinks the strokes on things seen close up. */
function inkLit(material: THREE.Material, uniforms: InkUniforms, scale: number): void {
  const before = material.onBeforeCompile;
  const ownKey = Object.hasOwn(material, 'customProgramCacheKey') ? material.customProgramCacheKey : () => before.toString();
  // Land only: signs and stripes keep every line they were painted with.
  const isLand = material.name === 'cliff' || material.name === 'ground' || material.name === 'mountain';
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n#define INK_SHEET ${(scale * 0.42).toFixed(3)}\n${VERTEX_PARS}`)
      .replace('#include <project_vertex>', '#include <project_vertex>\nvInk = INK_LAY * position * INK_SHEET;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', isLand ? `#include <map_fragment>\n${QUIET_LAND}` : '#include <map_fragment>')
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin)
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n#define INK_SCALE ${scale.toFixed(2)}\n#define INK_HATCH ${scale > 5 ? '0.55' : '1.0'}\n#define INK_COOL ${scale > 5 ? '0.45' : '1.0'}\n${FRAGMENT_PARS}`)
      .replace(
        '#include <lights_physical_fragment>',
        /* glsl */ `PhysicalMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.diffuseContribution = diffuseColor.rgb * (1.0 - metalnessFactor);
material.metalness = metalnessFactor;
material.roughness = clamp(roughnessFactor, 0.045, 1.0);
#ifdef USE_SPECULAR
  material.specularColor = vec3(0.04) * specularIntensity;
#else
  material.specularColor = vec3(0.04);
#endif
material.specularColorBlended = material.specularColor;
material.specularF90 = 1.0;
material.dispersion = 0.0;
material.dfg = vec2(0.0);
material.multiScatteringCompensation = vec3(1.0);
#ifdef USE_CLEARCOAT
  material.clearcoat = clearcoat;
  material.clearcoatRoughness = max(clearcoatRoughness, 0.045);
  material.clearcoatF0 = vec3(0.04);
  material.clearcoatF90 = 1.0;
#endif`,
      )
      .replace(
        '#include <lights_fragment_maps>',
        /* glsl */ `#if defined(STANDARD) && defined(USE_ENVMAP)
  irradiance += getIBLIrradiance(geometryNormal);
  vec3 mirrored = inkMirror(reflect(-geometryViewDir, geometryNormal), roughnessFactor) * envMapIntensity;
  radiance += mirrored;
  #ifdef USE_CLEARCOAT
    // Less sky in the lacquer keeps the paint its own colour.
    clearcoatRadiance += mirrored * 0.6;
  #endif
#else
  #include <lights_fragment_maps>
#endif`,
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `#ifdef STANDARD
  inkShine = smoothstep(0.55, 0.8, metalnessFactor) * (1.0 - smoothstep(0.3, 0.6, roughnessFactor));
#endif
#include <lights_fragment_end>`,
      )
      .replace('#include <opaque_fragment>', /* glsl */ `#if defined(OPAQUE) || !defined(STANDARD)
  outgoingLight = inkFinish(outgoingLight);
#else
  // Glass takes no pen, only the two bars of light.
  float glint = inkGlint(normal) * uInkTone.x * 0.5;
  outgoingLight = mix(outgoingLight, vec3(0.95, 0.98, 1.0), glint);
  diffuseColor.a = max(diffuseColor.a, glint);
#endif
#include <opaque_fragment>`)
      // Alpha is free on solid things. It says how much smoke or glass hides the ink behind it: none yet.
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n#ifdef OPAQUE\n  gl_FragColor.a = 0.0;\n#endif');
    const start = shader.fragmentShader.indexOf('vec3 geometryPosition = - vViewPosition;');
    if (start >= 0) shader.fragmentShader = shader.fragmentShader.slice(0, start) + celLights(shader.fragmentShader.slice(start));
  };
  material.customProgramCacheKey = () => `ink${scale}${isLand ? 'land' : ''}|${ownKey.call(material)}`;
  material.needsUpdate = true;
}

function rewrite(material: THREE.ShaderMaterial, uniforms: InkUniforms, fragmentShader: string, vertexShader = material.vertexShader): void {
  Object.assign(material.uniforms, uniforms);
  material.fragmentShader = fragmentShader;
  material.vertexShader = vertexShader;
  material.needsUpdate = true;
}

/** The game's hand-written shaders, recognised by the uniforms they read. */
function inkCustom(material: THREE.ShaderMaterial, uniforms: InkUniforms): void {
  const has = (...names: string[]): boolean => names.every((name) => name in material.uniforms);
  if (has('zenith', 'middle', 'haze', 'ground', 'sunDirection')) rewrite(material, uniforms, skyFragment);
  else if (has('deep', 'shallow', 'haze', 'sunDirection', 'time')) rewrite(material, uniforms, seaFragment);
  else if ('USE_TINT' in material.defines) {
    // Clouds and islands take a sliver of depth, so the outline pass can see where they end.
    material.depthWrite = true;
    rewrite(material, uniforms, backdropFragment, material.vertexShader.replace('p.xyww', `vec4(p.xy, p.w * ${(1 - 2 * BACKDROP_STEP).toFixed(7)}, p.w)`));
  } else if (has('uAtlas', 'uNear')) rewrite(material, uniforms, particleFragment);
  else if (!material.transparent) rewrite(material, uniforms, material.fragmentShader.replace(/}\s*$/, '  gl_FragColor.a = 0.0;\n}'));
}

function ink(material: THREE.Material, mesh: THREE.Object3D, uniforms: InkUniforms): void {
  if (!changeInto(material, 'ink')) return;
  if (material instanceof THREE.ShaderMaterial) inkCustom(material, uniforms);
  else if (material instanceof THREE.MeshLambertMaterial || material instanceof THREE.MeshStandardMaterial) {
    const isCar = material instanceof THREE.MeshStandardMaterial;
    inkLit(material, uniforms, mesh.name.startsWith('cockpit') ? 10 : isCar ? 2.4 : 1);
    // The car first: whatever it hides need not be drawn.
    if (isCar && !material.transparent && mesh.renderOrder === 0) mesh.renderOrder = -0.5;
    if (material.transparent && material.polygonOffset) {
      // Paint on the road: the ink around it shows through.
      material.blending = THREE.CustomBlending;
      material.blendSrc = THREE.SrcAlphaFactor;
      material.blendDst = THREE.OneMinusSrcAlphaFactor;
      material.blendSrcAlpha = THREE.ZeroFactor;
      material.blendDstAlpha = THREE.OneFactor;
    }
  }
}

/** Ink every material under `root` that is not inked yet. */
export function inkMaterials(root: THREE.Object3D, uniforms: InkUniforms): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const { material } = object as THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
    if (Array.isArray(material)) for (const m of material) ink(m, object, uniforms);
    else ink(material, object, uniforms);
  });
}
