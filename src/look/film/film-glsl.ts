/** Shader pieces that the painted sky, the materials and the sea share, so that all of them agree about the air. */

/** Directions to the sky picture and back. Half of its height goes to the lowest eighth of the sky. */
export const SKY_MAP = /* glsl */ `
vec2 skyUv(vec3 d) {
  return vec2(atan(d.x, -d.z) * 0.15915494 + 0.5, sqrt(clamp(d.y * 0.98 + 0.02, 0.0, 1.0)));
}
vec3 skyRay(vec2 uv) {
  float y = (uv.y * uv.y - 0.02) / 0.98;
  float a = (uv.x - 0.5) * 6.2831853;
  float r = sqrt(max(0.0, 1.0 - y * y));
  return vec3(sin(a) * r, y, -cos(a) * r);
}
`;

export const AIR = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uHazeSun;
uniform vec3 uHazeAway;
/** Share per metre at the camera's height, one over the metres it thins with height. */
uniform vec2 uHaze;
/** Colour of the air in a direction: warm toward the sun. */
vec3 airColor(vec3 d) {
  float s = dot(d, uSunDir) * 0.5 + 0.5;
  s *= s;
  return mix(uHazeAway, uHazeSun, s * s * 0.9 + 0.08);
}
/** How much air lies between the camera and a point. It pools below: far slopes sink into it, peaks stand clear. */
float airBetween(vec3 ray, float range) {
  float t = clamp(ray.y * uHaze.y, -1.3, 3.0);
  float g = abs(t) < 0.01 ? 1.0 : (1.0 - exp(-t)) / t;
  return 1.0 - exp(-range * uHaze.x * g);
}
`;
