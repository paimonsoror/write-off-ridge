import * as THREE from 'three';
import { CRAFT_DETAIL, CRAFT_PARS, ENAMEL } from './craft-materials.ts';
import { LAMBERT_LIGHT, LIGHT_PARS, STANDARD_LIGHT } from './film-light.ts';
import type { FilmKind } from './moods.ts';

/** What a surface is made of, as far as this look cares. */
export type Role = 'road' | 'ground' | 'cliff' | 'flank' | 'leaf' | 'bush' | 'plain' | 'body' | 'cloth' | 'cabin' | 'glass';

type Shader = THREE.WebGLProgramParametersWithUniforms;

const VERTEX_PARS = 'varying vec3 vFilmAt;';
/** World position from the view position: works for instances, bones and all. */
const VERTEX_MAIN = 'vFilmAt = mvPosition.xyz * mat3(viewMatrix) + cameraPosition;';

/** Colour and shape of each kind of scenery. They may change diffuseColor, normal, filmGloss (strength, roughness) and filmShade. */
const DETAIL: Partial<Record<Role, { color: string; shape: string }>> = {
  road: {
    color: /* glsl */ `
      vec4 paved = texture2D(uFilmRoad, vMapUv);
      vec4 grit = texture2D(uGrain, vFilmAt.xz * 0.62);
      float drift = texture2D(uGrain, vFilmAt.xz * 0.011).a;
      diffuseColor.rgb *= paved.rgb * (0.8 + 0.42 * grit.g) * (0.86 + 0.28 * drift);
      filmGloss = vec2(0.45 - 0.3 * grit.g, 0.5);`,
    shape: 'normal = normalize(normal + vec3((grit.g - 0.5) * 0.22, 0.0, (grit.r - 0.5) * 0.12) * (1.0 - smoothstep(6.0, 40.0, vViewPosition.z)));',
  },
  ground: {
    color: /* glsl */ `
      vec4 turf = texture2D(uGrain, vFilmAt.xz * 0.31 + vFilmAt.yy * 0.17);
      float drift = texture2D(uGrain, vFilmAt.xz * 0.017).a;
      vec3 soil = natural(diffuseColor.rgb);
      float white = snowy(diffuseColor.rgb);
      float blades = mix(0.5, turf.b, 1.0 - smoothstep(20.0, 110.0, vViewPosition.z));
      diffuseColor.rgb = mix(soil * vec3(0.5, 0.56, 0.52), soil * vec3(1.32, 1.24, 1.0), blades * 0.75 + drift * 0.3) * (0.82 + 0.36 * turf.r);
      diffuseColor.rgb = mix(diffuseColor.rgb, SNOW * (0.93 + 0.1 * turf.r), white);`,
    shape: 'normal = normalize(normal + (1.0 - 0.75 * white) * (viewMatrix * vec4((turf.b - 0.5) * 0.5, 0.0, (turf.r - 0.5) * 0.5, 0.0)).xyz * (1.0 - smoothstep(10.0, 70.0, vViewPosition.z)));',
  },
  cliff: {
    color: /* glsl */ `
      vec2 face = vMapUv * vec2(0.74, 0.5);
      vec4 bed = texture2D(uRock, face);
      vec4 chip = texture2D(uRock, vMapUv * vec2(1.9, 1.6) + 0.37);
      float drift = texture2D(uGrain, vMapUv * vec2(0.11, 0.16)).a;
      float white = snowy(diffuseColor.rgb);
      vec3 stone = natural(diffuseColor.rgb);
      // The drawn bands are far apart in tone. Real beds are cousins.
      stone = mix(stone, stone / max(dot(stone, LUMA), 0.02) * 0.3, 0.5);
      stone *= mix(vec3(0.86, 0.92, 1.04), vec3(1.1, 1.0, 0.9), drift);
      diffuseColor.rgb = stone * (0.42 + 0.72 * bed.b + 0.34 * (chip.b - 0.4)) * mix(0.62, 1.0, bed.a) * (0.72 + 0.56 * drift);
      filmShade = mix(0.5, 1.0, bed.a) * (0.5 + 0.75 * bed.b);
      // Snow lies over the ledges and fills whatever is under it.
      diffuseColor.rgb = mix(diffuseColor.rgb, SNOW * (0.94 + 0.1 * drift), white);
      filmShade = mix(filmShade, 1.0, white);`,
    shape: /* glsl */ `
      {
        vec3 w = toWorld(normal);
        vec3 along = normalize(vec3(-w.z, 0.0, w.x) + 1e-4);
        vec2 slope = (bed.rg - 0.5) * 2.0 + (chip.rg - 0.5) * 1.1;
        slope *= 1.0 - 0.82 * white;
        w = normalize(w + along * slope.x + cross(along, w) * slope.y);
        normal = normalize((viewMatrix * vec4(w, 0.0)).xyz);
      }`,
  },
  flank: {
    color: /* glsl */ `
      vec3 up0 = toWorld(normalize(vNormal));
      float steep = smoothstep(0.86, 0.6, up0.y);
      vec4 trees = texture2D(uLeaf, vFilmAt.xz * 0.034);
      vec4 stands = texture2D(uGrain, vFilmAt.xz * 0.0041);
      vec4 bed = texture2D(uRock, vec2(vFilmAt.x + vFilmAt.z, vFilmAt.y * 2.0) * 0.021);
      float white = snowy(diffuseColor.rgb);
      vec3 land = natural(diffuseColor.rgb);
      float l = dot(land, LUMA);
      float wood = smoothstep(0.4, 0.56, stands.r + (0.12 - l) * 0.9) * (1.0 - steep) * (1.0 - white);
      vec4 turf = texture2D(uGrain, vFilmAt.xz * 0.23);
      float close = 1.0 - smoothstep(25.0, 130.0, vViewPosition.z);
      float blades = mix(0.5, turf.b, close);
      float lush = texture2D(uGrain, vFilmAt.xz * 0.019 + 0.4).r;
      land *= mix(vec3(0.62, 0.8, 0.9), vec3(1.12, 1.04, 0.86), smoothstep(0.3, 0.7, lush * 0.6 + stands.g * 0.1 + stands.a * 0.35));
      vec3 meadow = mix(land * vec3(0.5, 0.58, 0.5), land * vec3(1.3, 1.22, 1.0), blades * 0.7 + stands.a * 0.35) * (0.82 + 0.36 * turf.r);
      vec3 crowns = mix(vec3(0.022, 0.05, 0.018), vec3(0.1, 0.15, 0.035), trees.b * 0.8 + trees.a * 0.35);
      diffuseColor.rgb = mix(mix(meadow, crowns, wood), land * (0.45 + 0.75 * bed.b), steep);
      diffuseColor.rgb = mix(diffuseColor.rgb, SNOW * (0.86 + 0.24 * bed.b), white);
      filmShade = mix(1.0, 0.45 + 0.7 * trees.b, wood);`,
    shape: /* glsl */ `
      {
        vec3 w = up0;
        w = normalize(w + vec3(trees.r - 0.5, 0.0, trees.g - 0.5) * 1.8 * wood + vec3(turf.b - 0.5, 0.0, turf.r - 0.5) * 0.5 * close);
        normal = normalize((viewMatrix * vec4(w, 0.0)).xyz);
      }`,
  },
  leaf: {
    color: /* glsl */ `
      {
        // One drawn leaf is a hand of narrow ones, each with its own point. Bark and dead fronds stay whole.
        float across = vCorner.y / max(vCorner.x + vCorner.y, 1e-3) * 4.0;
        float fine = fwidth(across);
        float own = fract(sin(floor(across) * 12.9898 + floor(vLeaf) * 4.137) * 437.58);
        float along = vCorner.z / (0.62 + 0.38 * own);
        float rim = abs(fract(across) - 0.5) * 2.0;
        if (diffuseColor.g > diffuseColor.r * 1.05 && fine < 0.9 && rim > 1.04 - along * along) discard;
        diffuseColor.rgb = natural(diffuseColor.rgb) * (0.86 + 0.5 * own) * (1.0 - 0.35 * smoothstep(0.55, 0.0, rim) * step(fine, 0.4));
      }`,
    shape: '',
  },
  bush: {
    color: /* glsl */ `
      vec3 w0 = toWorld(normalize(vNormal));
      vec3 an = abs(w0);
      vec2 tuft = an.y > max(an.x, an.z) ? vFilmAt.xz : an.x > an.z ? vFilmAt.zy : vFilmAt.xy;
      vec4 leaves = texture2D(uLeaf, tuft * 0.27);
      // Rocks share the bushes' material. They are the ones that are not green.
      float leafy = step(diffuseColor.r, diffuseColor.g);
      // Ragged at the rim, where leaves stick out.
      if (leafy * (0.5 - dot(normalize(vNormal), normalize(vViewPosition))) > leaves.b * 0.9) discard;
      vec4 bed = texture2D(uRock, tuft * 0.4);
      float white = snowy(diffuseColor.rgb);
      leafy *= 1.0 - white;
      vec3 green = natural(diffuseColor.rgb);
      diffuseColor.rgb = mix(green * (0.45 + 0.8 * bed.b), green * mix(vec3(0.3, 0.4, 0.4), vec3(1.6, 1.45, 1.0), leaves.b * 0.75 + leaves.a * 0.3), leafy);
      diffuseColor.rgb = mix(diffuseColor.rgb, SNOW, white);
      filmShade = mix(0.9, 0.35 + 0.8 * leaves.b, leafy);`,
    shape: 'normal = normalize(normal + (1.0 - 0.8 * white) * vec3(mix(bed.rg, leaves.rg, leafy) - 0.5, 0.0) * mix(1.1, 1.7, leafy));',
  },
  plain: {
    color: /* glsl */ `
      #ifdef USE_MAP
        diffuseColor *= texture2D(map, vMapUv);
      #endif
      {
        float high = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
        float low = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
        // Grey things are metal or stone and take a sheen; painted ones a little gloss.
        filmGloss = vec2(0.35 + 0.65 * (1.0 - smoothstep(0.05, 0.25, (high - low) / max(high, 0.01))), 0.42);
        filmGloss.x *= step(snowy(diffuseColor.rgb), 0.5);
      }`,
    shape: '',
  },
};

const DECLARE = 'vec2 filmGloss = vec2(0.0, 0.5);\nfloat filmShade = 1.0;\n';

const CHEAP_MATERIAL = /* glsl */ `
PhysicalMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.diffuseContribution = diffuseColor.rgb * (1.0 - metalnessFactor);
material.metalness = metalnessFactor;
material.roughness = clamp(roughnessFactor, 0.06, 1.0);
material.specularColor = vec3(0.04);
material.specularColorBlended = material.specularColor;
material.specularF90 = 1.0;
#ifdef USE_CLEARCOAT
  material.clearcoat = clearcoat;
  material.clearcoatRoughness = max(clearcoatRoughness, 0.045);
  material.clearcoatF0 = vec3(0.04);
  material.clearcoatF90 = 1.0;
#endif`;

function applyLambert(shader: Shader, role: Role, isCraft: boolean): void {
  const { color, shape } = (isCraft ? CRAFT_DETAIL[role] : DETAIL[role]) ?? DETAIL.plain!;
  const f = shader.fragmentShader;
  shader.fragmentShader = f
    .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${role === 'road' ? 'uniform sampler2D uFilmRoad;\n' : ''}${LIGHT_PARS}${isCraft ? CRAFT_PARS : ''}`)
    .replace('#include <map_fragment>', DECLARE)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${color}`)
    .replace('#include <normal_fragment_maps>', shape)
    .replace('#include <lights_fragment_begin>', LAMBERT_LIGHT)
    .replace('#include <lights_fragment_end>', '')
    .replace('reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;', 'throughAir(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance);')
    .replace('#include <fog_fragment>', '');
}

function applyStandard(shader: Shader, role: Role, isCraft: boolean): void {
  let f = shader.fragmentShader.replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${LIGHT_PARS}`);
  // A cabin has its own copy of the light loops, with the roof in the sun's way.
  const from = f.indexOf('vec3 geometryPosition = - vViewPosition;');
  const isRoofed = from >= 0;
  const light = STANDARD_LIGHT.replace('SUNLIGHT_IN', isRoofed ? '* throughGlass(directionalLights[0].direction)' : '');
  if (isRoofed) f = `${f.slice(0, from)}${light}${f.slice(f.indexOf('#include <lights_fragment_maps>'))}`;
  else f = f.replace('#include <lights_fragment_begin>', light);
  f = f
    .replace('#include <map_fragment>', DECLARE)
    .replace('#include <lights_physical_fragment>', isCraft && (role === 'body' || role === 'cloth') ? CHEAP_MATERIAL + ENAMEL : CHEAP_MATERIAL)
    .replace('#include <lights_fragment_maps>', '')
    .replace('#include <lights_fragment_end>', '')
    .replace('#include <fog_fragment>', '')
    .replace('#include <clearcoat_normal_fragment_begin>', 'vec3 clearcoatNormal = nonPerturbedNormal;');
  if (role === 'body') {
    f = `uniform vec3 uGapPaint;\n${f}`;
    // Gaps between panels are 8 mm wide, less when seen from the side. Thinner than a pixel they would break into dashes, so they fade instead.
    f = f.replace('PhysicalMaterial material;', `{
  float gap = step(0.94, vSurf.x) * step(max(diffuseColor.r, diffuseColor.g), 0.003);
  float wide = 0.008 * uPixels / vViewPosition.z * abs(dot(normal, normalize(vViewPosition)));
  diffuseColor.rgb = mix(diffuseColor.rgb, uGapPaint * mix(0.9, 0.42, smoothstep(0.4, 1.0, wide)), gap * (1.0 - smoothstep(1.3, 3.2, wide)));
}
PhysicalMaterial material;`);
  }
  if (role === 'glass') {
    f = f.replace('#include <opaque_fragment>', /* glsl */ `
      {
        // Dark from outside, bright wherever it mirrors the sky.
        float edge = 1.0 - max(0.0, dot(normal, geometryViewDir));
        diffuseColor.a = clamp(diffuseColor.a + edge * edge * edge * 0.5, 0.0, 1.0);
      }
      #include <opaque_fragment>`);
  }
  // Nothing on a car is far enough off to need more than this.
  f = f.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n#ifdef OPAQUE\ngl_FragColor.rgb = throughAir(gl_FragColor.rgb);\n#endif');
  shader.fragmentShader = f;
}

/** Everything a lit material needs to join this look, on top of whatever it already does to its shader. */
export function filmShader(shader: Shader, role: Role, uniforms: Record<string, THREE.IUniform>, kind: FilmKind): void {
  const isCraft = kind === 'tabletop';
  Object.assign(shader.uniforms, uniforms);
  const isLambert = shader.fragmentShader.includes('#define LAMBERT');
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
    .replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX_MAIN}`);
  if (role === 'leaf' && !isCraft) {
    shader.vertexShader = `varying vec3 vCorner;\nflat varying float vLeaf;\n${shader.vertexShader}`.replace(
      VERTEX_MAIN,
      `${VERTEX_MAIN}\nint corner = gl_VertexID % 3;\nvCorner = vec3(corner == 0, corner == 1, corner == 2);\nvLeaf = float(gl_VertexID / 3);`,
    );
  }
  if (isLambert) applyLambert(shader, role, isCraft);
  else applyStandard(shader, role, isCraft);
  if (role === 'leaf' && !isCraft) shader.fragmentShader = `#define FILM_LEAF\nvarying vec3 vCorner;\nflat varying float vLeaf;\n${shader.fragmentShader}`;
  if (role === 'bush') shader.fragmentShader = `#define FILM_BUSH\n${shader.fragmentShader}`;
  if (role === 'cloth') shader.fragmentShader = `#define FILM_CLOTH\n${shader.fragmentShader}`;
}

/** Works out what something is. */
export function roleOf(material: THREE.Material, mesh: THREE.Mesh): Role {
  if (material instanceof THREE.MeshStandardMaterial) {
    if (mesh.name.startsWith('cockpit')) return 'cabin';
    if (mesh.name === 'ride-rider') return 'cloth';
    return material.transparent ? 'glass' : 'body';
  }
  const { map, side, transparent, name } = material as THREE.MeshLambertMaterial;
  if (transparent) return 'plain';
  if (name === 'road') return map && isPale(map) ? 'plain' : 'road';
  const known = NAMED[name];
  if (known) return known;
  const image = map?.image as { width: number; height: number } | undefined;
  if (image) return image.width === 1024 && image.height === 2048 && !isPale(map!) ? 'road' : 'plain';
  return side === THREE.DoubleSide ? 'leaf' : 'plain';
}

/** Names the track gives its materials. Anything else is judged by its colours. */
const NAMED: Partial<Record<string, Role>> = { ground: 'ground', cliff: 'cliff', mountain: 'flank', leaf: 'leaf', plant: 'bush' };

/** Snow on the road? */
function isPale(map: THREE.Texture): boolean {
  const ctx = (map.image as HTMLCanvasElement).getContext?.('2d');
  if (!ctx) return false;
  const [r = 0, , b = 0] = ctx.getImageData(300, 700, 1, 1).data;
  return b > r + 12 || r > 190;
}
