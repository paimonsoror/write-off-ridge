import { AIR, SKY_MAP } from './film-glsl.ts';

/**
 * One small lighting model for everything solid: a soft-edged sun, fill light that differs by
 * direction, reflections out of the painted sky, and a fire's glow.
 */
export const LIGHT_PARS = /* glsl */ `
varying vec3 vFilmAt;
uniform sampler2D uSkyMap;
uniform sampler2D uGrain;
uniform sampler2D uRock;
uniform sampler2D uLeaf;
uniform vec3 uFillAbove, uFillSun, uFillAway, uFillGround, uFillCliff;
uniform float uStone;
/** Light that a sheen on scenery never quite reaches. */
uniform float uGlare;
uniform vec3 uFloor;
/** Where something burns (world), one over the square of its reach; and its colour. */
uniform vec4 uBlaze;
uniform vec3 uBlazeColor;
/** Pixels that a metre covers, a metre away. */
uniform float uPixels;
/** Depth units per texel of the shadow map, for each metre the ground runs away from the light. */
uniform float uShadowStep;
/** The space of whatever is being driven, the middle of its box there, and half the box's size. */
uniform mat4 uCar;
uniform vec3 uCarMid, uCarHalf;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
${SKY_MAP}
${AIR}
vec3 toWorld(vec3 v) { return v * mat3(viewMatrix); }

vec3 filmFill(vec3 w) {
  float side = dot(w.xz, normalize(uSunDir.xz)) * 0.5 + 0.5;
  vec3 c = mix(mix(uFillAway, uFillSun, side), uFillAbove, smoothstep(0.0, 1.0, w.y));
  c = mix(uFillGround, c, smoothstep(-0.9, 0.4, w.y));
  return c + uFillCliff * max(-w.x, 0.0);
}

/** What a shiny thing sees: the painted sky above, road below, and the warm wall of the mountain on its side. */
vec3 filmMirror(vec3 r, float rough) {
  vec3 sky = textureLod(uSkyMap, skyUv(r), 9.5 * sqrt(rough) - 1.0).rgb;
  float soft = 0.02 + rough * 0.45;
  float wall = smoothstep(-0.18, -0.5, r.x) * smoothstep(0.62 + soft, 0.45 - soft, r.y - r.x * 0.12);
  sky = mix(sky, uFillCliff * (0.55 + 0.35 * r.y), wall * step(0.001, uFillCliff.r));
  return mix(uFloor * (0.72 - 0.35 * r.y), sky, smoothstep(-soft, soft, r.y));
}

float filmShadow(float slant) {
#if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_PCF) && NUM_DIR_LIGHT_SHADOWS > 0
  if (!receiveShadow || slant <= 0.0) return 1.0;
  vec3 p = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w;
  // Ground the sun only grazes needs more slack, or it shades itself in stripes.
  p.z -= uShadowStep * (0.8 + 2.4 * min(sqrt(1.0 - slant * slant) / max(slant, 0.05), 4.0));
  vec2 edge = abs(p.xy - 0.5);
  float inside = (1.0 - smoothstep(0.46, 0.5, max(edge.x, edge.y))) * step(p.z, 1.0);
  if (inside <= 0.0) return 1.0;
  // A soft tent five texels wide in nine looks. Each look sits between texels so that the chip's own blending does the weighing.
  vec2 size = directionalLightShadows[0].shadowMapSize;
  #define LOOK(x, y) texture(directionalShadowMap[0], vec3(x, y, p.z))
  #ifdef FILM_LEAF
    // Leaves are too small and too ragged for anybody to see how soft a shadow on them is.
    return mix(1.0, LOOK(p.x, p.y), inside);
  #endif
  if (vViewPosition.z > 10.0) {
    // Farther off, one texel is less than a pixel or two: three wide in four looks will do.
    vec2 at3 = p.xy * size + 0.5;
    vec2 base3 = floor(at3);
    vec2 f3 = at3 - base3;
    base3 = (base3 - 0.5) / size;
    vec2 a3 = 3.0 - 2.0 * f3, b3 = 1.0 + 2.0 * f3;
    vec2 lo = ((2.0 - f3) / a3 - 1.0) / size + base3, hi = (f3 / b3 + 1.0) / size + base3;
    float s3 = a3.y * (a3.x * LOOK(lo.x, lo.y) + b3.x * LOOK(hi.x, lo.y)) + b3.y * (a3.x * LOOK(lo.x, hi.y) + b3.x * LOOK(hi.x, hi.y));
    return mix(1.0, s3 / 16.0, inside);
  }
  vec2 at = p.xy * size + 0.5;
  vec2 base = floor(at);
  vec2 f = at - base;
  base = (base - 0.5) / size;
  vec3 wu = vec3(4.0 - 3.0 * f.x, 7.0, 1.0 + 3.0 * f.x);
  vec3 wv = vec3(4.0 - 3.0 * f.y, 7.0, 1.0 + 3.0 * f.y);
  vec3 u = (vec3(3.0 - 2.0 * f.x, 3.0 + f.x, f.x) / wu + vec3(-2.0, 0.0, 2.0)) / size.x + base.x;
  vec3 v = (vec3(3.0 - 2.0 * f.y, 3.0 + f.y, f.y) / wv + vec3(-2.0, 0.0, 2.0)) / size.y + base.y;
  float s = wv.x * dot(wu, vec3(LOOK(u.x, v.x), LOOK(u.y, v.x), LOOK(u.z, v.x)))
    + wv.y * dot(wu, vec3(LOOK(u.x, v.y), LOOK(u.y, v.y), LOOK(u.z, v.y)))
    + wv.z * dot(wu, vec3(LOOK(u.x, v.z), LOOK(u.y, v.z), LOOK(u.z, v.z)));
  return mix(1.0, s / 144.0, inside);
#else
  return 1.0;
#endif
}

vec3 filmFire(vec3 w) {
  if (uBlazeColor.r <= 0.0) return vec3(0.0);
  vec3 to = uBlaze.xyz - vFilmAt;
  float d = dot(to, to);
  float near = 1.0 / (1.0 + d * uBlaze.w);
  return uBlazeColor * near * near * (0.35 + 0.65 * max(0.0, dot(w, to) * inversesqrt(d + 1e-4)));
}

/** How much of the sky the vehicle hides from the ground right under it, 0 to 1. The camera can't see down there, so the box has to tell. */
float underCar(out float aside) {
  aside = 99.0;
  if (vViewPosition.z > 70.0) return 0.0;
  vec3 q = abs((uCar * vec4(vFilmAt, 1.0)).xyz - uCarMid) - uCarHalf;
  aside = length(max(q.xz, 0.0));
  float out0 = max(q.x, max(q.y, q.z));
  if (out0 > 0.9) return 0.0;
  float side = length(max(q.xz, 0.0)) + min(max(q.x, q.z), 0.0);
  return (1.0 - smoothstep(-0.42, 0.26, side)) * (1.0 - smoothstep(0.04, 0.9, q.y)) * smoothstep(-0.4, -0.15, out0);
}

/** 1 where something was painted snow, in light or in shade: pale, and never warmer than white. */
float snowy(vec3 c) {
  return smoothstep(0.3, 0.46, min(c.r, min(c.g, c.b))) * (1.0 - smoothstep(0.02, 0.1, c.r - c.b));
}
const vec3 SNOW = vec3(0.86, 0.89, 0.95);

/** Sprayed-on scenery colours, brought back to what grows and what weathers. */
vec3 natural(vec3 c) {
  float l = dot(c, LUMA);
  float high = max(c.r, max(c.g, c.b));
  float green = clamp((c.g - max(c.r, c.b)) / max(c.g, 1e-3) * 1.6, 0.0, 1.0);
  c = mix(c, l * mix(vec3(0.5, 1.24, 0.34), vec3(0.8, 1.16, 0.34), smoothstep(0.08, 0.6, l)), green * 0.8);
  float orange = smoothstep(0.3, 0.75, (c.r - c.b) / max(high, 1e-3)) * (1.0 - green);
  c = mix(c, l * vec3(1.24, 0.96, 0.7), orange * 0.84);
  // Slate can be a little purple. Not that purple.
  float plum = smoothstep(0.05, 0.4, (min(c.r, c.b) - c.g) / max(high, 1e-3));
  return mix(c, l * vec3(1.02, 0.96, 1.14), plum * 0.72);
}

/** One lobe of a highlight. */
float filmLobe(float nh, float rough) {
  float a = rough * rough;
  a *= a;
  float d = nh * nh * (a - 1.0) + 1.0;
  return a / (d * d) * (0.08 / (rough + 0.12));
}

vec3 throughAir(vec3 c) {
  vec3 ray = vFilmAt - cameraPosition;
  float range = length(ray);
  return mix(c, airColor(ray / range), airBetween(ray, range));
}
`;

/** Replaces the light loops of a Lambert material. */
export const LAMBERT_LIGHT = /* glsl */ `
{
  vec3 view = normalize(vViewPosition);
  vec3 w = toWorld(normal);
  vec3 toSun = directionalLights[0].direction;
  float slant = dot(normal, toSun);
  float aside = 99.0;
  #ifdef FILM_UPRIGHT
    // Nothing that stands up can be underneath the car.
    const float under = 0.0;
  #else
    float under = underCar(aside);
  #endif
  float reached = filmShadow(slant);
  #ifdef FILM_ROAD
    // The car's own shadow tells how high it flies. All others only get in the way of seeing what lies on the road.
    reached = mix(reached, mix(0.55, 1.0, reached), smoothstep(1.0, 3.2, aside));
  #endif
  vec3 sun = directionalLights[0].color * reached * (1.0 - 0.6 * under);
  vec3 albedo = diffuseColor.rgb;
  #ifdef FILM_LEAF
    // Leaves are lit from both sides, and glow when the sun is behind them.
    float glow = max(0.0, dot(-view, toSun));
    reflectedLight.directDiffuse += sun * RECIPROCAL_PI * albedo * (0.62 * max(slant, 0.0) + 0.3 * abs(slant) + vec3(0.95, 1.0, 0.35) * (0.14 + 0.8 * glow * glow * glow));
  #else
    reflectedLight.directDiffuse += sun * RECIPROCAL_PI * albedo * max(slant, 0.0);
    #ifdef DOUBLE_SIDED
      // The sun shines through cloth.
      reflectedLight.directDiffuse += sun * RECIPROCAL_PI * albedo * 0.3 * max(-slant, 0.0);
    #endif
  #endif
  #ifdef FILM_BUSH
    reflectedLight.directDiffuse += sun * RECIPROCAL_PI * albedo * vec3(0.9, 1.0, 0.4) * 0.22 * smoothstep(-0.6, 0.4, slant);
  #endif
  reflectedLight.indirectDiffuse += (filmFill(w) * (1.0 - 0.9 * under) + filmFire(w) * 0.5) * RECIPROCAL_PI * albedo * filmShade;
  #ifdef FILM_SPARKLE
    // Snow glitters: here and there a grain mirrors the sun, for as long as you look at it from there.
    if (filmSparkle > 0.0 && vViewPosition.z < 30.0 && w.y > 0.75) {
      vec2 g = vFilmAt.xz * 9.0;
      float pick = fract(sin(dot(mod(floor(g), 512.0), vec2(12.9898, 78.233))) * 43758.5453);
      vec2 o = fract(g) - 0.25 - 0.5 * vec2(fract(pick * 91.7), fract(pick * 37.1));
      float flash = sin(pick * 628.0 + dot(normalize(vFilmAt - cameraPosition), vec3(31.0, 47.0, 23.0)));
      reflectedLight.directSpecular += sun * filmSparkle * step(0.55, fract(pick * 17.3)) * (0.5 + 2.6 * pick * pick) * smoothstep(0.9, 1.0, flash) * (1.0 - smoothstep(0.02, 0.05 + 0.1 * pick, length(o))) * (1.0 - smoothstep(9.0, 30.0, vViewPosition.z));
    }
  #endif
  if (filmGloss.x > 0.0) {
    float facing = 1.0 - max(0.0, dot(normal, view));
    float f = facing * facing;
    f = 0.03 + 0.55 * f * f * facing;
    vec3 half0 = normalize(toSun + view);
    // A low sun or moon ahead may shine off the road, but not so much that paint on it can't be read.
    vec3 shine = sun * max(slant, 0.0) * filmLobe(max(0.0, dot(normal, half0)), filmGloss.y) * filmGloss.x;
    reflectedLight.directSpecular += shine * uGlare / (uGlare + max(shine.r, max(shine.g, shine.b)));
    reflectedLight.indirectSpecular += filmMirror(toWorld(reflect(-view, normal)), filmGloss.y) * f * filmGloss.x * (1.0 - under);
  }
}
`;

/** Replaces the light loops of a standard or physical material. SUNLIGHT_IN is how much sun reaches a car's cabin. */
export const STANDARD_LIGHT = /* glsl */ `
vec3 geometryPosition = - vViewPosition;
vec3 geometryNormal = normal;
vec3 geometryViewDir = normalize(vViewPosition);
vec3 geometryClearcoatNormal = normal;
vec3 irradiance = vec3(0.0);
#ifdef USE_CLEARCOAT
  geometryClearcoatNormal = clearcoatNormal;
#endif
{
  vec3 view = geometryViewDir;
  vec3 w = toWorld(normal);
  vec3 toSun = directionalLights[0].direction;
  float slant = dot(normal, toSun);
  vec3 sun = directionalLights[0].color * filmShadow(slant) SUNLIGHT_IN;
  float lit = max(slant, 0.0);
  float facing = 1.0 - max(0.0, dot(normal, view));
  float edge = facing * facing;
  edge = edge * edge * facing;
  vec3 half0 = normalize(toSun + view);
  float nh = max(0.0, dot(normal, half0));
  vec3 fill = filmFill(w) * 1.3;
  irradiance = fill;
  // A car in flames keeps its own colour, or it would melt into the firelit rock behind it.
  vec3 fire = filmFire(w) * 0.5;
  vec3 bounce = toWorld(reflect(-view, normal));
  vec3 base = mix(material.specularColor, material.diffuseColor, material.metalness);
  #ifdef FILM_CLOTH
    // Wool and felt: light creeps round the form, warms where it turns away, and catches in the fuzz.
    float soft = smoothstep(0.45, 0.8, material.roughness);
    float round0 = clamp((slant + 0.38) / 1.38, 0.0, 1.0);
    vec3 creep = mix(vec3(lit), round0 * mix(vec3(1.0, 0.62, 0.45), vec3(1.0), smoothstep(0.0, 0.5, round0)), soft);
    float fuzz = facing * facing * facing * soft;
    reflectedLight.directDiffuse += sun * RECIPROCAL_PI * (material.diffuseContribution * creep + (0.12 + material.diffuseContribution * 0.7) * fuzz * smoothstep(-0.5, 0.5, slant));
    reflectedLight.indirectDiffuse += (fill + fire) * RECIPROCAL_PI * (material.diffuseContribution * mix(1.0, 1.08, soft) + (0.06 + material.diffuseContribution * 0.55) * fuzz);
  #else
    reflectedLight.directDiffuse += sun * RECIPROCAL_PI * lit * material.diffuseContribution;
    reflectedLight.indirectDiffuse += (fill + fire) * RECIPROCAL_PI * material.diffuseContribution;
  #endif
  reflectedLight.directSpecular += sun * lit * min(filmLobe(nh, material.roughness), 40.0) * base * 3.0;
  reflectedLight.indirectSpecular += filmMirror(bounce, material.roughness) * mix(base, max(vec3(1.0 - material.roughness), base), edge) * filmShade;
  reflectedLight.indirectSpecular += fire * base * 0.4;
  #ifdef OPAQUE
    // The one thing everybody looks at: a line of sun along every edge that turns away.
    float rim = facing * facing * facing * (0.35 + 0.65 * smoothstep(-0.4, 0.5, dot(w, normalize(vec3(uSunDir.x, 0.75, uSunDir.z)))));
    // Under a weak sun the sky draws it instead: in fog or at night the car needs its outline most.
    reflectedLight.directSpecular += max(directionalLights[0].color, uFillAbove) * rim * (0.05 + 0.16 * material.diffuseColor) * filmShade;
    // Against a fire it stands out by a cold edge.
    reflectedLight.directSpecular += uFillAbove * facing * facing * facing * min(0.2, fire.r * 0.03);
  #endif
  #ifdef USE_CLEARCOAT
    vec3 coat = geometryClearcoatNormal;
    float away = 1.0 - max(0.0, dot(coat, view));
    float gloss = away * away * away * away;
    clearcoatSpecularDirect += sun * lit * min(filmLobe(max(0.0, dot(coat, half0)), material.clearcoatRoughness), 90.0) * 0.16;
    clearcoatSpecularIndirect += (filmMirror(toWorld(reflect(-view, coat)), material.clearcoatRoughness) * (0.06 + 0.94 * gloss) + fire * gloss * 0.6) * filmShade;
  #endif
}
`;
