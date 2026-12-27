import { CRAFT_SEA } from './craft-materials.ts';
import { AIR, SKY_MAP } from './film-glsl.ts';

/** Sky, sea and particles of the painted-light looks. They read the uniforms the game's own shaders already have. */

/** Clouds that move have a picture of their own, turned about the camera. uAdrift: how far, in whole turns, and whether there are any. */
const MOVING_CLOUDS = /* glsl */ `
uniform sampler2D uCloudMap;
uniform vec2 uAdrift;
vec3 behindClouds(vec3 color, vec3 d) {
  if (uAdrift.y < 0.5) return color;
  vec4 c = textureLod(uCloudMap, skyUv(d) + vec2(uAdrift.x, 0.0), 0.0);
  return color * (1.0 - c.a) + c.rgb;
}`;

/** Seas on the moon: place and size on a disc of radius 1. */
const SEAS = [[-0.3, 0.36, 0.34], [0.3, 0.42, 0.24], [0.14, -0.06, 0.3], [-0.44, -0.24, 0.2], [0.52, -0.24, 0.17], [-0.08, -0.6, 0.14]] as const;

/** uMoon: its size, 0 where there is none. Measured in the plane of the picture: a disc in the sky would turn into an egg toward the edges of a wide lens. */
const MOON = /* glsl */ `
uniform sampler2D uGrain;
uniform float uMoon;
vec3 withMoon(vec3 color, vec3 d) {
  vec3 m = mat3(viewMatrix) * uSunDir, v = mat3(viewMatrix) * d;
  if (uMoon <= 0.0 || m.z > -0.05 || v.z > -0.02) return color;
  vec2 q = (m.xy / m.z - v.xy / v.z) / uMoon;
  vec2 up = normalize((mat3(viewMatrix) * vec3(0.0, 1.0, 0.0)).xy + vec2(0.0, 1e-4));
  q = vec2(q.x * up.y - q.y * up.x, dot(q, up));
  float r = length(q);
  float beyond = max(0.0, r - 1.0);
  color += vec3(0.62, 0.56, 0.78) * (0.5 * exp(-beyond * 3.2) + 0.16 * exp(-beyond * 0.75));
  float soft = fwidth(r) + 0.004;
  if (r > 1.0 + soft) return color;
  vec2 torn = q + (texture2D(uGrain, q * 0.13 + 0.2).ra - 0.5) * 0.34;
  float sea = 0.0;
  ${SEAS.map(([x, y, r]) => `sea = max(sea, 1.0 - smoothstep(${(r * 0.55).toFixed(3)}, ${(r * 1.15).toFixed(3)}, length(torn - vec2(${x.toFixed(2)}, ${y.toFixed(2)}))));`).join('\n  ')}
  vec3 face = mix(vec3(2.5, 2.36, 2.02), vec3(1.42, 1.38, 1.42), sea * 0.8) * (0.9 + 0.2 * texture2D(uGrain, q * 0.31).g);
  face *= mix(0.74, 1.0, sqrt(max(0.0, 1.0 - r * r)));
  return mix(face, color, smoothstep(1.0 - soft, 1.0 + soft, r));
}`;

export const SKY_FRAGMENT = /* glsl */ `
uniform sampler2D uSkyMap;
uniform float uDisc;
${SKY_MAP}
${AIR}
${MOON}
${MOVING_CLOUDS}
varying vec3 vDirection;
void main() {
  vec3 d = normalize(vDirection);
  vec3 color = textureLod(uSkyMap, skyUv(d), 0.0).rgb;
  // In the plane of the picture too, for the same reason.
  vec3 sun = mat3(viewMatrix) * uSunDir, at = mat3(viewMatrix) * d;
  vec2 off = sun.xy / min(sun.z, -0.05) - at.xy / min(at.z, -0.05);
  float s = sun.z < -0.05 ? 1.0 - 0.5 * dot(off, off) : 0.0;
  color += uDisc * vec3(1.0, 0.86, 0.62) * (smoothstep(0.99955, 0.99975, s) * 26.0 + smoothstep(0.9965, 1.0, s) * 0.9);
  color = behindClouds(withMoon(color, d), d);
  color = mix(color, airColor(d), smoothstep(0.0, -0.03, d.y));
  gl_FragColor = vec4(color, 1.0);
}`;

/** The game's own stars, a little brighter and behind the moving clouds. Around the moon there are none: this look draws its own, and it drowns them. */
export const NIGHT_FRAGMENT = /* glsl */ `
${SKY_MAP}
${MOVING_CLOUDS}
uniform vec3 uSunDir;
varying vec3 vDirection;
varying vec3 vTint;
void main() {
  vec3 d = normalize(vDirection);
  if (dot(d, uSunDir) > 0.985) discard;
  gl_FragColor = vec4(behindClouds(vTint * 1.6, d), 1.0);
}`;

export const seaFragment = (isCraft: boolean): string => /* glsl */ `
uniform sampler2D uSkyMap;
uniform sampler2D uGrain;
uniform vec3 uSeaDeep, uSeaShallow, uSunColor, uFillAbove;
uniform float uGlitter;
uniform float time;
${SKY_MAP}
${AIR}
varying vec3 vWorld;
${isCraft ? CRAFT_SEA : ''}
void main() {
  vec3 view = vWorld - cameraPosition;
  float range = length(view);
  vec3 v = view / range;
  ${isCraft ? 'gl_FragColor = vec4(mix(craftSea(vWorld, range), airColor(v), 1.0 - exp(-range / 9000.0)), 1.0); return;' : ''}
  // Two sheets of ripples sliding over each other, and the slow drift of currents and wind.
  vec2 a = texture2D(uGrain, vWorld.xz * 0.0061 + vec2(time * 0.0042, time * 0.0019)).rg;
  vec2 b = texture2D(uGrain, vWorld.zx * 0.0237 - vec2(time * 0.0061, time * 0.0083)).rg;
  float patchy = texture2D(uGrain, vWorld.xz * 0.00043 + time * 0.0002).a;
  vec2 ripple = (a.xy + b.yx - 1.0) * vec2(0.9, 0.7);
  float calm = 1.0 / (1.0 + range * 0.0011);
  vec3 n = normalize(vec3(ripple.x * 0.16 * calm, 1.0, ripple.y * 0.16 * calm));
  float facing = max(0.0, dot(n, -v));
  float f = 1.0 - facing;
  f = 0.03 + 0.9 * f * f * f * f * f;
  vec3 bounce = reflect(v, n);
  bounce.y = abs(bounce.y) + 0.02;
  vec3 water = mix(uSeaDeep, uSeaShallow, smoothstep(0.25, 0.85, patchy * 0.75 + a.r * 0.35)) * (0.85 + 0.3 * b.r);
  vec3 color = mix(water, textureLod(uSkyMap, skyUv(normalize(bounce)), 5.0).rgb, min(f, 0.42));
  // A road of sparks toward the sun.
  float s = max(0.0, dot(normalize(bounce), uSunDir));
  float broad = pow(s, 22.0);
  vec2 far = mat2(0.8, 0.6, -0.6, 0.8) * vWorld.xz;
  float spark = texture2D(uGrain, far * vec2(0.0031, 0.0113) + time * 0.004).r * 0.55 + texture2D(uGrain, far.yx * vec2(0.0171, 0.0067) - time * 0.006).r * 0.6;
  color += uSunColor * uGlitter * (broad * 0.05 + smoothstep(0.62, 0.8, spark) * broad * 0.6);
  #ifdef CAPS
    // Breaking crests, one to a cell at most: each rises, runs a little way downwind and leaves a torn streak.
    vec2 p = vec2(vWorld.x + time * 4.0, vWorld.z) / vec2(26.0, 11.0);
    vec2 cell = mod(floor(p), 1024.0);
    float c0 = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453), c1 = fract(c0 * 57.31);
    float age = fract(time * (0.16 + 0.1 * c1) + c0);
    vec2 q = (fract(p) - vec2(0.3 + 0.4 * c1, 0.35 + 0.3 * c0)) / vec2(0.34, 0.15);
    q.y += q.x * q.x * 0.5;
    float torn = texture2D(uGrain, vWorld.xz * vec2(0.05, 0.13)).r;
    float crest = (1.0 - smoothstep(0.45, 1.0, length(q) + (torn - 0.5) * 1.1)) * smoothstep(0.0, 0.15, age) * (1.0 - smoothstep(0.3, 0.75, age)) * step(1.0 - CAPS, fract(c1 * 13.7));
    // Far out they run together into a paler sea.
    crest = mix(crest, CAPS * 0.3 * smoothstep(0.45, 0.8, a.r), smoothstep(250.0, 1300.0, range));
    color = mix(color, (uSunColor * 0.5 + uFillAbove) * 0.29, crest);
  #endif
  gl_FragColor = vec4(mix(color, airColor(v), min(0.97, 1.0 - exp(-range / 11000.0))), 1.0);
}`;

/** One vertex shader for both passes. KEEP picks the kinds it draws; the rest collapse to nothing. */
const particleVertex = (keep: string, isSoft: boolean): string => /* glsl */ `
uniform vec2 uNear;
attribute vec4 iPlace;
attribute vec4 iTint;
attribute vec4 iMotion;
attribute float iKind;
varying vec2 vAt;
varying vec2 vTurned;
varying vec4 vTint;
varying float vKind;
varying float vSeed;
varying vec4 vSpot;
void main() {
  vKind = floor(iKind + 0.5);
  if (!(${keep})) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 mv = modelViewMatrix * vec4(iPlace.xyz, 1.0);
  vec2 c = position.xy;
  vec2 offset;
  float size = iPlace.w;
  if (vKind == 1.0) {
    vec2 d = (mat3(viewMatrix) * iMotion.xyz).xy;
    float l = length(d);
    vec2 along = l > 1e-3 ? d / l : vec2(0.0, 1.0);
    offset = along * c.y * (size * 1.6 + min(l * 0.03, 0.85)) + vec2(along.y, -along.x) * c.x * size * 1.5;
  } else {
    ${isSoft ? 'size *= vKind == 0.0 ? 1.85 : 2.1;' : ''}
    float s = sin(iMotion.w);
    float k = cos(iMotion.w);
    offset = vec2(c.x * k - c.y * s, c.x * s + c.y * k) * size;
  }
  mv.xy += offset;
  gl_Position = projectionMatrix * mv;
  vAt = c * 2.0;
  vTurned = offset / max(size, 1e-4) * 2.0;
  vTint = iTint;
  if (vKind == 0.0) vTint.a *= smoothstep(uNear.x, uNear.y, -mv.z);
  // The two parts of its colour that never change make each one different.
  vSeed = fract(iTint.r * 91.7 + iTint.b * 53.1);
  vSpot = vec4(mv.xyz, size);
}`;

export const SPARK_VERTEX = particleVertex('vKind == 1.0 || vKind == 3.0', false);
export const SMOKE_VERTEX = particleVertex('vKind == 0.0 || vKind == 2.0', true);

/** White-hot specks with a tail, and glass that catches the sun. Drawn with the scene, at full sharpness. */
export const SPARK_FRAGMENT = /* glsl */ `
uniform vec3 uSunColor;
varying vec2 vAt;
varying vec4 vTint;
varying float vKind;
void main() {
  if (vKind > 2.0) {
    if (vAt.x + abs(vAt.y) * 0.8 > 0.5) discard;
    gl_FragColor = vec4(vTint.rgb * (0.4 + 2.2 * smoothstep(0.1, 0.0, abs(vAt.x - vAt.y * 0.4))) * uSunColor * 0.22 * vTint.a, vTint.a);
    return;
  }
  float across = 1.0 - abs(vAt.x);
  float along = smoothstep(-1.0, 0.7, vAt.y) * smoothstep(1.0, 0.75, vAt.y);
  float k = across * across * along * vTint.a;
  if (k < 0.01) discard;
  gl_FragColor = vec4((vTint.rgb * vec3(1.0, 0.8, 0.5) * 9.0 + vec3(14.0) * k * k) * k, k * 0.4);
}`;

/** The game's own ice, deeper and with a bright rim: it has to look like a hole in the snow, not like a stain on it. */
export const clearIce = (glaze: string): string =>
  glaze.replace('color = mix(color, fogColor', /* glsl */ `if (vSheet.y <= 0.5) {
      color = mix(color * vec3(0.3, 0.62, 0.82), ice * vec3(0.1, 0.46, 0.8), 0.55);
      float lit = smoothstep(0.0, 0.1, vSheet.x) * (1.0 - smoothstep(0.24, 0.5 + range * 0.008, vSheet.x));
      color = mix(color, vec3(1.45, 1.5, 1.55), lit * 0.9);
    }
    color = mix(color, fogColor`);

/** Smoke with a body, lit by the sun and by the fire in it; flames as a ramp of heat. Half size, against the scene's depth. */
export const SMOKE_FRAGMENT = /* glsl */ `
uniform sampler2D tDepth;
uniform sampler2D uGrain;
uniform vec2 uHalfTexel;
uniform vec3 uLens;
uniform vec3 uSunView;
uniform vec3 uUpView;
uniform vec3 uSunColor;
uniform vec3 uFillAbove, uFillGround;
uniform vec4 uBlazeView;
uniform vec3 uBlazeColor;
uniform float uPuffy;
uniform float uTime;
varying vec2 vAt;
varying vec2 vTurned;
varying vec4 vTint;
varying float vKind;
varying float vSeed;
varying vec4 vSpot;
void main() {
  float r2 = dot(vAt, vAt);
  if (r2 > 1.0) discard;
  float scene = 1.0 / (uLens.x + (1.0 - texture2D(tDepth, gl_FragCoord.xy * uHalfTexel).x) * uLens.y);
  float gap = scene + vSpot.z;
  float meets = smoothstep(0.0, vSpot.w * 0.7 + 0.08, gap);
  if (meets <= 0.0) discard;
  vec2 at = vAt * 0.21 + vec2(vSeed * 7.3, vSeed * 3.1);
  vec4 g = texture2D(uGrain, at);
  if (vKind > 1.0) {
    // Flame: tongues that sway and tear off as they climb.
    vec2 f = vTurned;
    float rise = vSeed * 9.0 + uTime * 0.55;
    float sway = texture2D(uGrain, vec2(f.x * 0.05 + vSeed * 3.0, f.y * 0.06 - rise * 0.8)).r - 0.5;
    f.x += sway * (1.1 + f.y);
    float lick = texture2D(uGrain, vec2(f.x * 0.17 + vSeed * 5.0, f.y * 0.065 - rise)).r;
    float body = 1.0 - length(vec2(f.x * (1.25 + 0.45 * f.y), f.y + 0.05));
    float life = clamp(vTint.a * 1.6, 0.0, 1.0);
    float heat = clamp(body * 1.5 + (lick - 0.56) * 2.6, 0.0, 1.0) * smoothstep(0.0, 0.25, body) * life * meets;
    if (heat < 0.01) discard;
    vec3 fire = vec3(3.2, 0.42, 0.04) * heat + vec3(4.4, 2.0, 0.16) * heat * heat + vec3(2.2, 2.6, 0.5) * heat * heat * heat * heat;
    // Tissue paper: three sheets, cut with scissors.
    if (uPuffy > 0.5) {
      float cut = heat * 1.5;
      float w = fwidth(cut) + 0.02;
      float a = smoothstep(0.16, 0.16 + w, cut), b = smoothstep(0.5, 0.5 + w, cut), c = smoothstep(0.9, 0.9 + w, cut);
      if (a < 0.02) discard;
      gl_FragColor = vec4(mix(mix(vec3(1.9, 0.38, 0.12), vec3(2.6, 1.15, 0.22), b), vec3(3.2, 2.5, 0.95), c) * a, a);
      return;
    }
    // Gas burns blue.
    if (vTint.b > vTint.r) fire = vTint.rgb * (heat + heat * heat * 4.0) * 3.0;
    gl_FragColor = vec4(fire * smoothstep(0.0, 0.2, heat), smoothstep(0.05, 0.6, heat) * 0.55);
    return;
  }
  float strength = clamp(vTint.a * 2.1, 0.0, 1.0);
  float lump = g.r * 0.65 + texture2D(uGrain, at * 2.7 + 0.31).r * 0.35;
  float dense = (1.0 - r2) * 1.35 - (1.0 - lump) * mix(1.75, 1.15, strength);
  float cover = smoothstep(0.0, mix(0.55, 0.3, uPuffy), dense + 0.12 * strength) * strength * meets;
  if (cover < 0.004) discard;
  // A ball facing us, roughened by its own lumps.
  vec3 n = normalize(vec3(vTurned * 0.95 + (vec2(g.r, g.a) - 0.5) * 1.5, sqrt(1.0 - r2) + 0.15));
  float slant = dot(n, uSunView);
  float lit = smoothstep(-0.45, 0.9, slant) * (0.55 + 0.6 * lump);
  // Thin smoke in front of the sun lights up.
  float through = max(0.0, -uSunView.z) * (1.0 - cover) * 0.8;
  float up = dot(n, uUpView) * 0.5 + 0.5;
  vec3 albedo = vTint.rgb * 0.92 + 0.012;
  // Wadding: never quite black, and full of fibres.
  albedo = mix(albedo, mix(albedo, vec3(dot(albedo, vec3(0.333))) * 0.8 + 0.12, 0.8) * (0.8 + 0.4 * g.g), uPuffy);
  vec3 light = uSunColor * 0.31830989 * (lit + through) + mix(uFillGround, uFillAbove, up) * 0.31830989;
  vec3 toFire = uBlazeView.xyz - vSpot.xyz;
  float d = dot(toFire, toFire);
  float near = 1.0 / (1.0 + d * uBlazeView.w * 2.2);
  light += uBlazeColor * near * near * (0.5 + 0.5 * dot(n, toFire * inversesqrt(d + 1e-3))) * 0.5;
  gl_FragColor = vec4((albedo * light + uBlazeColor * near * near * near * 0.02) * cover, cover);
}`;
