import * as THREE from 'three';
import type { CourseSpec } from '../track/course-spec.ts';
import type { Course } from '../track/layout.ts';

/**
 * A rainbow you can reach. From afar it stands across the valley as rainbows do, the same size
 * wherever you are; but its left foot never leaves the one spot on the road, so it draws in as you
 * come, until its end is seven metres wide and you are through it. Several sheets, one behind the
 * other, give that end some depth. It sizes itself by the camera and needs no updates.
 */
const VERTEX = /* glsl */ `
  uniform vec3 foot;
  uniform vec3 across;
  uniform vec3 along;
  uniform float slope;
  varying float vBand;
  varying float vRise;
  varying vec3 vWorld;
  varying float vSize;
  void main() {
    float away = distance(cameraPosition.xz, foot.xz);
    float radius = clamp(away * 0.5, 64.0, 1100.0);
    float width = max(7.0, radius * 0.085);
    float r = radius - position.y * width;
    vec3 middle = foot + across * (radius - width * 0.5);
    float a = position.x;
    // The sheets part only near the ground, where you go through them.
    float part = mix(0.06, 1.0, 1.0 - smoothstep(4.0, 34.0, sin(a) * r)) * step(cos(a), 0.0);
    // Each sheet stands on its own bit of the hill.
    vWorld = middle + across * cos(a) * r + vec3(0.0, sin(a) * r + position.z * part * slope, 0.0) + along * position.z * part;
    vBand = position.y;
    vRise = sin(a) * r;
    vSize = radius;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 fogColor;
  uniform float sea;
  uniform float strength;
  varying float vBand;
  varying float vRise;
  varying vec3 vWorld;
  varying float vSize;
  vec3 band(float t) {
    vec3 c = mix(vec3(1.0, 0.12, 0.1), vec3(1.0, 0.42, 0.04), smoothstep(0.06, 0.24, t));
    c = mix(c, vec3(1.0, 0.85, 0.08), smoothstep(0.22, 0.4, t));
    c = mix(c, vec3(0.2, 0.85, 0.22), smoothstep(0.4, 0.56, t));
    c = mix(c, vec3(0.08, 0.5, 1.0), smoothstep(0.56, 0.74, t));
    return mix(c, vec3(0.5, 0.2, 0.95), smoothstep(0.74, 0.92, t));
  }
  void main() {
    if (vWorld.y < sea) discard;
    float edge = smoothstep(0.0, 0.14, vBand) * (1.0 - smoothstep(0.86, 1.0, vBand));
    // Brightest where it touches down; you can see through it anywhere.
    float touch = 1.0 - smoothstep(0.0, 26.0, vRise);
    float far = smoothstep(150.0, 900.0, vSize);
    vec3 color = mix(band(vBand), fogColor, 0.08 + 0.22 * far) * (1.0 + 0.5 * touch);
    // It melts into the road rather than standing on it.
    float melt = far > 0.0 ? 1.0 : smoothstep(0.0, 4.5, vRise);
    gl_FragColor = vec4(color, edge * melt * strength * (0.75 + 0.65 * touch));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const SHEETS = [-15, -9, -3, 3, 9];
const STEPS = 72;

export function buildRainbow({ spec, line, flank }: Course, at: NonNullable<CourseSpec['land']['rainbow']>): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const positions: number[] = [];
  const index: number[] = [];
  for (const along of SHEETS) {
    for (let i = 0; i <= STEPS; i++) for (const band of [0, 1]) positions.push(Math.PI * (1.06 - (1.12 * i) / STEPS), band, along);
    const first = positions.length / 3 - (STEPS + 1) * 2;
    for (let i = 0; i < STEPS; i++) {
      const a = first + i * 2;
      index.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  const f = line.frame(at[0]);
  const flat = Math.hypot(f.tangent.x, f.tangent.z);
  const foot = line.point(at[0], at[1]);
  const material = new THREE.ShaderMaterial({
    name: 'rainbow',
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      foot: { value: new THREE.Vector3(foot.x, foot.y, foot.z) },
      along: { value: new THREE.Vector3(f.tangent.x / flat, 0, f.tangent.z / flat) },
      slope: { value: f.tangent.y / flat },
      across: { value: new THREE.Vector3(-f.tangent.z / flat, 0, f.tangent.x / flat) },
      fogColor: { value: new THREE.Color(spec.sky.haze) },
      sea: { value: flank.sea },
      strength: { value: 0.24 },
    },
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 3;
  return mesh;
}
