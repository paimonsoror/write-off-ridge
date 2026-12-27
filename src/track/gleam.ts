import * as THREE from 'three';
import type { Vec3 } from '../shared/contract.ts';

/** How far the glow reaches around whatever it is about, metres. */
const REACH_M = 10;
const GLINTS = 14;
/** Its middle is so far above the road. */
const LIFT_M = 1.5;
const GOLD = new THREE.Color(1, 0.56, 0.06);
const HOT = new THREE.Color(1, 0.9, 0.5);

/** x, y: corner. z: 0 for the glow, otherwise which glint. */
const VERTEX = /* glsl */ `
  uniform vec3 at;
  uniform float time;
  varying vec2 vAt;
  varying float vShine;
  varying float vIsGlow;
  /** Metres above the road, near enough. */
  varying float vHigh;
  float hash(float n) { return fract(sin(n * 91.7) * 4375.5); }
  void main() {
    float which = position.z;
    vAt = position.xy;
    vIsGlow = which < 0.5 ? 1.0 : 0.0;
    vec3 middle = at;
    float size = ${REACH_M.toFixed(1)};
    vShine = 1.0;
    if (which > 0.5) {
      // Each goes round the treasure on its own, swells once, and starts somewhere else.
      float pace = time * mix(0.35, 0.7, hash(which)) + hash(which + 40.0);
      float turn = which + floor(pace) * 7.0;
      float a = hash(turn) * 6.2832;
      float away = mix(1.2, 4.4, hash(turn + 3.0));
      middle += vec3(cos(a) * away, mix(0.2, 4.4, hash(turn + 5.0)) + fract(pace) * 0.9, sin(a) * away);
      vShine = sin(fract(pace) * 3.1416);
      size = mix(0.45, 1.1, hash(turn + 9.0)) * vShine;
    }
    vec4 view = viewMatrix * vec4(middle, 1.0);
    // Toward the eye, so that the road does not cut the glow in half.
    if (which < 0.5) view.xyz *= 1.0 - min(0.5, 3.0 / max(1.0, length(view.xyz)));
    view.xy += position.xy * size;
    vHigh = which < 0.5 ? position.y * size + ${LIFT_M.toFixed(1)} : 9.0;
    gl_Position = projectionMatrix * view;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 gold;
  uniform vec3 hot;
  varying vec2 vAt;
  varying float vShine;
  varying float vIsGlow;
  varying float vHigh;
  void main() {
    float r = length(vAt);
    if (r > 1.0) discard;
    float soft = (1.0 - r) * (1.0 - r);
    // A star with four points.
    float star = max(0.0, 1.0 - r) * 0.05 / (0.03 + abs(vAt.x * vAt.y) * 9.0) + pow(1.0 - r, 7.0);
    // It runs out before it reaches the road, which would cut it off in a straight line.
    float strength = mix(min(1.0, star) * vShine, soft * 0.6 * smoothstep(0.0, 3.0, vHigh), vIsGlow);
    gl_FragColor = vec4(mix(mix(hot, gold, r) * 1.6, gold, vIsGlow), strength);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** The glow and the glitter of a pile of gold, which go wherever it goes. One draw call. */
export class Gleam {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly at = new THREE.Vector3();
  private readonly time = { value: 0 };

  constructor() {
    const positions: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= GLINTS; i++) {
      positions.push(-1, -1, i, 1, -1, i, 1, 1, i, -1, 1, i);
      index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(index);
    const material = new THREE.ShaderMaterial({
      name: 'gleam',
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { at: { value: this.at }, time: this.time, gold: { value: GOLD }, hot: { value: HOT } },
      transparent: true,
      depthWrite: false,
      // Light on top of what is there. Alpha stays as it is: looks keep things of their own in it.
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 4;
  }

  moveTo({ x, y, z }: Vec3): void {
    this.at.set(x, y, z);
  }

  /** `focus`: the car. Nothing is drawn from so far off that nobody could see it. */
  update(dtSeconds: number, focus: Vec3): void {
    this.time.value += dtSeconds;
    this.mesh.visible = Math.hypot(this.at.x - focus.x, this.at.z - focus.z) < 420;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
