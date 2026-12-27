import * as THREE from 'three';
import { DECAL } from '../../track/textures.ts';
import { CRAFT_DETAIL, CRAFT_PARS, ENAMEL } from './craft-materials.ts';
import { LAMBERT_LIGHT, LIGHT_PARS, STANDARD_LIGHT } from './film-light.ts';
import type { FilmKind } from './moods.ts';

/** What a surface is made of, as far as this look cares. */
export type Role = 'road' | 'ground' | 'cliff' | 'crag' | 'flank' | 'leaf' | 'bush' | 'crown' | 'lane' | 'marks' | 'works' | 'falls' | 'plain' | 'body' | 'cloth' | 'cabin' | 'glass' | 'neon';

type Shader = THREE.WebGLProgramParametersWithUniforms;

const VERTEX_PARS = 'varying vec3 vFilmAt;';
/** World position from the view position: works for instances, bones and all. */
const VERTEX_MAIN = 'vFilmAt = mvPosition.xyz * mat3(viewMatrix) + cameraPosition;';

/** 1 inside any of these pictures on the sheet of road paint. */
const onSheet = (...keys: (keyof typeof DECAL)[]): string =>
  keys.map((key) => {
    const [u0, v0, u1, v1] = DECAL[key].map((n) => n.toFixed(3));
    return `step(${u0}, vMapUv.x) * step(vMapUv.x, ${u1}) * step(${v0}, vMapUv.y) * step(vMapUv.y, ${v1})`;
  }).join(' + ');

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
      diffuseColor.rgb = mix(diffuseColor.rgb, SNOW * (0.93 + 0.1 * turf.r), white);
      filmSparkle = white;`,
    shape: 'normal = normalize(normal + (1.0 - 0.75 * white) * (viewMatrix * vec4((turf.b - 0.5) * 0.5, 0.0, (turf.r - 0.5) * 0.5, 0.0)).xyz * (1.0 - smoothstep(10.0, 70.0, vViewPosition.z)));',
  },
  cliff: {
    color: /* glsl */ `
      // The sheet starts afresh on every piece of wall. Beds of rock run level through the whole hill.
      vec2 wall = abs(toWorld(normalize(vNormal)).y) > 0.72 ? vFilmAt.xz / 9.0 : vec2(vMapUv.x, vFilmAt.y / 6.0);
      vec4 bed = texture2D(uRock, wall * vec2(0.74, 0.5));
      vec4 chip = texture2D(uRock, wall * vec2(1.9, 1.6) + 0.37);
      float drift = texture2D(uGrain, wall * vec2(0.11, 0.16)).a;
      float white = snowy(diffuseColor.rgb);
      vec3 stone = natural(diffuseColor.rgb);
      // The drawn bands are far apart in tone. Real beds are cousins.
      stone = mix(stone, stone / max(dot(stone, LUMA), 0.02) * 0.3, 0.5);
      stone *= mix(vec3(0.86, 0.92, 1.04), vec3(1.1, 1.0, 0.9), drift);
      diffuseColor.rgb = stone * (0.42 + 0.72 * bed.b + 0.34 * (chip.b - 0.4)) * mix(0.62, 1.0, bed.a) * (0.72 + 0.56 * drift) * uStone;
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
      float petals = 0.0;
      #ifdef FILM_CROWN
        // Trees in flower are pink. Bark is that colour too, but dark.
        petals = (1.0 - leafy) * step(diffuseColor.g, diffuseColor.b) * step(0.2, diffuseColor.r);
        leafy += petals;
      #endif
      // Ragged at the rim, where leaves stick out.
      if (leafy * (0.5 - dot(normalize(vNormal), normalize(vViewPosition))) > leaves.b * 0.9) discard;
      vec4 bed = texture2D(uRock, tuft * 0.4);
      float white = snowy(diffuseColor.rgb);
      leafy *= 1.0 - white;
      vec3 green = mix(natural(diffuseColor.rgb), diffuseColor.rgb, petals);
      diffuseColor.rgb = mix(green * (0.45 + 0.8 * bed.b), green * mix(mix(vec3(0.3, 0.4, 0.4), vec3(0.62, 0.45, 0.55), petals), mix(vec3(1.6, 1.45, 1.0), vec3(1.3, 1.3, 1.25), petals), leaves.b * 0.75 + leaves.a * 0.3), leafy);
      diffuseColor.rgb = mix(diffuseColor.rgb, SNOW, white);
      filmShade = mix(0.9, 0.35 + 0.8 * leaves.b, leafy);`,
    shape: 'normal = normalize(normal + (1.0 - 0.8 * white) * vec3(mix(bed.rg, leaves.rg, leafy) - 0.5, 0.0) * mix(1.1, 1.7, leafy));',
  },
  // Warnings stay as painted. Cracks, patches and old skid marks step back: whatever is bold on a road has to be a hazard.
  marks: {
    color: /* glsl */ `
      #ifdef USE_MAP
        vec4 mark = texture2D(map, vMapUv);
        mark.a *= 1.0 - 0.66 * min(1.0, ${onSheet('crack', 'crackWide', 'patch', 'resurfaced')}) - 0.45 * (${onSheet('skid')});
        diffuseColor *= mark;
      #endif`,
    shape: '',
  },
  // Painted ground that brings its own wet or frosty shine.
  lane: { color: '#ifdef USE_MAP\n  diffuseColor *= texture2D(map, vMapUv);\n#endif\nfilmSparkle = snowy(diffuseColor.rgb);', shape: '' },
  // Concrete and steel too big to be bare: rain has run down them for years.
  works: {
    color: /* glsl */ `
      #ifdef USE_MAP
        diffuseColor *= texture2D(map, vMapUv);
      #endif
      {
        vec3 faces = abs(toWorld(normalize(vNormal)));
        bool isLevel = faces.y > max(faces.x, faces.z);
        vec2 on = isLevel ? vFilmAt.xz : faces.x > faces.z ? vFilmAt.zy : vFilmAt.xy;
        float high = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
        float grey = 1.0 - smoothstep(0.25, 0.6, (high - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b))) / max(high, 0.01));
        float isClose = 1.0 - smoothstep(30.0, 140.0, vViewPosition.z);
        float runs = texture2D(uGrain, on * (isLevel ? vec2(0.12) : vec2(0.21, 0.035))).a;
        float speck = texture2D(uGrain, on * 0.55).g;
        diffuseColor.rgb *= mix(1.0, (0.66 + 0.62 * runs) * (0.86 + 0.28 * speck), grey * isClose);
        filmGloss = vec2(0.6 * grey * (1.0 - 0.6 * runs), 0.42) * step(snowy(diffuseColor.rgb), 0.5);
      }`,
    shape: '',
  },
  // Falling water: clear where it is thin, white where it breaks, and no edge anywhere.
  falls: {
    color: /* glsl */ `
      {
        vec4 thin = texture2D(map, vMapUv);
        // Whole steps down the sheet only, or it would jump each time its scroll starts over.
        vec4 broken = texture2D(map, vMapUv * vec2(0.71, 2.0) + vec2(0.17, 0.0));
        float foam = smoothstep(0.3, 1.0, thin.r * thin.a) * 0.6 + smoothstep(0.3, 1.0, broken.r * broken.a) * 0.5;
        float across = abs(fract(vMapUv.x) - 0.5) * 2.0;
        diffuseColor.rgb *= mix(vec3(0.3, 0.5, 0.55), vec3(0.95), foam);
        diffuseColor.a = (0.42 + 0.58 * foam) * (1.0 - smoothstep(0.35 + 0.45 * foam, 1.0, across));
        filmGloss = vec2(0.5, 0.3);
      }`,
    shape: '',
  },
  plain: {
    color: /* glsl */ `
      #ifdef USE_MAP
        diffuseColor *= texture2D(map, vMapUv);
      #else
        // Blue paint under a warm sun multiplies out to grey. An eye would still call it blue.
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.6, 1.12, 1.75), smoothstep(0.35, 0.8, (diffuseColor.b - diffuseColor.r) / max(diffuseColor.b, 0.01)) * (1.0 - smoothstep(0.25, 0.6, diffuseColor.b)));
      #endif
      {
        float high = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
        float low = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
        // Grey things are metal or stone and take a sheen; painted ones a little gloss.
        filmGloss = vec2(0.35 + 0.65 * (1.0 - smoothstep(0.05, 0.25, (high - low) / max(high, 0.01))), 0.42);
        filmGloss.x *= step(snowy(diffuseColor.rgb), 0.5);
        #ifdef DOUBLE_SIDED
          // Thin enough to be seen from behind: cloth and feathers.
          filmGloss.x = 0.0;
        #endif
      }`,
    shape: '',
  },
};

/** The walls beside a jump: many times larger than a cliff, so their beds wander and lose their chips with distance. They keep more of the paint they came with. */
DETAIL.crag = {
  color: DETAIL.cliff!.color
    .replace('vec4 bed =', 'wall += (texture2D(uGrain, wall * 0.037).ra - 0.5) * vec2(0.6, 0.35);\n      vec4 bed =')
    .replace('float drift =', 'chip = mix(chip, vec4(0.5, 0.5, 0.4, 0.5), smoothstep(20.0, 80.0, vViewPosition.z));\n      float drift =')
    .replace('vec3 stone = natural(diffuseColor.rgb);', 'vec3 stone = mix(natural(diffuseColor.rgb), diffuseColor.rgb, 0.4);')
    .replace('vec2(0.74, 0.5)', 'vec2(0.5, 0.3)'),
  shape: DETAIL.cliff!.shape,
};

/** Dark strips thinner than two pixels or so would break into dashes, so far off they take on the colour next to them. */
const CLOSE_GAPS = /* glsl */ `
#ifdef USE_COLOR
// 1 is what comes in for a part that has no such strips.
if (aBeside.w != 0.0 && aBeside.w < 0.5) {
  // A gap is a groove about a centimetre across. How much of that shows depends on how its panel stands to the camera, and its own walls don't say.
  bool isGap = aBeside.w < 0.0;
  bool isKnown = isGap && dot(aFacing.xyz, aFacing.xyz) > 0.5;
  vec3 outward = isKnown ? normalize(normalMatrix * aFacing.xyz) : normalize(transformedNormal);
  float wide = (isGap ? 0.01 : aBeside.w) * abs(dot(outward, normalize(mvPosition.xyz))) * uPixels / max(0.1, -mvPosition.z);
  float closed = isGap ? 1.0 - smoothstep(4.0, 9.0, wide) : 1.0 - smoothstep(1.8, 3.6, wide);
  vColor.rgb = mix(vColor.rgb, aBeside.rgb * (isGap ? mix(1.0, 0.6, smoothstep(0.9, 2.6, wide)) : mix(0.94, 0.55, smoothstep(0.5, 2.0, wide))), closed);
  // Until it is dented, light runs straight across it.
  float even = isKnown ? closed * (1.0 - smoothstep(0.0, 0.06, aWear)) : 0.0;
  vNormal = normalize(mix(vNormal, outward, even));
  // Nor does its bottom lie in shadow. This only moves where the shadow is looked up: the corner itself is placed by now.
  transformed += aFacing.xyz * 0.025 * even;
  transformedNormal = vNormal;
  // Between two painted panels it carries their stripes on, too.
  if (isGap && aBeside.w > -0.75 && closed > 0.5) {
    vSurf.z = 1.0;
    if (isKnown) vBodyNormal = aFacing.xyz;
  }
}
#endif`;

const DECLARE = 'vec2 filmGloss = vec2(0.0, 0.5);\nfloat filmShade = 1.0;\nfloat filmSparkle = 0.0;\n';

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
  const kind = role === 'crown' ? 'bush' : role;
  const { color, shape } = (isCraft ? CRAFT_DETAIL[kind] : undefined) ?? DETAIL[kind] ?? DETAIL.plain!;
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

/** Letters of a neon sign: bright, but not so much that the film curve bleaches their colour. The light around them does the rest. */
const NEON_FACE = '1.0';

/** Everything a lit material needs to join this look, on top of whatever it already does to its shader. */
export function filmShader(shader: Shader, role: Role, uniforms: Record<string, THREE.IUniform>, kind: FilmKind): void {
  if (!shader.fragmentShader.includes('#include <shadowmap_pars_fragment>')) {
    // Lamps and lightning need no light. They only have to outshine paper in the sun.
    shader.fragmentShader = `#define FILM_LOOK\n${shader.fragmentShader.replace('#include <opaque_fragment>', `outgoingLight *= ${role === 'neon' ? NEON_FACE : 1.6};\n#include <opaque_fragment>`)}`;
    return;
  }
  const isCraft = kind === 'tabletop';
  Object.assign(shader.uniforms, uniforms);
  const isLambert = shader.fragmentShader.includes('#define LAMBERT');
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
    .replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX_MAIN}`);
  if (role === 'body') shader.vertexShader = `attribute vec4 aBeside;\nattribute vec4 aFacing;\nuniform float uPixels;\n${shader.vertexShader}`.replace(VERTEX_MAIN, `${VERTEX_MAIN}\n${shader.vertexShader.includes('vBodyNormal') ? CLOSE_GAPS : ''}`);
  // Ledges would cut a fall seen from the side to pieces. This moves it nearer without moving it on the screen, and only at a distance: up close, a car has to be able to come out of one.
  if (role === 'falls') shader.vertexShader = shader.vertexShader.replace(VERTEX_MAIN, `${VERTEX_MAIN}\ngl_Position = projectionMatrix * vec4(mvPosition.xyz * (1.0 - min(0.04, 1.8 / max(1.0, -mvPosition.z))), 1.0);`);
  if (role === 'leaf' && !isCraft) {
    shader.vertexShader = `varying vec3 vCorner;\nflat varying float vLeaf;\n${shader.vertexShader}`.replace(
      VERTEX_MAIN,
      `${VERTEX_MAIN}\nint corner = gl_VertexID % 3;\nvCorner = vec3(corner == 0, corner == 1, corner == 2);\nvLeaf = float(gl_VertexID / 3);`,
    );
  }
  if (isLambert) applyLambert(shader, role, isCraft);
  else applyStandard(shader, role, isCraft);
  // For materials that know better how much they shine: after color_fragment they may set filmGloss themselves.
  shader.fragmentShader = `#define FILM_LOOK\n${shader.fragmentShader}`;
  if (role === 'leaf' && !isCraft) shader.fragmentShader = `#define FILM_LEAF\nvarying vec3 vCorner;\nflat varying float vLeaf;\n${shader.fragmentShader}`;
  if (role === 'bush' || role === 'crown') shader.fragmentShader = `#define FILM_BUSH\n${role === 'crown' ? '#define FILM_CROWN\n' : ''}${shader.fragmentShader}`;
  if (role === 'road' || role === 'lane' || role === 'marks') shader.fragmentShader = `#define FILM_ROAD\n${shader.fragmentShader}`;
  if (role === 'ground' || role === 'lane') shader.fragmentShader = `#define FILM_SPARKLE\n${shader.fragmentShader}`;
  if (role === 'leaf' || role === 'cliff' || role === 'crag' || role === 'flank' || role === 'bush' || role === 'crown') shader.fragmentShader = `#define FILM_UPRIGHT\n${shader.fragmentShader}`;
  if (role === 'cloth') shader.fragmentShader = `#define FILM_CLOTH\n${shader.fragmentShader}`;
}

/** Works out what something is. */
export function roleOf(material: THREE.Material, mesh: THREE.Mesh): Role {
  if (material instanceof THREE.MeshStandardMaterial) {
    if (mesh.name.startsWith('cockpit')) return 'cabin';
    if (mesh.name === 'ride-rider') return 'cloth';
    return material.transparent ? 'glass' : 'body';
  }
  const { map, transparent, name } = material as THREE.MeshLambertMaterial;
  if (name === 'lamp' && map) return 'neon';
  const known = NAMED[name || mesh.name];
  if (known) return known;
  if (transparent) return 'plain';
  if (name === 'road') return map && isPale(map) ? 'lane' : 'road';
  const image = map?.image as { width: number; height: number } | undefined;
  if (image) return image.width === 1024 && image.height === 2048 && !isPale(map!) ? 'road' : 'plain';
  return 'plain';
}

/** Names the track gives its materials, and the jumps their meshes. Only these get grain, veins or bark: anything else is paint, metal or cloth. */
const NAMED: Partial<Record<string, Role>> = { ground: 'ground', plain: 'ground', cliff: 'cliff', mountain: 'flank', leaf: 'leaf', plant: 'bush', crown: 'crown', 'ploughed-lane': 'lane', 'road-paint': 'marks', waterfall: 'falls', landmark: 'works', 'ground rock': 'crag', 'ground soil': 'ground', 'ground slab': 'works' };

/** Snow on the road? */
function isPale(map: THREE.Texture): boolean {
  const ctx = (map.image as HTMLCanvasElement).getContext?.('2d');
  if (!ctx) return false;
  const [r = 0, , b = 0] = ctx.getImageData(300, 700, 1, 1).data;
  return b > r + 12 || r > 190;
}
