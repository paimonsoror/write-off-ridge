import * as THREE from 'three';
import type { CourseSpec } from '../track/course-spec.ts';

/** Seen from this far, whatever the fog; between the other two the thing itself takes over. */
const SEEN_M = 230;
const GONE_M = [66, 36] as const;
/** Held in front of what carries it, so that nothing of it is in the way. */
const AHEAD_M = 0.9;

const VERTEX = /* glsl */ `
  attribute vec3 at;
  attribute vec3 toward;
  /** How bright, and whether it goes on shining close by. */
  attribute vec2 power;
  varying vec2 vAt;
  varying float vGlow;
  void main() {
    vec3 out_ = cameraPosition - at;
    float range = length(out_);
    vec4 view = viewMatrix * vec4(at + out_ / range * ${AHEAD_M.toFixed(1)}, 1.0);
    view.xy += position.xy * (0.5 + 0.017 * range);
    vAt = position.xy;
    float near = mix(smoothstep(${GONE_M[1].toFixed(1)}, ${GONE_M[0].toFixed(1)}, range), 1.0, power.y);
    vGlow = power.x * near * (1.0 - smoothstep(${(SEEN_M * 0.7).toFixed(1)}, ${SEEN_M.toFixed(1)}, range)) * smoothstep(0.35, 0.7, dot(toward, out_ / range));
    gl_Position = vGlow > 0.004 ? projectionMatrix * view : vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 lamp;
  uniform vec3 halo;
  varying vec2 vAt;
  varying float vGlow;
  void main() {
    float r = length(vAt);
    if (r > 1.0) discard;
    float core = 1.0 - smoothstep(0.07, 0.19, r);
    float blot = (1.0 - r) * (1.0 - r) * (1.0 - r);
    gl_FragColor = vec4(mix(halo, lamp, core), min(1.0, blot * 0.8 + core) * vGlow);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Lamps that fog cannot hide. One draw call. */
export class FogLights {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly at: THREE.InstancedBufferAttribute;
  private readonly toward: THREE.InstancedBufferAttribute;
  private readonly power: THREE.InstancedBufferAttribute;

  constructor(spec: CourseSpec, count: number) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    this.toward = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    this.power = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2);
    geometry.setAttribute('at', this.at);
    geometry.setAttribute('toward', this.toward);
    geometry.setAttribute('power', this.power);
    geometry.instanceCount = count;
    const haze = new THREE.Color(spec.sky.haze);
    const material = new THREE.ShaderMaterial({
      name: 'fog-lights',
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { lamp: { value: new THREE.Color(0xfff6da).multiplyScalar(1.7) }, halo: { value: new THREE.Color(0xffe6a4).lerp(haze, 0.15) } },
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 4;
  }

  /** `toward`: which way it shines. `isReal`: it is what it looks like, also from nearby. */
  place(i: number, at: THREE.Vector3, toward: THREE.Vector3, bright = 1, isReal = false): void {
    this.at.setXYZ(i, at.x, at.y, at.z);
    this.toward.setXYZ(i, toward.x, toward.y, toward.z);
    this.power.setXY(i, bright, isReal ? 1 : 0);
    this.at.needsUpdate = this.toward.needsUpdate = this.power.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
