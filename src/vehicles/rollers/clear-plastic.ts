import * as THREE from 'three';
import { AIR, SKY_MAP } from '../../look/film/film-glsl.ts';
import { ROLLER_CATALOG } from '../../shared/roller-catalog.ts';
import type { Palette } from '../rides/skin.ts';
import type { ClearPart } from './ball-shell.ts';
import { onRim } from './shell-kit.ts';

/**
 * Clear plastic, and the grey that wire turns into when it goes round too fast to see. One draw, no sorting: the far
 * wall comes first in the list of triangles, the near one after it, and each only shows its own side. What light it adds
 * and what it hides are two numbers, so a highlight stays bright on a surface that is otherwise not there.
 */
export const HITS = 5;
const R = ROLLER_CATALOG.hamster_ball.radius;

const VERTEX = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
attribute vec3 aShard;
varying vec3 vRest;
varying vec3 vOut;
varying vec3 vAt;
varying float vEdge;
flat varying float vIsOuter;
void main() {
  vec3 transformed = position;
  vec3 objectNormal = normal;
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  vRest = normal;
  vEdge = aShard.x;
  vIsOuter = aShard.z;
  vec4 world = modelMatrix * vec4(transformed, 1.0);
  vAt = world.xyz;
  vOut = mat3(modelMatrix) * objectNormal;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FRAGMENT = /* glsl */ `
#include <common>
uniform sampler2D uSkyMap;
uniform vec3 uSunColor, uFloor, uFillAbove;
uniform sampler2D uScuffs;
/** Where it was hit: direction from the middle, and how far the cracks have got in metres. */
uniform vec4 uHits[${HITS}];
/** Scratches 0..1, how fast it spins 0..1, seen from inside 0..1, wire instead of plastic. */
uniform float uScratched, uBlur, uInside, uWire;
/** What sticks to it, and how much. */
uniform vec4 uCaked;
uniform float uWet;
varying vec3 vRest;
varying vec3 vOut;
varying vec3 vAt;
varying float vEdge;
flat varying float vIsOuter;
${AIR}
${SKY_MAP}
const float R = ${R.toFixed(3)};
/** Metres to the nearest of \`count\` slots in a ring round the axle. */
float slots(float turn, float off, float ring, float count, float half_) {
  float along = (fract(turn * count) - 0.5) / count * 6.2831853 * cos(ring) * R;
  vec2 q = vec2(max(abs(along) - half_, 0.0), (off - ring) * R);
  return length(q) - 0.02;
}
vec3 around(vec3 r) {
  vec3 sky = textureLod(uSkyMap, skyUv(r), 1.5).rgb;
  return mix(uFloor * (0.72 - 0.35 * r.y), sky, smoothstep(-0.12, 0.1, r.y));
}
void main() {
  vec3 toEye = cameraPosition - vAt;
  float range = length(toEye);
  toEye /= range;
  vec3 n = normalize(vOut);
  if (dot(n, toEye) < 0.0) n = -n;
  float facing = dot(n, toEye);
  // What a sheet of white paper would send back from here.
  vec3 light = (uFillAbove * 0.8 + uSunColor * (0.25 + 0.7 * max(0.0, dot(n, uSunDir)))) * RECIPROCAL_PI;
  vec3 glow;
  float hides;
  if (uWire > 0.0) {
    // The more wires in a line of sight, the less gets through.
    hides = (1.0 - exp(-0.15 / max(0.12, facing))) * uWire;
    glow = light * 0.75 * hides;
  } else {
    vec3 d = normalize(vRest);
    float turn = atan(d.z, d.y) * 0.15915494 + 0.5;
    float off = abs(asin(clamp(d.x, -1.0, 1.0)));
    vec3 r = reflect(-toEye, n);
    float rim = 1.0 - facing;
    float edge = rim * rim * rim;
    float near = mix(0.45, 1.0, vIsOuter);
    glow = around(r) * (0.035 + 0.62 * edge) * near;
    float sun = max(0.0, dot(r, uSunDir));
    float spot = pow(sun, 700.0) * 5.0 + pow(sun, 60.0) * 0.09;
    glow += uSunColor * spot * near;
    // The plastic itself: hardly there, except where it is seen edge on.
    hides = 0.03 + 0.3 * edge * near;
    vec2 patchAt = off > 0.72 ? d.yz * 1.1 : vec2(turn * 6.0, d.x * 1.6);
    vec3 scuff = textureLod(uScuffs, patchAt, uBlur * 5.0).rgb;
    hides += uScratched * scuff.r * 0.5 + uWet * scuff.b * 0.22;
    glow += light * uWet * scuff.b * 0.25;

    float hole = min(slots(turn, off, 0.4, 12.0, 0.075), slots(turn + 0.04, off, 0.76, 8.0, 0.06));
    float soft = max(fwidth(hole), 0.0015);
    float open = 1.0 - smoothstep(-soft, soft, hole);
    float lip = smoothstep(0.013 + soft, 0.003, abs(hole - 0.006));
    float band = smoothstep(0.03, 0.0, min(abs(off - 0.4), abs(off - 0.76)) * R);
    open = mix(open, band * 0.4, uBlur);
    lip = mix(lip, band * 0.22, uBlur);
    hides += lip * 0.34;

    // Cracks run along the edges of the pieces it will break into, and out from each blow.
    float cracked = 0.0;
    float star = 0.0;
    for (int i = 0; i < ${HITS}; i++) {
      vec4 hit = uHits[i];
      if (hit.w <= 0.0) continue;
      vec3 from = d - hit.xyz;
      float far = length(from) * R;
      cracked = max(cracked, smoothstep(hit.w, hit.w * 0.62, far));
      if (far > hit.w * 0.7) continue;
      vec3 side = normalize(cross(hit.xyz, abs(hit.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
      float a = atan(dot(from, side), dot(from, cross(hit.xyz, side)));
      float spoke = a * 1.7507 + 0.16 * sin(a * 3.0 + hit.x * 9.0) + 0.05 * sin(far * 42.0 + a * 2.0);
      float line = abs(fract(spoke) - 0.5) / 1.7507 * far;
      float ring = abs(fract(far * 9.0 + 0.35 * sin(a * 4.0 + hit.y * 7.0)) - 0.5) / 9.0;
      float w = 0.0022 + 0.6 * fwidth(far);
      star = max(star, smoothstep(w * 2.0, w * 0.4, line) * smoothstep(hit.w * 0.7, hit.w * 0.35, far));
      star = max(star, 0.75 * smoothstep(w * 2.0, w * 0.4, ring) * smoothstep(hit.w * 0.4, 0.08, far));
      star = max(star, 0.85 * smoothstep(0.075, 0.02, far));
    }
    float w = 0.0045 + 0.8 * fwidth(vEdge);
    float line = max(cracked * smoothstep(w * 1.7, w * 0.4, vEdge), star) * (1.0 - 0.75 * uBlur);
    // Each piece has settled at an angle of its own, so the cracks show against any sky.
    float dark = cracked * smoothstep(w * 5.0, w * 1.6, vEdge) * (1.0 - line) * (1.0 - 0.75 * uBlur);
    hides += line * 0.85 + cracked * 0.07 + dark * 0.3;
    // Broken faces throw light about.
    glow += (light * 0.7 + around(-r) * 0.25) * line - light * dark * 0.24;

    float dirt = smoothstep(1.22 - uCaked.a, 1.4 - uCaked.a, scuff.g + 0.22 * vIsOuter) * step(0.001, uCaked.a);
    vec3 mud = uCaked.rgb * light;
    hides = mix(hides, 0.9, dirt * 0.85);
    glow = mix(glow + light * (min(hides, 1.0) * 0.85), mud, dirt * 0.85);
    float there = (1.0 - open) * mix(1.0, 0.42, uInside);
    hides *= there;
    glow *= there;
  }
  hides = clamp(hides, 0.0, 1.0);
  float air = airBetween(-toEye, range);
  gl_FragColor = vec4(mix(glow, airColor(-toEye) * hides, air), hides);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const PX = 256;
let scuffs: Uint8Array<ArrayBuffer> | null = null;

/** Red: scratches. Green: where dirt sticks first. Blue: drops. It meets itself at the edges. */
function scuffTexture(): THREE.DataTexture {
  if (!scuffs) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = PX;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    let seed = 1931;
    const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, PX, PX);
    ctx.globalCompositeOperation = 'lighter';
    const everywhere = (x: number, y: number, draw: (x: number, y: number) => void): void => {
      for (const dx of [-PX, 0, PX]) for (const dy of [-PX, 0, PX]) draw(x + dx, y + dy);
    };
    for (let i = 0; i < 90; i++) {
      const [x, y, a, l, bend] = [rand() * PX, rand() * PX, rand() * 6.283, 20 + rand() * 110, (rand() - 0.5) * 50];
      ctx.strokeStyle = `rgba(255,0,0,${0.25 + rand() * 0.65})`;
      ctx.lineWidth = 0.6 + rand() * 1.1;
      everywhere(x, y, (px, py) => {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.quadraticCurveTo(px + Math.cos(a) * l * 0.5 - Math.sin(a) * bend, py + Math.sin(a) * l * 0.5 + Math.cos(a) * bend, px + Math.cos(a) * l, py + Math.sin(a) * l);
        ctx.stroke();
      });
    }
    const dab = (color: string, count: number, small: number, big: number, strength: number): void => {
      for (let i = 0; i < count; i++) {
        const r = small + rand() ** 3 * (big - small);
        const level = strength * (0.5 + rand() * 0.5);
        everywhere(rand() * PX, rand() * PX, (x, y) => {
          if (x < -r || y < -r || x > PX + r || y > PX + r) return;
          const g = ctx.createRadialGradient(x, y, 0, x, y, r);
          g.addColorStop(0, `rgba(${color},${level})`);
          g.addColorStop(0.55, `rgba(${color},${level * 0.7})`);
          g.addColorStop(1, `rgba(${color},0)`);
          ctx.fillStyle = g;
          ctx.fillRect(x - r, y - r, r * 2, r * 2);
        });
      }
    };
    dab('0,255,0', 260, 5, 46, 0.42);
    dab('0,0,255', 320, 1.6, 7, 1);
    scuffs = new Uint8Array(ctx.getImageData(0, 0, PX, PX).data);
  }
  const t = new THREE.DataTexture(scuffs, PX, PX);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Something for it to mirror where there is no painted sky. */
function plainSky(): THREE.DataTexture {
  const half = THREE.DataUtils.toHalfFloat;
  const rows = [[0.5, 0.52, 0.52], [0.62, 0.74, 0.86], [0.34, 0.55, 0.85], [0.2, 0.42, 0.8]].flatMap((c) => [...c.map(half), half(1)]);
  const t = new THREE.DataTexture(new Uint16Array(rows), 1, 4, THREE.RGBAFormat, THREE.HalfFloatType);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export class ClearPlastic {
  readonly material: THREE.ShaderMaterial;
  readonly hits: THREE.Vector4[];
  readonly own: { uScratched: { value: number }; uBlur: { value: number }; uInside: { value: number }; uWire: { value: number }; uCaked: { value: THREE.Vector4 }; uWet: { value: number } };
  private readonly textures: readonly THREE.Texture[];

  constructor() {
    this.hits = Array.from({ length: HITS }, () => new THREE.Vector4());
    this.own = { uScratched: { value: 0.12 }, uBlur: { value: 0 }, uInside: { value: 0 }, uWire: { value: 0 }, uCaked: { value: new THREE.Vector4(0.2, 0.15, 0.1, 0) }, uWet: { value: 0 } };
    this.textures = [scuffTexture(), plainSky()];
    this.material = new THREE.ShaderMaterial({
      name: 'clear-plastic',
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      // The film look puts its own sky, sun and air in place of these.
      uniforms: {
        ...this.own,
        uHits: { value: this.hits },
        uScuffs: { value: this.textures[0] },
        uSkyMap: { value: this.textures[1] },
        uSunDir: { value: new THREE.Vector3(0.45, 0.75, -0.48).normalize() },
        uSunColor: { value: new THREE.Color(2.6, 2.4, 2.1) },
        uFillAbove: { value: new THREE.Color(0.9, 1, 1.15) },
        uFloor: { value: new THREE.Color(0.24, 0.22, 0.2) },
        uHazeSun: { value: new THREE.Color(0.7, 0.8, 0.9) },
        uHazeAway: { value: new THREE.Color(0.7, 0.8, 0.9) },
        uHaze: { value: new THREE.Vector2(0, 0.01) },
      },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      side: THREE.FrontSide,
    });
  }

  dispose(): void {
    this.material.dispose();
    for (const t of this.textures) t.dispose();
  }
}

function clearMesh(name: string, material: THREE.Material, palette: Palette, part: Pick<ClearPart, 'position' | 'normal' | 'shard' | 'index' | 'bones' | 'weights'>): THREE.SkinnedMesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(part.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(part.normal, 3));
  g.setAttribute('aShard', new THREE.BufferAttribute(part.shard, 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(part.bones, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(part.weights, 4));
  g.setIndex(new THREE.BufferAttribute(part.index, 1));
  const mesh = new THREE.SkinnedMesh(g, material);
  mesh.name = name;
  mesh.bindMode = THREE.DetachedBindMode;
  mesh.bind(palette, new THREE.Matrix4());
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = false;
  // After the name in the garage, which is drawn once more on top of all smoke.
  mesh.renderOrder = 101;
  return mesh;
}

export const ballMesh = (plastic: ClearPlastic, palette: Palette, part: ClearPart): THREE.SkinnedMesh => clearMesh('ride-clear', plastic.material, palette, part);

/** A drum in place of rungs that nobody could tell apart. It follows bone 0. */
export function drumMesh(plastic: ClearPlastic, palette: Palette, radius: number, half: number): THREE.SkinnedMesh {
  const n = 48;
  const position: number[] = [];
  const normal: number[] = [];
  const shard: number[] = [];
  const lists: [number[], number[]] = [[], []];
  for (const isOut of [0, 1] as const) {
    const first = position.length / 3;
    for (let i = 0; i <= n; i++) {
      for (const x of [-half, half]) {
        const a = (i / n) * Math.PI * 2;
        position.push(...onRim(a, radius, x));
        normal.push(...onRim(a, 1));
        shard.push(1, 0, isOut);
      }
      if (i === n) continue;
      const k = first + i * 2;
      const quad = [k, k + 1, k + 3, k, k + 3, k + 2];
      lists[isOut].push(...(isOut ? quad : quad.reverse()));
    }
  }
  const count = position.length / 3;
  return clearMesh('ride-drum', plastic.material, palette, {
    position: new Float32Array(position),
    normal: new Float32Array(normal),
    shard: new Float32Array(shard),
    index: new Uint32Array([...lists[0], ...lists[1]]),
    bones: new Uint8Array(count * 4),
    weights: new Float32Array(Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : 1))),
  });
}
