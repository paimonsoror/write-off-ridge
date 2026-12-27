import * as THREE from 'three';
import type { SkySpec } from './course-spec.ts';
import { COAST } from './courses/coast.ts';
import { sceneryMaterial } from './materials.ts';
import { nightSkyGeometry } from './night-sky.ts';
import { createRng, noise1 } from './rng.ts';
import { stormCloudGeometry } from './storm-clouds.ts';

export const sunDirection = (sky: SkySpec): THREE.Vector3 => new THREE.Vector3(...sky.sun).normalize();
/** The fine-weather sun and haze, for the survival stages and the menus. */
export const SUN_DIRECTION = sunDirection(COAST.sky);
export const HAZE_COLOR = COAST.sky.haze;

/**
 * Backdrop meshes are drawn around the camera at infinite depth, after everything else, so they
 * only shade pixels nothing covers and no camera far plane can clip them.
 */
const BACKDROP_VERTEX = /* glsl */ `
  varying vec3 vDirection;
  #ifdef USE_TINT
    attribute vec3 tint;
    varying vec3 vTint;
  #endif
  void main() {
    vDirection = position;
    #ifdef USE_TINT
      vTint = tint;
    #endif
    vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * mat3(modelMatrix) * position, 1.0);
    gl_Position = p.xyww;
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 zenith;
  uniform vec3 middle;
  uniform vec3 haze;
  uniform vec3 ground;
  uniform vec3 sunDirection;
  varying vec3 vDirection;
  void main() {
    vec3 d = normalize(vDirection);
    float h = d.y;
    vec3 color = mix(haze, middle, smoothstep(0.0, 0.2, h));
    color = mix(color, zenith, smoothstep(0.14, 0.78, h));
    color = mix(color, ground, smoothstep(0.0, -0.12, h));
    float sun = max(dot(d, sunDirection), 0.0);
    color += vec3(1.0, 0.86, 0.6) * (pow(sun, 7.0) * 0.16 + pow(sun, 90.0) * 0.35);
    color += vec3(1.0, 0.95, 0.82) * smoothstep(0.9988, 0.9994, sun) * 6.0;
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export const TINT_FRAGMENT = /* glsl */ `
  varying vec3 vTint;
  varying vec3 vDirection;
  void main() {
    gl_FragColor = vec4(vTint, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const SEA_VERTEX = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 p = projectionMatrix * viewMatrix * world;
    gl_Position = p.xyww;
  }
`;

const SEA_FRAGMENT = /* glsl */ `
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
    float w = wave(vWorld.xz) + 0.5 * wave(vWorld.zx * 3.1);
    vec3 color = mix(deep, shallow, clamp(0.5 + 0.18 * w - range / 9000.0, 0.0, 1.0));
    vec3 reflected = reflect(v, normalize(vec3(w * 0.03, 1.0, w * 0.025)));
    float glint = pow(max(dot(reflected, sunDirection), 0.0), 60.0);
    color += vec3(1.0, 0.9, 0.7) * glint * 0.7 * step(0.45, w);
    #ifdef CAPS
      // One crest to a cell at most: it rises, runs a little way and goes under again.
      vec2 p = vec2(vWorld.x + time * 4.0, vWorld.z) / vec2(26.0, 11.0);
      vec2 cell = floor(p);
      float a = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
      float b = fract(a * 57.31);
      float age = fract(time * (0.16 + 0.1 * b) + a);
      vec2 q = (fract(p) - vec2(0.3 + 0.4 * b, 0.35 + 0.3 * a)) / vec2(0.3, 0.13);
      q.y += q.x * q.x * 0.5;
      float crest = (1.0 - smoothstep(0.55, 1.0, length(q))) * smoothstep(0.0, 0.15, age) * (1.0 - smoothstep(0.3, 0.75, age)) * step(1.0 - CAPS, fract(b * 13.7));
      // Far out they are too small to see one by one.
      color = mix(color, mix(shallow, vec3(1.0), 0.75), mix(crest, 0.12 * CAPS, smoothstep(300.0, 1400.0, range)));
    #endif
    color = mix(color, haze, 1.0 - exp(-range / 3600.0));
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** As far off as clouds are taken to be when they move. */
const CLOUDS_AWAY_M = 900;

export function backdropMaterial(fragmentShader: string, uniforms: Record<string, THREE.IUniform>, tinted: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: BACKDROP_VERTEX,
    fragmentShader,
    uniforms,
    defines: tinted ? { USE_TINT: '' } : {},
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
  });
}

export function backdropMesh(geometry: THREE.BufferGeometry, material: THREE.Material, order: number): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

export class Sky {
  readonly root = new THREE.Group();
  private environmentTarget: THREE.WebGLRenderTarget | null = null;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly dome: THREE.Mesh;
  private readonly sea: THREE.Mesh;
  private readonly seaTime = { value: 0 };
  private readonly clouds: THREE.Mesh;
  /** Radians a second. */
  private readonly drift: number;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor(renderer: THREE.WebGLRenderer, seaLevel: number, spec: SkySpec = COAST.sky) {
    this.renderer = renderer;
    const haze = new THREE.Color(spec.haze);
    const sun = sunDirection(spec);
    const skyMaterial = backdropMaterial(
      SKY_FRAGMENT,
      {
        zenith: { value: new THREE.Color(spec.zenith) },
        middle: { value: new THREE.Color(spec.middle) },
        haze: { value: haze },
        ground: { value: new THREE.Color(spec.ground) },
        sunDirection: { value: sun },
      },
      false,
    );
    const dome = backdropMesh(new THREE.IcosahedronGeometry(1, 4), skyMaterial, 10);
    const tintMaterial = backdropMaterial(TINT_FRAGMENT, {}, true);
    const islands = backdropMesh(islandGeometry(haze, spec), tintMaterial, 12);
    const clouds = backdropMesh((spec.clouds.low ?? 0) > 0 ? stormCloudGeometry(haze, spec, sun) : cloudGeometry(haze, spec, sun), tintMaterial, 13);
    // A look that paints its own clouds goes by these.
    clouds.name = 'clouds';
    clouds.userData.look = spec.clouds;

    this.dome = dome;
    this.clouds = clouds;
    this.drift = -(spec.clouds.speed ?? 0) / CLOUDS_AWAY_M;

    const seaMaterial = new THREE.ShaderMaterial({
      vertexShader: SEA_VERTEX,
      fragmentShader: SEA_FRAGMENT,
      uniforms: {
        deep: { value: new THREE.Color(spec.sea.deep) },
        shallow: { value: new THREE.Color(spec.sea.shallow) },
        haze: { value: haze },
        sunDirection: { value: sun },
        time: this.seaTime,
      },
      defines: spec.sea.caps ? { CAPS: spec.sea.caps.toFixed(3) } : {},
      depthWrite: false,
      fog: false,
    });
    const seaGeometry = new THREE.PlaneGeometry(60000, 60000, 24, 24).rotateX(-Math.PI / 2);
    this.sea = new THREE.Mesh(seaGeometry, seaMaterial);
    this.sea.position.y = seaLevel;
    this.sea.frustumCulled = false;
    this.sea.renderOrder = 11;

    this.root.add(dome);
    if (!spec.isBlind) this.root.add(spec.plain === undefined ? this.sea : this.land(seaGeometry, seaLevel, spec.plain), islands, clouds);
    if (spec.rainbow) {
      const rainbow = backdropMesh(rainbowGeometry(spec), tintMaterial, 11.5);
      this.root.add(rainbow);
      this.geometries.push(rainbow.geometry);
    }
    if (spec.night) {
      const material = backdropMaterial(TINT_FRAGMENT, {}, true);
      material.name = 'night-sky';
      const night = backdropMesh(nightSkyGeometry(spec.night), material, 10.5);
      this.root.add(night);
      this.geometries.push(night.geometry);
      this.materials.push(material);
    }
    this.geometries.push(dome.geometry, seaGeometry, islands.geometry, clouds.geometry);
    this.materials.push(skyMaterial, tintMaterial, seaMaterial);
  }

  /** It has nothing on it to give away that it moves along. */
  private land(geometry: THREE.BufferGeometry, level: number, color: number): THREE.Mesh {
    const material = sceneryMaterial({ name: 'plain', color });
    this.materials.push(material);
    const land = new THREE.Mesh(geometry, material);
    land.position.y = level;
    land.frustumCulled = false;
    return land;
  }

  /** For cars to reflect: sky and clouds above, warm ground below. Made when first asked for, which takes a while. */
  get environment(): THREE.Texture {
    if (!this.environmentTarget) {
      const scene = new THREE.Scene().add(this.dome.clone(), this.clouds.clone());
      const generator = new THREE.PMREMGenerator(this.renderer);
      this.environmentTarget = generator.fromScene(scene, 0.01, 0.1, 10);
      generator.dispose();
    }
    return this.environmentTarget.texture;
  }

  update(dtSeconds: number, focus: { x: number; z: number }): void {
    this.seaTime.value += dtSeconds;
    this.sea.position.x = focus.x;
    this.sea.position.z = focus.z;
    if (this.drift === 0) return;
    this.clouds.rotation.y = this.drift * this.seaTime.value;
    this.clouds.updateMatrix();
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    this.environmentTarget?.dispose();
  }
}

/** Down the course on the valley side, in flat bands like a child's. */
function rainbowGeometry(spec: SkySpec): THREE.BufferGeometry {
  const positions: number[] = [];
  const tints: number[] = [];
  const middle = new THREE.Color(spec.middle);
  const bands = [0xff5a4e, 0xffa53c, 0xffe65a, 0x74e07a, 0x4fb4ff, 0xa884f2].map((hex) => new THREE.Color(hex).lerp(middle, 0.16));
  const center = new THREE.Vector3(Math.sin(0.32), -0.05, -Math.cos(0.32)).normalize();
  const right = new THREE.Vector3().crossVectors(center, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, center);
  const at = (angle: number, radius: number): THREE.Vector3 =>
    center.clone().multiplyScalar(Math.cos(radius)).addScaledVector(right, Math.cos(angle) * Math.sin(radius)).addScaledVector(up, Math.sin(angle) * Math.sin(radius));
  const steps = 96;
  bands.forEach((color, b) => {
    const [outer, inner] = [0.56 - b * 0.017, 0.56 - (b + 1) * 0.017];
    for (let i = 0; i < steps; i++) {
      const [a0, a1] = [(i / steps) * Math.PI, ((i + 1) / steps) * Math.PI];
      const quad = [at(a0, inner), at(a0, outer), at(a1, outer), at(a1, inner)];
      if (quad.some((p) => p.y < 0.004)) continue;
      for (const k of [0, 1, 2, 0, 2, 3]) {
        positions.push(...quad[k]!.toArray());
        tints.push(color.r, color.g, color.b);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('tint', new THREE.Float32BufferAttribute(tints, 3));
  return geometry;
}

/** Distant headlands on the horizon: faceted ridges in two or three depths of haze. */
function islandGeometry(haze: THREE.Color, spec: SkySpec): THREE.BufferGeometry {
  const positions: number[] = [];
  const tints: number[] = [];
  // azimuth 0 = straight ahead (-Z), positive = right. [centre, half width, height, haze amount]
  const ridges: [number, number, number, number][] = [
    [-0.62, 0.5, 0.085, 0.72], [0.34, 0.24, 0.05, 0.74], [1.15, 0.3, 0.062, 0.76],
    [-0.22, 0.2, 0.052, 0.55], [0.78, 0.16, 0.04, 0.58], [1.9, 0.5, 0.07, 0.6], [2.9, 0.7, 0.1, 0.7],
    [0.14, 0.075, 0.021, 0.38], [1.42, 0.1, 0.028, 0.4],
  ];
  const lit = new THREE.Color(spec.headlands.lit);
  const shade = new THREE.Color(spec.headlands.shade);
  ridges.forEach(([center, halfWidth, height, amount], r) => {
    const count = Math.max(8, Math.round(halfWidth * 60));
    const at = (i: number, level: number): [number, number, number] => {
      const u = i / count;
      const azimuth = center + (u * 2 - 1) * halfWidth;
      const envelope = Math.sin(Math.PI * u) ** 0.7;
      const y = level * envelope * height * spec.headlands.rise * (0.66 + 0.34 * noise1(i * 0.62 + r * 17, 5));
      return [Math.sin(azimuth), y - (level === 0 ? 0.004 : 0), -Math.cos(azimuth)];
    };
    for (let i = 0; i < count; i++) {
      for (const [l0, l1] of [[0, 0.55], [0.55, 1]]) {
        const quad = [at(i, l0), at(i + 1, l0), at(i + 1, l1), at(i, l1)];
        for (const [k, triangle] of [[0, [0, 1, 2]], [1, [0, 2, 3]]] as const) {
          const light = 0.5 + 0.5 * noise1(i * 1.7 + k * 0.9 + l0 * 31 + r * 7, 9);
          const color = shade.clone().lerp(lit, light).lerp(haze, amount + (l0 === 0 ? 0.1 : 0));
          for (const v of triangle) {
            positions.push(...quad[v]);
            tints.push(color.r, color.g, color.b);
          }
        }
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('tint', new THREE.Float32BufferAttribute(tints, 3));
  return geometry;
}

/** Flat-bottomed faceted cumulus, shaded once at build time. */
function cloudGeometry(haze: THREE.Color, spec: SkySpec, sun: THREE.Vector3): THREE.BufferGeometry {
  const rng = createRng(77);
  const positions: number[] = [];
  const tints: number[] = [];
  const white = new THREE.Color(spec.clouds.lit);
  const shadow = new THREE.Color(spec.clouds.shade);
  const puff = new THREE.IcosahedronGeometry(1, 2);
  const source = puff.getAttribute('position');
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const normal = new THREE.Vector3();
  // [azimuth, elevation, half width, height]
  const banks: [number, number, number, number][] = [
    [-0.2, 0.13, 0.17, 0.075], [0.36, 0.09, 0.12, 0.045], [0.86, 0.17, 0.2, 0.095], [-0.8, 0.27, 0.22, 0.1], [1.45, 0.1, 0.16, 0.06],
    [2.2, 0.2, 0.22, 0.1], [3.0, 0.14, 0.2, 0.08], [-1.5, 0.3, 0.24, 0.11], [-2.3, 0.18, 0.2, 0.09], [0.12, 0.3, 0.13, 0.05], [0.62, 0.36, 0.1, 0.035],
  ];
  for (const [azimuth, elevation, halfWidth, height] of banks) {
    const center = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation));
    const right = new THREE.Vector3(Math.cos(azimuth), 0, Math.sin(azimuth));
    const puffs: { x: number; y: number; r: number }[] = [];
    // A broad skirt of small puffs, then a few big towers off centre.
    const peak = rng.range(-0.35, 0.35);
    for (let i = 0; i < 13; i++) {
      const x = rng.range(-1, 1);
      const envelope = Math.max(0.18, 1 - Math.abs(x - peak) ** 1.4);
      puffs.push({ x: x * halfWidth, y: rng.range(0, 0.35) * height * envelope, r: height * rng.range(0.32, 0.5) * (0.5 + envelope * 0.6) });
    }
    for (let i = 0; i < 6; i++) {
      const x = peak + rng.range(-0.42, 0.42);
      puffs.push({ x: x * halfWidth, y: height * rng.range(0.3, 0.62), r: height * rng.range(0.42, 0.68) });
    }
    // No depth buffer back here: draw the tall ones first so the skirt overlaps them.
    puffs.sort((p, q) => q.y - p.y);
    for (const { x, y, r } of puffs) {
      const offset = right.clone().multiplyScalar(x);
      offset.y = y;
      for (let v = 0; v < source.count; v += 3) {
        const corners = [a, b, c].map((corner, k) => {
          corner.fromBufferAttribute(source, v + k);
          corner.multiplyScalar(r).add(center).add(offset);
          corner.y = Math.max(center.y - height * 0.12, corner.y);
          return corner;
        });
        normal.subVectors(b, a).cross(corners[2].clone().sub(a)).normalize();
        // Skip what the flat base clipped away and what faces away from the viewer.
        if (normal.lengthSq() < 0.5 || normal.dot(a) > 0) continue;
        const rise = (corners[0].y - center.y) / height;
        const light = THREE.MathUtils.clamp(0.3 + 0.42 * normal.dot(sun) + 0.42 * rise, 0, 1);
        const color = shadow.clone().lerp(white, light).lerp(haze, Math.max(0.08, 0.42 - elevation));
        for (const corner of corners) {
          positions.push(corner.x, corner.y, corner.z);
          tints.push(color.r, color.g, color.b);
        }
      }
    }
  }
  puff.dispose();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('tint', new THREE.Float32BufferAttribute(tints, 3));
  return geometry;
}
