import * as THREE from 'three';
import type { Course } from '../track/layout.ts';
import { backdropMaterial, backdropMesh } from '../track/sky.ts';
import { COL_CLIFF_BASE, COL_LEDGE_EDGE, COLUMN_COUNT } from '../track/terrain-grid.ts';

/** Light reaches this far from the middle of a sign, metres. */
const REACH_M = 58;
/** Beds of the cliff that catch it: about as high as it reaches. */
const LIT_BEDS = 5;
const HALO_M = 10;

/** Adds light and leaves alone what a look keeps in the alpha of the picture. */
const ADDING = {
  transparent: true, depthWrite: false, blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
} as const satisfies THREE.ShaderMaterialParameters;

const POOL_VERTEX = /* glsl */ `
  attribute vec3 tone;
  varying vec3 vTone;
  varying vec3 vAt;
  void main() {
    vTone = tone;
    vec4 at = modelMatrix * vec4(position, 1.0);
    // From the camera: the world is too large for slopes measured from its middle.
    vAt = at.xyz - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * at;
  }
`;

const POOL_FRAGMENT = /* glsl */ `
  uniform vec3 lamp;
  uniform vec3 glow;
  varying vec3 vTone;
  varying vec3 vAt;
  void main() {
    vec3 normal = normalize(cross(dFdx(vAt), dFdy(vAt)));
    vec3 way = lamp - cameraPosition - vAt;
    float range = length(way);
    float faces = 0.12 + 0.88 * max(0.0, dot(normal, way / range));
    float left = 1.0 - smoothstep(${(REACH_M * 0.3).toFixed(1)}, ${REACH_M.toFixed(1)}, range);
    gl_FragColor = vec4(glow * vTone * faces * left / (1.0 + range * range * 0.006), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const HALO_VERTEX = /* glsl */ `
  attribute vec2 off;
  varying vec2 vOff;
  void main() {
    vOff = off;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const HALO_FRAGMENT = /* glsl */ `
  uniform vec3 glow;
  uniform vec2 rim;
  varying vec2 vOff;
  void main() {
    float out_ = length(max(abs(vOff) - rim, 0.0));
    float left = max(0.0, 1.0 - out_ / ${HALO_M.toFixed(1)});
    gl_FragColor = vec4(glow * left * left * left, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** What the sign over the road does to the road, the cliff and the air around it. Two draw calls. */
export class NeonGlow {
  /** Lies on the ground and the cliff, in the world. */
  readonly pool: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** Goes with the sign, just behind it. */
  readonly halo: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly tint: THREE.Color;

  /** `right` and `ahead` span the sign as it lies on the road with its foot at the origin of `halo`. */
  constructor(course: Course, s: number, tint: THREE.ColorRepresentation, sign: { right: THREE.Vector3; ahead: THREE.Vector3; up: THREE.Vector3; halfWidth: number; length: number }) {
    this.tint = new THREE.Color(tint);
    this.pool = new THREE.Mesh(poolGeometry(course, s), new THREE.ShaderMaterial({
      name: 'glow', vertexShader: POOL_VERTEX, fragmentShader: POOL_FRAGMENT, ...ADDING, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
      uniforms: { lamp: { value: new THREE.Vector3() }, glow: { value: new THREE.Color() } },
    }));
    this.pool.renderOrder = 2;

    const { right, ahead, up, halfWidth, length } = sign;
    const corners = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([x, y]) => [x * (halfWidth + HALO_M), y * (length / 2 + HALO_M)] as const);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners.flatMap(([x, y]) => new THREE.Vector3().addScaledVector(right, x).addScaledVector(ahead, y + length / 2).addScaledVector(up, -0.6).toArray()), 3));
    geometry.setAttribute('off', new THREE.Float32BufferAttribute(corners.flat(), 2));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.halo = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      name: 'glow', vertexShader: HALO_VERTEX, fragmentShader: HALO_FRAGMENT, ...ADDING, side: THREE.DoubleSide,
      uniforms: { glow: { value: new THREE.Color() }, rim: { value: new THREE.Vector2(halfWidth, length / 2) } },
    }));
    this.halo.renderOrder = 3;
  }

  /** `at`: the middle of the sign. `power`: 1 as usual. `standing`: 1 up in the air, 0 flat on the road, where it has no halo. */
  show(at: THREE.Vector3, power: number, standing: number): void {
    const { pool, halo, tint } = this;
    // A sign on its back throws its light up and out: from the height of its own face it would light nothing around it.
    const lamp = (pool.material.uniforms.lamp!.value as THREE.Vector3).copy(at);
    lamp.y += (1 - standing) * 4.5;
    (pool.material.uniforms.glow!.value as THREE.Color).copy(tint).multiplyScalar(5.5 * power);
    (halo.material.uniforms.glow!.value as THREE.Color).copy(tint).multiplyScalar(0.5 * power * standing);
    halo.visible = standing > 0.02;
  }

  dispose(): void {
    for (const mesh of [this.pool, this.halo]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}

/** The ground and the cliff around a place, once more, with how much light each of them gives back. */
function poolGeometry({ terrain, spec }: Course, s: number): THREE.BufferGeometry {
  const { rows, positions } = terrain;
  const mean = (colors: readonly number[]): THREE.Color => {
    const sum = new THREE.Color(0, 0, 0);
    for (const color of colors) sum.add(new THREE.Color(color));
    return sum.multiplyScalar(1 / colors.length);
  };
  const tones = { asphalt: new THREE.Color(0.2, 0.2, 0.22), cliff: mean(spec.paint.strata), other: new THREE.Color(spec.paint.verge) };
  const at: number[] = [];
  const tone: number[] = [];
  const first = COL_CLIFF_BASE - LIT_BEDS * 2;
  for (let row = 0; row + 1 < rows.length; row++) {
    if (rows[row + 1]!.s < s - REACH_M || rows[row]!.s > s + REACH_M) continue;
    for (let column = first; column < COL_LEDGE_EDGE; column++) {
      const cell = terrain.cell(row, column);
      if (!cell) continue;
      const color = cell.skin === 'asphalt' ? tones.asphalt : cell.skin === 'cliff' ? tones.cliff : tones.other;
      const corner = (r: number, c: number): number => (r * COLUMN_COUNT + c) * 3;
      const [a, b, c, d] = [corner(row, column), corner(row + 1, column), corner(row + 1, column + 1), corner(row, column + 1)];
      for (const o of [a, b, c, a, c, d]) {
        at.push(positions[o]!, positions[o + 1]!, positions[o + 2]!);
        tone.push(color.r, color.g, color.b);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setAttribute('tone', new THREE.Float32BufferAttribute(tone, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

const SKY_FRAGMENT = /* glsl */ `
  uniform float power;
  varying vec3 vTint;
  void main() {
    gl_FragColor = vec4(vTint * power, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** The plain fades into the haze, and haze has no sun on it: so the flash is laid over it, as white as the sky where they meet. */
const PLAIN_VERTEX = /* glsl */ `
  varying vec3 vAt;
  void main() {
    vec4 at = modelMatrix * vec4(position, 1.0);
    vAt = at.xyz - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * at;
  }
`;

const PLAIN_FRAGMENT = /* glsl */ `
  uniform float power;
  uniform vec3 near;
  uniform vec3 far;
  varying vec3 vAt;
  void main() {
    gl_FragColor = vec4(mix(far, near, smoothstep(0.0, 0.16, -normalize(vAt).y)) * power, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** The whole sky at the moment of a strike, and the plain under it: white, with everything in front of it black. Drawn only then. */
export class WhiteSky {
  readonly root = new THREE.Group();
  private readonly power = { value: 0 };
  private readonly trash: { dispose(): void }[] = [];

  constructor({ spec: { sky }, flank }: Course) {
    const dome = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.6);
    const position = dome.getAttribute('position');
    const [low, high] = [new THREE.Color(sky.haze).lerp(new THREE.Color(1, 1, 1), 0.75).multiplyScalar(1.5), new THREE.Color(0.75, 0.8, 1.15)];
    const tint = new Float32Array(position.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < position.count; i++) c.copy(low).lerp(high, Math.min(1, Math.max(0, position.getY(i)) * 1.6)).toArray(tint, i * 3);
    dome.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
    const white = backdropMaterial(SKY_FRAGMENT, { power: this.power }, true);
    // Not marked as transparent, or it would be drawn over the clouds instead of behind them.
    Object.assign(white, { ...ADDING, transparent: false, name: 'white-sky' });
    this.root.add(backdropMesh(dome, white, 10.7));

    const ground = new THREE.PlaneGeometry(60000, 60000, 24, 24).rotateX(-Math.PI / 2);
    // The land gives back what it is, only much more of it.
    const near = new THREE.Color(sky.plain ?? sky.sea.shallow).lerp(new THREE.Color(1, 1, 1), 0.3);
    const lit = new THREE.ShaderMaterial({
      name: 'white-plain', vertexShader: PLAIN_VERTEX, fragmentShader: PLAIN_FRAGMENT, ...ADDING, fog: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -8,
      uniforms: { power: this.power, near: { value: near }, far: { value: low } },
    });
    const plain = new THREE.Mesh(ground, lit);
    plain.position.y = flank.sea;
    plain.frustumCulled = false;
    this.root.add(plain);
    this.trash.push(dome, white, ground, lit);
    this.root.visible = false;
  }

  show(flash: number): void {
    this.power.value = flash;
    this.root.visible = flash > 0.01;
  }

  dispose(): void {
    for (const thing of this.trash) thing.dispose();
  }
}
