/** Fragment shaders that replace the game's own for sky, sea, clouds and particles. Same uniforms, drawn by hand. */

const HELPERS = /* glsl */ `
uniform sampler2D uInkMap;
uniform vec4 uInkTone;
const vec3 INK_LUMA = vec3(0.2126, 0.7152, 0.0722);
`;

const OUTPUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.a = 0.0;
`;

/** Flat washes of blue with brushed edges, and a sun with a drawn rim. */
export const skyFragment = /* glsl */ `
${HELPERS}
uniform vec3 zenith;
uniform vec3 middle;
uniform vec3 haze;
uniform vec3 ground;
uniform vec3 sunDirection;
varying vec3 vDirection;
void main() {
  vec3 d = normalize(vDirection);
  // Long lazy brush strokes: the bands wander, and fray a little.
  float h = d.y + (texture2D(uInkMap, vec2(d.x * 0.4 + d.z * 0.23, d.y * 1.6)).b - 0.5) * 0.05 * smoothstep(0.03, 0.2, d.y);
  float w = clamp(fwidth(h), 0.0005, 0.1);
  const vec3 LOW = vec3(0.045, 0.105, 0.18);
  const vec3 HIGH = vec3(0.28, 0.42, 0.6);
  float steps = dot(smoothstep(LOW - w, LOW + w, vec3(h)) + smoothstep(HIGH - w, HIGH + w, vec3(h)), vec3(1.0));
  float smoothH = clamp(d.y, 0.0, 1.0);
  float bandH = steps < 3.0 ? steps * 0.062 : 0.186 + (steps - 3.0) * 0.17;
  h = mix(d.y, mix(bandH, smoothH, 0.25), uInkTone.x * step(0.0, d.y));
  vec3 color = mix(haze, middle, smoothstep(0.0, 0.2, h));
  color = mix(color, zenith, smoothstep(0.14, 0.78, h));
  color = mix(color, ground, smoothstep(0.0, -0.12, d.y));
  float sun = max(dot(d, sunDirection), 0.0);
  float glow = pow(sun, 7.0) * 0.16 + pow(sun, 90.0) * 0.35;
  glow = mix(glow, dot(smoothstep(vec3(0.8985, 0.9745, 0.9942), vec3(0.9015, 0.9755, 0.9948), vec3(sun)), vec3(0.1, 0.14, 0.3)), uInkTone.x);
  color += vec3(1.0, 0.86, 0.6) * glow;
  color += vec3(1.0, 0.95, 0.82) * smoothstep(0.9988, 0.9990, sun) * 6.0;
  gl_FragColor = vec4(color, 1.0);
  ${OUTPUT}
}`;

/** Clouds and headlands: three tones of paper. */
export const backdropFragment = /* glsl */ `
${HELPERS}
varying vec3 vTint;
varying vec3 vDirection;
void main() {
  float l = dot(vTint, INK_LUMA);
  // The light steps are for clouds; a hill that far off is one flat wash.
  float isCloud = step(0.66, vTint.r / max(vTint.b, 1e-3));
  float q = 0.34 + 0.2 * step(0.44, l) + (0.24 * step(0.6, l) + 0.2 * step(0.72, l)) * isCloud;
  gl_FragColor = vec4(vTint * mix(1.0, q / max(l, 1e-3), 0.75 * uInkTone.x), 1.0);
  ${OUTPUT}
}`;

/** Three flat blues, a pen line along each swell and white flecks where the sun catches. */
export const seaFragment = /* glsl */ `
${HELPERS}
uniform vec3 deep;
uniform vec3 shallow;
uniform vec3 haze;
uniform vec3 sunDirection;
uniform float time;
varying vec3 vWorld;
float wave(vec2 p) {
  return sin(p.x * 0.031 + time * 0.5) * sin(p.y * 0.043 - time * 0.4)
    + 0.6 * sin(p.x * 0.083 + p.y * 0.06 + time * 0.8) * sin(p.y * 0.11 - p.x * 0.05);
}
void main() {
  vec3 view = vWorld - cameraPosition;
  float range = length(view);
  vec3 v = view / range;
  vec4 paper = texture2D(uInkMap, vWorld.xz * 0.011);
  float w = wave(vWorld.xz) + 2.0 * (texture2D(uInkMap, vWorld.zx * 0.0037 + time * 0.0012).b - 0.5);
  float smoothTone = clamp(0.5 + 0.18 * w - range / 9000.0, 0.0, 1.0);
  float ragged = w + (paper.b - 0.5) * 0.9;
  float fade = 1.0 - smoothstep(250.0, 1500.0, range);
  float crisp = clamp(fwidth(ragged), 0.02, 1.5);
  float a = smoothstep(-0.35 - crisp, -0.35 + crisp, ragged);
  float b = smoothstep(0.5 - crisp, 0.5 + crisp, ragged);
  float flatTone = clamp(0.3 + 0.2 * a + 0.24 * b - range / 9000.0, 0.0, 1.0);
  vec3 color = mix(deep, shallow, mix(smoothTone, flatTone, uInkTone.x));
  // The line that follows a crest.
  float crest = 1.0 - smoothstep(0.0, 0.05 + crisp * 0.8, abs(ragged - 0.5));
  color = mix(color, deep * 0.22, crest * 0.6 * fade * uInkTone.x);
  vec3 reflected = reflect(v, normalize(vec3(w * 0.03, 1.0, w * 0.025)));
  float glint = pow(max(dot(reflected, sunDirection), 0.0), 60.0);
  color += vec3(1.0, 0.9, 0.7) * mix(glint * 0.7 * step(0.45, w), 0.8 * step(0.22, glint) * smoothstep(0.85, 0.9, ragged), uInkTone.x);
  color = mix(color, haze, 1.0 - exp(-range / 3600.0));
  gl_FragColor = vec4(color, 1.0);
  ${OUTPUT}
}`;

/** Smoke as cut-out puffs with a pen line round them; flames and sparks in flat colours. */
export const particleFragment = /* glsl */ `
${HELPERS}
uniform sampler2D uAtlas;
varying vec2 vUv;
varying vec4 vTint;
varying float vKind;
void main() {
  vec4 t = texture2D(uAtlas, vUv);
  float strength = clamp(vTint.a, 0.0, 1.0);
  float a = t.a * strength;
  if (a < 0.003) discard;
  vec3 color = vTint.rgb * t.rgb;
  float w = clamp(fwidth(t.a) * 1.2, 0.02, 0.5);
  float drawn = a;
  if (vKind < 0.5) {
    // A puff burns away from its edge instead of going see-through. The outline pass inks the cloud as a whole.
    float gone = mix(0.7, 0.12, smoothstep(0.0, 0.45, strength));
    drawn = smoothstep(gone - w, gone + w, t.a) * (0.68 + 0.28 * smoothstep(0.03, 0.3, strength));
    color = vTint.rgb * mix(0.62, 1.3, smoothstep(0.7, 0.73, t.r));
  } else if (vKind > 1.5 && vKind < 2.5) {
    float core = t.a * strength * 1.5;
    drawn = smoothstep(0.24 - w, 0.24 + w, core);
    color = core > 0.62 ? vec3(1.0, 0.86, 0.3) : core > 0.4 ? vec3(1.0, 0.44, 0.03) : vec3(0.8, 0.09, 0.01);
  } else if (vKind < 1.5) {
    drawn = smoothstep(0.3 - w, 0.3 + w, t.a) * strength;
    color = mix(vTint.rgb, vec3(1.0, 0.93, 0.6), step(0.72, t.a));
  }
  color = mix(vTint.rgb * t.rgb, color, uInkTone.x);
  a = mix(a, drawn, uInkTone.x);
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  float cover = vKind < 0.5 || vKind > 1.5 ? 1.0 : mix(0.8, 1.0, uInkTone.x);
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * cover);
}`;
