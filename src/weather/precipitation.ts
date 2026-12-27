import * as THREE from 'three';
import type { Vec3 } from '../shared/contract.ts';
import type { Course } from '../track/layout.ts';
import { createRng } from '../track/rng.ts';

/**
 * Rain or snow in a box that travels with the camera. Every drop keeps its place in the world and
 * wraps round the box, so driving into it feels like driving. One instanced draw call.
 */
const VERTEX = /* glsl */ `
  attribute vec4 seed;
  uniform vec3 box;
  uniform vec3 drift;
  uniform vec3 anchor;
  uniform vec3 streak;
  uniform float radius;
  uniform float pixel;
  // A roof overhead: centre and half length, then the way it runs.
  uniform vec4 roof;
  uniform vec2 roofAlong;
  varying vec2 vLocal;
  varying vec2 vShape;
  varying float vTone;
  void main() {
    vec3 fall = drift * (0.8 + 0.4 * seed.w);
    #ifdef SNOW
      fall += vec3(sin(drift.y * 0.9 + seed.w * 40.0), 0.0, cos(drift.y * 0.7 + seed.x * 40.0)) * 0.35;
    #endif
    vec3 p = mod(seed.xyz * box + fall - anchor, box) - box * 0.5 + anchor;
    vec3 c = (viewMatrix * vec4(p, 1.0)).xyz;
    vec3 s = mat3(viewMatrix) * streak * (0.8 + 0.4 * seed.w);
    float size = radius * (0.65 + 0.75 * seed.w * seed.w) * smoothstep(1.0, 7.0, -c.z);
    #ifdef SNOW
      s *= min(1.0, size * 3.2 / max(length(s), 1e-4));
    #endif
    vec2 fromRoof = p.xz - roof.xy;
    float inside = abs(dot(fromRoof, roofAlong));
    if (inside < roof.z && abs(dot(fromRoof, vec2(roofAlong.y, -roofAlong.x))) < roof.w) size = 0.0;
    // Never thinner than about a pixel, or it would flicker.
    size = size > 0.0 ? max(size, -c.z * pixel) : 0.0;
    float half_ = length(s) * 0.5;
    vec3 along = half_ > 1e-4 ? s / (half_ * 2.0) : vec3(0.0, 1.0, 0.0);
    vec3 across = normalize(cross(along, c));
    vec3 upright = half_ > size ? along : normalize(cross(c, across));
    vLocal = vec2(position.x * size, position.y * (half_ + size));
    vShape = vec2(half_, size);
    vTone = seed.z;
    gl_Position = projectionMatrix * vec4(c + across * vLocal.x + upright * vLocal.y, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 color;
  uniform float opacity;
  varying vec2 vLocal;
  varying vec2 vShape;
  varying float vTone;
  void main() {
    float alpha;
    #ifdef SNOW
      float d = length(vec2(vLocal.x, max(abs(vLocal.y) - vShape.x, 0.0))) / vShape.y;
      if (d > 1.0) discard;
      alpha = 1.0 - smoothstep(0.35, 1.0, d);
    #else
      // A thread of water: brightest in the middle, gone at both ends and both sides.
      float t = abs(vLocal.y) / (vShape.x + vShape.y);
      float side = abs(vLocal.x) / vShape.y;
      alpha = (1.0 - t * t) * (1.0 - side * side) * (0.55 + 0.45 * vTone);
    #endif
    gl_FragColor = vec4(color, alpha * opacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const LOOKS = {
  snow: { fall: -1.7, radius: 0.075, pixel: 0.0016, exposure: 0.009, color: 0xffffff, opacity: 0.95, box: [34, 20, 60], follow: 1 },
  rain: { fall: -13, radius: 0.014, pixel: 0.0009, exposure: 0.05, color: 0xe6f1ff, opacity: 0.8, box: [30, 18, 48], follow: 0.45 },
} as const;
/** Faster than this between two frames was a cut, not a camera. */
const CUT_MS = 110;

export interface Precipitation {
  readonly mesh: THREE.Mesh;
  update(dtSeconds: number, distance: number, wind: Vec3): void;
  dispose(): void;
}

export function buildPrecipitation(course: Course): Precipitation | null {
  const falling = course.spec.weather?.falling;
  if (!falling) return null;
  const look = LOOKS[falling.kind];
  const box = new THREE.Vector3(...look.box);
  const rng = createRng(course.plan.seed + 1300);

  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: falling.count * 4 }, () => rng.next()), 4));
  geometry.instanceCount = falling.count;

  const anchor = new THREE.Vector3();
  const drift = new THREE.Vector3();
  const streak = new THREE.Vector3();
  const roof = new THREE.Vector4(0, 0, -1, 0);
  const roofAlong = new THREE.Vector2(0, 1);
  const uniforms = {
    box: { value: box },
    drift: { value: drift },
    anchor: { value: anchor },
    streak: { value: streak },
    roof: { value: roof },
    roofAlong: { value: roofAlong },
    radius: { value: look.radius },
    pixel: { value: look.pixel },
    color: { value: new THREE.Color(look.color) },
    opacity: { value: look.opacity },
  };
  const material = new THREE.ShaderMaterial({
    name: 'precipitation',
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms,
    defines: falling.kind === 'snow' ? { SNOW: '' } : {},
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 5;

  const roofs = roofsOf(course);
  const velocity = new THREE.Vector3();
  const was = new THREE.Vector3();
  const now = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  let sinceDraw = 0;
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    now.setFromMatrixPosition(camera.matrixWorld);
    if (sinceDraw > 0) {
      const speed = now.distanceTo(was) / sinceDraw;
      if (speed < CUT_MS) velocity.subVectors(now, was).divideScalar(sinceDraw);
      was.copy(now);
      sinceDraw = 0;
    }
    ahead.setFromMatrixColumn(camera.matrixWorld, 2);
    anchor.copy(now).addScaledVector(ahead, -box.z * 0.42);
    anchor.y = now.y + ahead.y * -box.z * 0.42 + box.y * 0.12;
    // Seen from the camera, everything in the air also comes at it.
    streak.set(windX, look.fall, windZ).addScaledVector(velocity, -look.follow).multiplyScalar(look.exposure);
    material.uniformsNeedUpdate = true;
  };
  let windX = 0;
  let windZ = 0;

  return {
    mesh,
    update(dt, distance, wind) {
      sinceDraw += dt;
      windX = wind.x;
      windZ = wind.z;
      drift.x += wind.x * dt;
      drift.y += look.fall * dt;
      drift.z += wind.z * dt;
      let nearest = roofs[0];
      for (const r of roofs) if (Math.abs(r.s - distance - 12) < Math.abs(nearest!.s - distance - 12)) nearest = r;
      if (nearest) {
        roof.copy(nearest.box);
        roofAlong.copy(nearest.along);
      }
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

/** Arches standing close together make one roof. */
function roofsOf({ arches, line }: Course): { s: number; box: THREE.Vector4; along: THREE.Vector2 }[] {
  const runs: [number, number][] = [];
  for (const { s, halfDepth } of arches) {
    const last = runs[runs.length - 1];
    if (last && s - halfDepth < last[1] + 1) last[1] = s + halfDepth;
    else runs.push([s - halfDepth, s + halfDepth]);
  }
  return runs.map(([from, to]) => {
    const s = (from + to) / 2;
    const { position, tangent } = line.frame(s);
    const flat = Math.hypot(tangent.x, tangent.z);
    return { s, box: new THREE.Vector4(position.x, position.z, (to - from) / 2, 12), along: new THREE.Vector2(tangent.x / flat, tangent.z / flat) };
  });
}
