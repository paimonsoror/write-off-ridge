import type { Role } from './film-materials.ts';

/**
 * The scale model: everything rebuilt on a table from card, foam, flock and wool by somebody with
 * time on their hands and a claim to settle. Same light as the film look, other materials.
 */
export const CRAFT_PARS = /* glsl */ `
/** The few colours of card and flock in the box. */
vec3 crafted(vec3 c) {
  float l = dot(c, LUMA);
  float high = max(c.r, max(c.g, c.b));
  float green = clamp((c.g - max(c.r, c.b)) / max(c.g, 1e-3) * 2.2, 0.0, 1.0);
  float orange = smoothstep(0.25, 0.6, (c.r - c.b) / max(high, 1e-3)) * (1.0 - green);
  c = mix(c, mix(vec3(0.1, 0.33, 0.24), vec3(0.47, 0.78, 0.44), smoothstep(0.02, 0.55, l)), green * 0.92);
  return mix(c, mix(vec3(0.66, 0.2, 0.15), vec3(0.95, 0.68, 0.46), smoothstep(0.06, 0.5, l)), orange * 0.9);
}
/** Fibres in card. */
float paper(vec2 at) {
  vec4 g = texture2D(uGrain, at);
  return 0.9 + 0.12 * g.g + 0.1 * (g.r - 0.5);
}
`;

export const CRAFT_DETAIL: Partial<Record<Role, { color: string; shape: string }>> = {
  road: {
    color: /* glsl */ `
      vec4 paved = texture2D(uFilmRoad, vMapUv);
      float line = smoothstep(0.2, 0.42, max(paved.r, paved.g));
      vec4 fibre = texture2D(uGrain, vFilmAt.xz * 0.9);
      diffuseColor.rgb = mix(vec3(0.12, 0.125, 0.17) * (0.86 + 0.28 * fibre.g), paved.rgb * vec3(1.15, 1.1, 1.0), line) * (0.94 + 0.12 * fibre.r);
      filmGloss = vec2(0.12, 0.7);`,
    shape: '',
  },
  ground: {
    color: /* glsl */ `
      // Static grass: short, dense, sprinkled by hand.
      vec4 flock = texture2D(uGrain, vFilmAt.xz * 0.85 + vFilmAt.yy * 0.3);
      vec4 clump = texture2D(uLeaf, vFilmAt.xz * 0.23);
      float close = 1.0 - smoothstep(18.0, 90.0, vViewPosition.z);
      diffuseColor.rgb = crafted(diffuseColor.rgb) * (0.86 + close * (0.34 * (flock.g - 0.45) + 0.3 * (clump.b - 0.35)) + 0.2 * texture2D(uGrain, vFilmAt.xz * 0.02).a);
      filmShade = 0.9 + 0.2 * clump.b * close;`,
    shape: 'normal = normalize(normal + (viewMatrix * vec4(clump.r - 0.5, 0.0, clump.g - 0.5, 0.0)).xyz * 0.55 * close);',
  },
  cliff: {
    color: /* glsl */ `
      // Sheets of foam board, one on another, with the odd sheet of corrugated card.
      float sheets = vMapUv.y * 7.0;
      float sheet = floor(sheets);
      float within = fract(sheets);
      float own = fract(sin(sheet * 12.9898) * 43758.5453);
      float fine = fwidth(sheets);
      float near = 1.0 - smoothstep(0.2, 0.7, fine);
      float white = snowy(diffuseColor.rgb);
      vec3 card = crafted(diffuseColor.rgb);
      card = mix(card, vec3(0.93, 0.72, 0.52), own * own * 0.45);
      float edge = smoothstep(0.0, 0.09 + fine, within) * smoothstep(1.0, 0.93 - fine, within);
      float flute = 0.0;
      // Only high up: near the road a zigzag passes for a barrier.
      if (own > 0.84 && sheet > 5.0) {
        // Two layers of fluting between three of liner.
        float layer = fract(within * 2.0);
        float along = vMapUv.x * 190.0 + step(0.5, within) * 1.7;
        flute = smoothstep(0.3, 0.12, abs(layer - 0.5 - 0.3 * sin(along)) / (1.0 + 0.9 * abs(cos(along))));
        flute = max(flute, smoothstep(0.36, 0.42, abs(layer - 0.5)));
        card = mix(vec3(0.62, 0.42, 0.27), vec3(0.76, 0.54, 0.35), mix(0.8, flute, near * smoothstep(1.4, 0.5, fwidth(along))));
      }
      diffuseColor.rgb = card * paper(vMapUv * vec2(1.6, 0.8)) * mix(1.0, 0.55 + 0.45 * edge, near);
      filmShade = mix(1.0, 0.7 + 0.3 * edge, near);
      // Cotton wool along the ledges.
      diffuseColor.rgb = mix(diffuseColor.rgb, SNOW * 1.04, white);
      filmShade = mix(filmShade, 1.0, white);`,
    shape: '',
  },
  flank: {
    color: /* glsl */ `
      // Contours cut from board, like an architect's model of a hillside.
      float sheets = vFilmAt.y * 0.2;
      float fine = fwidth(sheets);
      float within = fract(sheets);
      float edge = smoothstep(0.0, 0.1 + fine, within) * (1.0 - 0.6 * smoothstep(0.8, 1.0, within));
      float own = fract(sin(floor(sheets) * 7.13) * 317.7);
      vec4 flock = texture2D(uGrain, vFilmAt.xz * 0.4);
      diffuseColor.rgb = crafted(diffuseColor.rgb) * (0.9 + 0.16 * own) * (0.9 + 0.2 * flock.g) * mix(0.58 + 0.42 * edge, 0.9, smoothstep(0.25, 0.8, fine));`,
    shape: '',
  },
  leaf: { color: 'diffuseColor.rgb = crafted(diffuseColor.rgb) * paper(vFilmAt.xz * 0.7 + vFilmAt.yy);', shape: '' },
  bush: {
    color: /* glsl */ `
      // Pom-poms.
      vec3 an = abs(toWorld(normalize(vNormal)));
      vec2 tuft = an.y > max(an.x, an.z) ? vFilmAt.xz : an.x > an.z ? vFilmAt.zy : vFilmAt.xy;
      vec4 yarn = texture2D(uLeaf, tuft * 0.62);
      float woolly = step(diffuseColor.r, diffuseColor.g);
      #ifdef FILM_CROWN
        woolly = max(woolly, step(diffuseColor.g, diffuseColor.b) * step(0.2, diffuseColor.r));
      #endif
      if (woolly * (0.42 - dot(normalize(vNormal), normalize(vViewPosition))) > yarn.b * 0.8) discard;
      diffuseColor.rgb = mix(crafted(diffuseColor.rgb) * mix(paper(tuft), 0.62 + 0.7 * yarn.b, woolly), SNOW, snowy(diffuseColor.rgb));
      filmShade = mix(1.0, 0.6 + 0.55 * yarn.b, woolly);`,
    shape: 'normal = normalize(normal + vec3(yarn.rg - 0.5, 0.0) * 1.2 * woolly);',
  },
  lane: { color: '#ifdef USE_MAP\n  diffuseColor *= texture2D(map, vMapUv);\n#endif\ndiffuseColor.rgb *= paper(vFilmAt.xz * 0.7);', shape: '' },
  plain: {
    color: /* glsl */ `
      #ifdef USE_MAP
        diffuseColor *= texture2D(map, vMapUv);
      #endif
      diffuseColor.rgb *= paper(vFilmAt.xy * 0.6 + vFilmAt.zz * 0.6);
      filmGloss = vec2(0.22, 0.45);`,
    shape: '',
  },
};

/** Brush-painted enamel on everything that rolls: thick, even, a little lumpy, and hardly metallic. */
export const ENAMEL = /* glsl */ `
#ifdef OPAQUE
  material.roughness = clamp(material.roughness, 0.3, 0.8);
  material.metalness *= 0.45;
  material.diffuseContribution = diffuseColor.rgb * (1.0 - material.metalness) * 1.12;
  #ifdef USE_CLEARCOAT
    material.clearcoatRoughness = max(material.clearcoatRoughness, 0.2);
  #endif
#endif
`;

/** The backdrop: a painted cloth, and a soft-box that only shiny things see. */
export const CRAFT_CLEAR = /* glsl */ `
void main() {
  vec3 d = skyRay(vUv);
  float up = max(d.y, 0.0);
  float azimuth = atan(d.x, -d.z);
  float elevation = asin(clamp(d.y, -1.0, 1.0));
  float cloth = 0.985 + 0.03 * fbm(vec2(azimuth * 60.0, elevation * 60.0));
  float brush = fbm(vec2(azimuth * 5.0, elevation * 34.0)) - 0.5;
  vec3 color = mix(uLow, uMiddle, smoothstep(0.0, 0.24, up + brush * 0.05));
  color = mix(color, uZenith, smoothstep(0.2, 0.8, up + brush * 0.12)) * cloth;
  float lamp = smoothstep(0.0, 0.03, 0.3 - abs(elevation - 1.02)) * smoothstep(0.0, 0.08, 0.75 - abs(mod(azimuth - 1.0 + 9.42477796, 6.2831853) - 3.14159265));
  gl_FragColor = vec4(color + vec3(2.6, 2.5, 2.3) * lamp, 1.0);
}`;

/** Wadding on strings. */
export const CRAFT_HEAP = /* glsl */ `
uniform float uHung;
void main() {
  vec3 d = skyRay(vUv);
  vec2 q = inHeap(atan(d.x, -d.z), asin(clamp(d.y, -1.0, 1.0)));
  gl_FragColor = vec4(0.0);
  if (abs(q.x) > uHeap.z + 0.7 || q.y < -0.4) return;
  // Two threads each. Nobody painted them out.
  float threads = smoothstep(0.0011, 0.0004, abs(abs(q.x) - uHeap.z * 0.525) * uHeap.w) * step(0.5, q.y) * 0.8 * uHung;
  vec4 sum = vec4(uCloudShade * 0.72, 1.0) * threads;
  if (q.y < 1.7) {
    float t = heap(q);
    float fibres = fbm(q * vec2(26.0, 20.0) + uSeed) - 0.5;
    float cover = smoothstep(0.0, 0.07, t + fibres * 0.12);
    if (cover > 0.004) {
      const float E = 0.08;
      vec2 slope = vec2(heap(q + vec2(E, 0.0)) - t, heap(q + vec2(0.0, E)) - t) / E;
      vec3 n = normalize(vec3(-slope * 0.6 + fibres * 0.5, 1.0));
      float lit = smoothstep(-0.7, 0.9, dot(n, normalize(vec3(0.45, 0.8, 0.45))));
      sum = mix(sum, vec4(mix(uCloudShade, uCloudLit, lit), 1.0), cover);
    }
  }
  gl_FragColor = sum;
}`;

/** Hills of cut card, each with a little shade behind it. */
export const CRAFT_LAND = /* glsl */ `
void main() {
  vec3 d = skyRay(vUv);
  float azimuth = atan(d.x, -d.z);
  float elevation = asin(clamp(d.y, -1.0, 1.0));
  float cloth = 0.985 + 0.03 * fbm(vec2(azimuth * 60.0, elevation * 60.0));
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 3; i++) {
    float k = float(i);
    float rise = (0.085 - k * 0.026) * smoothstep(0.3, 0.7, noise(vec2(azimuth * 1.3 + k * 5.3 + 2.0, k * 3.0)));
    rise = rise * (0.7 + 0.5 * noise(vec2(azimuth * 9.0 + k * 9.0, k))) - 0.002;
    float edge = smoothstep(0.0009, -0.0009, elevation - rise);
    sum = mix(sum, vec4(0.0, 0.0, 0.0, 1.0), smoothstep(0.012, 0.0, elevation - rise) * (1.0 - edge) * 0.22);
    sum = mix(sum, vec4(mix(uLandLit, uLand, k * 0.5) * cloth, 1.0), edge);
  }
  gl_FragColor = sum;
}`;

/** Rows of cut-paper waves on a sheet of blue card. */
export const CRAFT_SEA = /* glsl */ `
vec3 craftSea(vec3 at, float range) {
  float size = 14.0;
  float row = at.x / size + at.z * 0.012;
  float k = floor(row);
  float bob = sin(at.z * 0.09 + k * 2.1 + time * 0.55) * 0.18 + abs(sin(at.z * 0.21 + k * 1.3 + time * 0.2)) * 0.2;
  float f = row + bob;
  float fine = fwidth(f);
  float within = fract(f);
  float own = fract(sin(floor(f) * 91.7) * 473.5);
  vec3 card = mix(uSeaDeep, uSeaShallow, 0.25 + 0.5 * own);
  float near = 1.0 - smoothstep(0.12, 0.45, fine);
  card *= mix(1.0, 0.78 + 0.22 * smoothstep(0.0, 0.3, within), near);
  card = mix(card, vec3(0.9, 0.97, 0.94), smoothstep(0.93 - fine, 0.95, within) * near * 0.85);
  return card * (0.92 + 0.16 * texture2D(uGrain, at.xz * 0.03).g) * (uSunColor * 0.16 + 0.42);
}
`;
