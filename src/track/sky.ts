import * as THREE from 'three';
import { createRng, noise1 } from './rng.ts';

/** Direction toward the sun: behind the driver and from the valley side, so hazards face the light. */
export const SUN_DIRECTION = new THREE.Vector3(0.52, 0.72, 0.46).normalize();
/** Aerial haze: the colour everything fades to at the horizon. */
export const HAZE_COLOR = 0xc3e0f0;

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
    vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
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

const TINT_FRAGMENT = /* glsl */ `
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
    color = mix(color, haze, 1.0 - exp(-range / 3600.0));
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function backdropMaterial(fragmentShader: string, uniforms: Record<string, THREE.IUniform>, tinted: boolean): THREE.ShaderMaterial {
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

function backdropMesh(geometry: THREE.BufferGeometry, material: THREE.Material, order: number): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

export class Sky {
  readonly root = new THREE.Group();
  readonly environment: THREE.Texture;
  private readonly environmentTarget: THREE.WebGLRenderTarget;
  private readonly sea: THREE.Mesh;
  private readonly seaTime = { value: 0 };
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor(renderer: THREE.WebGLRenderer, seaLevel: number) {
    const haze = new THREE.Color(HAZE_COLOR);
    const skyMaterial = backdropMaterial(
      SKY_FRAGMENT,
      {
        zenith: { value: new THREE.Color(0x1560c4) },
        middle: { value: new THREE.Color(0x4fa9ee) },
        haze: { value: haze },
        ground: { value: new THREE.Color(0xa58a5e) },
        sunDirection: { value: SUN_DIRECTION },
      },
      false,
    );
    const dome = backdropMesh(new THREE.IcosahedronGeometry(1, 4), skyMaterial, 10);
    const tintMaterial = backdropMaterial(TINT_FRAGMENT, {}, true);
    const islands = backdropMesh(islandGeometry(haze), tintMaterial, 12);
    const clouds = backdropMesh(cloudGeometry(haze), tintMaterial, 13);

    // The car reflects sky and clouds above, warm ground below.
    const environmentScene = new THREE.Scene();
    environmentScene.add(dome, clouds);
    const generator = new THREE.PMREMGenerator(renderer);
    this.environmentTarget = generator.fromScene(environmentScene, 0.01, 0.1, 10);
    this.environment = this.environmentTarget.texture;
    generator.dispose();

    const seaMaterial = new THREE.ShaderMaterial({
      vertexShader: SEA_VERTEX,
      fragmentShader: SEA_FRAGMENT,
      uniforms: {
        deep: { value: new THREE.Color(0x0a6fae) },
        shallow: { value: new THREE.Color(0x22b8c4) },
        haze: { value: haze },
        sunDirection: { value: SUN_DIRECTION },
        time: this.seaTime,
      },
      depthWrite: false,
      fog: false,
    });
    const seaGeometry = new THREE.PlaneGeometry(60000, 60000, 24, 24).rotateX(-Math.PI / 2);
    this.sea = new THREE.Mesh(seaGeometry, seaMaterial);
    this.sea.position.y = seaLevel;
    this.sea.frustumCulled = false;
    this.sea.renderOrder = 11;

    this.root.add(dome, this.sea, islands, clouds);
    this.geometries.push(dome.geometry, seaGeometry, islands.geometry, clouds.geometry);
    this.materials.push(skyMaterial, tintMaterial, seaMaterial);
  }

  update(dtSeconds: number, focus: { x: number; z: number }): void {
    this.seaTime.value += dtSeconds;
    this.sea.position.x = focus.x;
    this.sea.position.z = focus.z;
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    this.environmentTarget.dispose();
  }
}

/** Distant headlands on the horizon: faceted ridges in two or three depths of haze. */
function islandGeometry(haze: THREE.Color): THREE.BufferGeometry {
  const positions: number[] = [];
  const tints: number[] = [];
  // azimuth 0 = straight ahead (-Z), positive = right. [centre, half width, height, haze amount]
  const ridges: [number, number, number, number][] = [
    [-0.62, 0.5, 0.085, 0.72], [0.34, 0.24, 0.05, 0.74], [1.15, 0.3, 0.062, 0.76],
    [-0.22, 0.2, 0.052, 0.55], [0.78, 0.16, 0.04, 0.58], [1.9, 0.5, 0.07, 0.6], [2.9, 0.7, 0.1, 0.7],
    [0.14, 0.075, 0.021, 0.38], [1.42, 0.1, 0.028, 0.4],
  ];
  const lit = new THREE.Color(0x7fae8c);
  const shade = new THREE.Color(0x4d7f9c);
  ridges.forEach(([center, halfWidth, height, amount], r) => {
    const count = Math.max(8, Math.round(halfWidth * 60));
    const at = (i: number, level: number): [number, number, number] => {
      const u = i / count;
      const azimuth = center + (u * 2 - 1) * halfWidth;
      const envelope = Math.sin(Math.PI * u) ** 0.7;
      const y = level * envelope * height * (0.66 + 0.34 * noise1(i * 0.62 + r * 17, 5));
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
function cloudGeometry(haze: THREE.Color): THREE.BufferGeometry {
  const rng = createRng(77);
  const positions: number[] = [];
  const tints: number[] = [];
  const white = new THREE.Color(0xffffff);
  const shadow = new THREE.Color(0x9fc3e2);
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
        const light = THREE.MathUtils.clamp(0.3 + 0.42 * normal.dot(SUN_DIRECTION) + 0.42 * rise, 0, 1);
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
