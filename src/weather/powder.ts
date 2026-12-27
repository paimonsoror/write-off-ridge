import * as THREE from 'three';
import type { CourseSpec } from '../track/course-spec.ts';
import { sunDirection } from '../track/sky.ts';

const VERTEX = /* glsl */ `
  attribute vec4 place;
  attribute vec3 trait;
  varying vec2 vDisc;
  varying float vAbove;
  varying float vAlpha;
  varying float vSeed;
  varying float vRange;
  void main() {
    vec4 middle = viewMatrix * vec4(place.xyz, 1.0);
    vec3 corner = middle.xyz + vec3(position.xy * place.w, 0.0);
    vDisc = position.xy;
    // Height over the ground, so that a puff sinks into it without a hard edge.
    vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
    vAbove = place.y - trait.x + dot(vec3(position.xy * place.w, 0.0), up);
    vRange = -middle.z;
    // Thin where the camera is about to fly through it.
    vAlpha = trait.y * smoothstep(2.5, 8.0, vRange);
    vSeed = trait.z;
    gl_Position = projectionMatrix * vec4(corner, 1.0);
    if (vAlpha < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 lit;
  uniform vec3 shade;
  uniform vec3 toSun;
  uniform vec3 fogColor;
  uniform vec2 fogRange;
  uniform float time;
  varying vec2 vDisc;
  varying float vAbove;
  varying float vAlpha;
  varying float vSeed;
  varying float vRange;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    vec2 q = vDisc * 2.1 + vSeed * 37.0;
    float billow = noise(q + time * 0.25) * 0.62 + noise(q * 2.3 - time * 0.35) * 0.38;
    float r = length(vDisc) + (billow - 0.5) * 0.75;
    float body = 1.0 - smoothstep(0.25, 0.95, r);
    float alpha = body * vAlpha * smoothstep(-0.1, 1.1, vAbove);
    if (alpha < 0.004) discard;
    // Lit like a ball with a lumpy skin.
    vec3 n = normalize(vec3(vDisc + (billow - 0.5) * 0.5, 0.75));
    vec3 sun = (viewMatrix * vec4(toSun, 0.0)).xyz;
    float light = smoothstep(-0.45, 0.75, dot(n, sun) + (billow - 0.5) * 0.7);
    vec3 color = mix(shade, lit, light);
    gl_FragColor = vec4(mix(color, fogColor, smoothstep(fogRange.x, fogRange.y, vRange)), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Soft round puffs that face the camera: powder snow, or spray. One draw call, and nothing kept between frames but what is placed. */
export class Powder {
  readonly mesh: THREE.Mesh;
  private readonly places: THREE.InstancedBufferAttribute;
  private readonly traits: THREE.InstancedBufferAttribute;
  private readonly time = { value: 0 };

  constructor({ sky, light }: CourseSpec, count: number, colors: { lit: THREE.ColorRepresentation; shade: THREE.ColorRepresentation }) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.places = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.traits = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('place', this.places);
    geometry.setAttribute('trait', this.traits);
    geometry.instanceCount = count;
    // Ordinary blending: its alpha tells the look how much of what lies behind it is hidden.
    const material = new THREE.ShaderMaterial({
      name: 'powder',
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      uniforms: {
        lit: { value: new THREE.Color(colors.lit) },
        shade: { value: new THREE.Color(colors.shade) },
        toSun: { value: sunDirection(sky) },
        fogColor: { value: new THREE.Color(sky.haze) },
        fogRange: { value: new THREE.Vector2(light.fogNear, light.fogFar) },
        time: this.time,
      },
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 4;
  }

  place(i: number, x: number, y: number, z: number, radius: number, groundY: number, alpha: number, seed: number): void {
    const places = this.places.array as Float32Array;
    const traits = this.traits.array as Float32Array;
    places[i * 4] = x; places[i * 4 + 1] = y; places[i * 4 + 2] = z; places[i * 4 + 3] = radius;
    traits[i * 3] = groundY; traits[i * 3 + 1] = alpha; traits[i * 3 + 2] = seed;
  }

  commit(seconds: number): void {
    this.time.value = seconds;
    this.places.needsUpdate = true;
    this.traits.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
