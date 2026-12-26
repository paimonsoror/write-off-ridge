import * as THREE from 'three';
import { tileNoise } from '../noise.ts';

export const PUFF = 0;
export const SPARK = 1;
export const FLAME = 2;
export const SHARD = 3;

const CAPACITY = 420;

const VERTEX = /* glsl */ `
uniform vec2 uNear;
attribute vec4 iPlace;
attribute vec4 iTint;
attribute vec4 iMotion;
attribute float iKind;
varying vec2 vUv;
varying vec4 vTint;
varying float vKind;
void main() {
  vec4 mv = modelViewMatrix * vec4(iPlace.xyz, 1.0);
  vec2 c = position.xy;
  vec2 offset;
  if (iKind > 0.5 && iKind < 1.5) {
    // Sparks stretch along their on-screen motion.
    vec2 d = (mat3(viewMatrix) * iMotion.xyz).xy;
    float l = length(d);
    vec2 along = l > 1e-3 ? d / l : vec2(0.0, 1.0);
    offset = along * c.y * (iPlace.w + min(l * 0.035, 0.9)) + vec2(along.y, -along.x) * c.x * iPlace.w;
  } else {
    float s = sin(iMotion.w);
    float k = cos(iMotion.w);
    offset = vec2(c.x * k - c.y * s, c.x * s + c.y * k) * iPlace.w;
  }
  mv.xy += offset;
  // Lean soft sprites toward the camera so the road does not slice them.
  float lean = iKind < 0.5 ? iPlace.w : iKind > 1.5 && iKind < 2.5 ? max(0.0, iPlace.w - 0.6) : 0.0;
  mv.xyz *= 1.0 - min(0.4, lean * 0.45 / max(1.0, -mv.z));
  gl_Position = projectionMatrix * mv;
  float cell = floor(iKind + 0.5);
  vUv = (c + 0.5 + vec2(mod(cell, 2.0), floor(cell / 2.0))) * 0.5;
  vTint = iTint;
  // Smoke that drifts between the car and the lens thins out instead of hiding everything.
  if (iKind < 0.5) vTint.a *= smoothstep(uNear.x, uNear.y, -mv.z);
  vKind = cell;
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uAtlas;
varying vec2 vUv;
varying vec4 vTint;
varying float vKind;
void main() {
  vec4 t = texture2D(uAtlas, vUv);
  float a = t.a * vTint.a;
  if (a < 0.003) discard;
  // Encode first, multiply by alpha second: the other way round faint sprites come out garish.
  gl_FragColor = vec4(vTint.rgb * t.rgb, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Premultiplied: smoke hides what is behind it. Sparks and flame mostly add, but in daylight they
  // need some cover too or they wash out to white.
  float cover = vKind < 0.5 || vKind > 2.5 ? 1.0 : vKind > 1.5 ? 0.5 : 0.8;
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * cover);
}
`;

/** Painted once: a new car, or the same one with other parts on, reuses the picture. */
let painted: HTMLCanvasElement | null = null;

function atlasTexture(): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture((painted ??= paintAtlas()));
  tex.generateMipmaps = true;
  return tex;
}

function paintAtlas(): HTMLCanvasElement {
  const size = 256;
  const half = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  let seed = 11;
  const rnd = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const glow = (x: number, y: number, r: number, stops: readonly (readonly [number, string])[]): void => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    for (const [t, c] of stops) g.addColorStop(t, c);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  };
  // The texture is flipped vertically, so cell row 0 is the bottom half of the canvas.
  const origin = (cell: number): [number, number] => [(cell % 2) * half, cell < 2 ? half : 0];

  // Smoke: a ragged ball, lit from above, with holes worn into its edge by noise.
  let [ox, oy] = origin(PUFF);
  const puff = ctx.createImageData(half, half);
  for (let y = 0; y < half; y++) {
    for (let x = 0; x < half; x++) {
      const u = (x / half) * 2 - 1;
      const v = (y / half) * 2 - 1;
      const r = Math.hypot(u, v);
      const n = tileNoise((x / half) * 5, (y / half) * 5, 5, 3) * 0.55 + tileNoise((x / half) * 11, (y / half) * 11, 11, 4) * 0.3 + tileNoise((x / half) * 23, (y / half) * 23, 23, 5) * 0.15;
      const body = Math.min(1, Math.max(0, (0.93 - r) * 1.7));
      const a = Math.min(1, Math.max(0, body * 1.25 - (1 - n) * 0.72 * (0.45 + r)));
      const lit = 0.78 - v * 0.16 + (n - 0.5) * 0.5;
      const i = (y * half + x) * 4;
      puff.data[i] = puff.data[i + 1] = puff.data[i + 2] = Math.min(255, Math.max(0, lit * 255));
      puff.data[i + 3] = a * 235;
    }
  }
  ctx.putImageData(puff, ox, oy);
  [ox, oy] = origin(SPARK);
  glow(ox + half / 2, oy + half / 2, half * 0.48, [
    [0, 'rgba(255,255,255,1)'],
    [0.25, 'rgba(255,255,255,0.75)'],
    [1, 'rgba(255,255,255,0)'],
  ]);
  [ox, oy] = origin(FLAME);
  for (let i = 0; i < 14; i++) {
    const t = i / 13;
    glow(ox + half / 2 + (rnd() - 0.5) * half * 0.3 * (1 - t), oy + half * (0.68 - t * 0.42), half * (0.29 - t * 0.17), [
      [0, 'rgba(255,255,255,0.3)'],
      [0.45, 'rgba(255,240,220,0.16)'],
      [1, 'rgba(255,220,200,0)'],
    ]);
  }
  [ox, oy] = origin(SHARD);
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.moveTo(ox + half * 0.3, oy + half * 0.2);
  ctx.lineTo(ox + half * 0.75, oy + half * 0.42);
  ctx.lineTo(ox + half * 0.4, oy + half * 0.8);
  ctx.closePath();
  ctx.fill();
  return canvas;
}

/** One instanced draw for every spark, puff, flame and glass fragment a car throws. */
export class ParticlePool {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private live = 0;
  private readonly place = new Float32Array(CAPACITY * 4);
  private readonly tint = new Float32Array(CAPACITY * 4);
  private readonly motion = new Float32Array(CAPACITY * 4);
  private readonly kind = new Float32Array(CAPACITY);
  private readonly age = new Float32Array(CAPACITY);
  private readonly life = new Float32Array(CAPACITY);
  private readonly grow = new Float32Array(CAPACITY);
  private readonly spin = new Float32Array(CAPACITY);
  private readonly alpha = new Float32Array(CAPACITY);
  private readonly attributes: THREE.InstancedBufferAttribute[];
  private readonly atlas = atlasTexture();
  /** Puffs are invisible closer than x metres to the camera and whole beyond y. */
  readonly near = new THREE.Vector2(1.2, 4.5);

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (a: Float32Array, n: number): THREE.InstancedBufferAttribute => {
      const b = new THREE.InstancedBufferAttribute(a, n);
      b.setUsage(THREE.DynamicDrawUsage);
      return b;
    };
    this.attributes = [attr(this.place, 4), attr(this.tint, 4), attr(this.motion, 4), attr(this.kind, 1)];
    ['iPlace', 'iTint', 'iMotion', 'iKind'].forEach((n, i) => g.setAttribute(n, this.attributes[i]!));
    g.instanceCount = 0;
    const m = new THREE.ShaderMaterial({
      uniforms: { uAtlas: { value: this.atlas }, uNear: { value: this.near } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.mesh.visible = false;
  }

  get count(): number {
    return this.live;
  }

  /** When full, the newest request replaces the slot closest to dying of old age. */
  spawn(
    kind: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    grow: number,
    life: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    let i = this.live;
    if (i >= CAPACITY) {
      i = Math.floor(Math.random() * CAPACITY);
      if (kind === PUFF && this.kind[i] !== PUFF) return;
    } else this.live++;
    const o = i * 4;
    this.place[o] = x;
    this.place[o + 1] = y;
    this.place[o + 2] = z;
    this.place[o + 3] = size;
    this.motion[o] = vx;
    this.motion[o + 1] = vy;
    this.motion[o + 2] = vz;
    this.motion[o + 3] = kind === FLAME ? (Math.random() - 0.5) * 0.7 : Math.random() * 6.283;
    this.tint[o] = r;
    this.tint[o + 1] = g;
    this.tint[o + 2] = b;
    this.tint[o + 3] = 0;
    this.kind[i] = kind;
    this.age[i] = 0;
    this.life[i] = life;
    this.grow[i] = grow;
    this.alpha[i] = a;
    this.spin[i] = kind === SHARD ? (Math.random() - 0.5) * 24 : kind === PUFF ? (Math.random() - 0.5) * 1.2 : 0;
  }

  private copy(from: number, to: number): void {
    for (let k = 0; k < 4; k++) {
      this.place[to * 4 + k] = this.place[from * 4 + k]!;
      this.tint[to * 4 + k] = this.tint[from * 4 + k]!;
      this.motion[to * 4 + k] = this.motion[from * 4 + k]!;
    }
    this.kind[to] = this.kind[from]!;
    this.age[to] = this.age[from]!;
    this.life[to] = this.life[from]!;
    this.grow[to] = this.grow[from]!;
    this.alpha[to] = this.alpha[from]!;
    this.spin[to] = this.spin[from]!;
  }

  /** `ground*` is a plane sparks and glass bounce off. */
  update(dt: number, groundPoint: THREE.Vector3, groundNormal: THREE.Vector3): void {
    const { place, motion, tint } = this;
    for (let i = 0; i < this.live; i++) {
      const t = (this.age[i] = this.age[i]! + dt) / this.life[i]!;
      if (t >= 1) {
        this.live--;
        if (i < this.live) this.copy(this.live, i);
        i--;
        continue;
      }
      const o = i * 4;
      const kind = this.kind[i]!;
      const heavy = kind === SPARK || kind === SHARD;
      if (heavy) {
        motion[o + 1] = motion[o + 1]! - 9.81 * dt;
        const h =
          (place[o]! - groundPoint.x) * groundNormal.x +
          (place[o + 1]! - groundPoint.y) * groundNormal.y +
          (place[o + 2]! - groundPoint.z) * groundNormal.z;
        const vn = motion[o]! * groundNormal.x + motion[o + 1]! * groundNormal.y + motion[o + 2]! * groundNormal.z;
        if (h < 0.02 && vn < 0) {
          motion[o] = (motion[o]! - groundNormal.x * vn * 1.4) * 0.8;
          motion[o + 1] = (motion[o + 1]! - groundNormal.y * vn * 1.4) * 0.8;
          motion[o + 2] = (motion[o + 2]! - groundNormal.z * vn * 1.4) * 0.8;
        }
      } else {
        const drag = kind === FLAME ? 1 : Math.max(0, 1 - dt * 2.2);
        motion[o] = motion[o]! * drag;
        motion[o + 1] = motion[o + 1]! * drag + (kind === FLAME ? 1.6 : 0.7) * dt;
        motion[o + 2] = motion[o + 2]! * drag;
      }
      place[o] = place[o]! + motion[o]! * dt;
      place[o + 1] = place[o + 1]! + motion[o + 1]! * dt;
      place[o + 2] = place[o + 2]! + motion[o + 2]! * dt;
      place[o + 3] = Math.max(0.001, place[o + 3]! + this.grow[i]! * dt);
      motion[o + 3] = motion[o + 3]! + this.spin[i]! * dt;
      // Flames redden as they burn out.
      if (kind === FLAME) tint[o + 1] = tint[o + 1]! * (1 - dt * 2.4);
      const fadeIn = heavy ? 1 : Math.min(1, t * 9);
      tint[o + 3] = this.alpha[i]! * fadeIn * (kind === SPARK ? 1 - t * t : 1 - t);
    }
    this.mesh.geometry.instanceCount = this.live;
    this.mesh.visible = this.live > 0;
    if (this.live > 0) {
      for (const a of this.attributes) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, this.live * a.itemSize);
        a.needsUpdate = true;
      }
    }
  }

  clear(): void {
    this.live = 0;
    this.mesh.geometry.instanceCount = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.atlas.dispose();
  }
}
