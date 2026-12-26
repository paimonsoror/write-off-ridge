import * as THREE from 'three';
import type { V3 } from '../mesh/geo.ts';

/**
 * One small panel on the bars: a picture drawn once, with needles, digits and a bar graph moved by
 * uniforms, so nothing is uploaded while riding.
 */
export interface DialPlan {
  /** The bone that carries it. */
  on: string;
  at: V3;
  /** Radians it leans back from upright, to face the rider. */
  tilt: number;
  size: readonly [width: number, height: number];
  round?: boolean;
  /** Draws the face on a canvas `w` by `h` pixels. */
  face: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  needle?: { at: readonly [u: number, v: number]; length: number; from: number; to: number; shows: 'speed' | 'rpm'; max: number; color: number };
  digits?: { at: readonly [u: number, v: number]; height: number; shows: 'speed' | 'fare'; color: number };
  gear?: { at: readonly [u: number, v: number]; height: number; color: number };
  /** Rev or battery bar: left, bottom, width, height. */
  bar?: { box: readonly [number, number, number, number]; shows: 'rpm' | 'charge'; color: number };
  lamp?: { at: readonly [u: number, v: number]; radius: number };
}

const FACE_W = 512;
const DIGIT_H = 80;
const GLYPHS = '0123456789NR- ';

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uSheet;
uniform float uSplit;
uniform float uAspect;
uniform vec4 uNeedle;
uniform vec3 uNeedleColor;
uniform float uAngle;
uniform vec3 uDigitsAt;
uniform vec3 uDigitsColor;
uniform float uGlyphs[4];
uniform vec3 uGearAt;
uniform vec3 uGearColor;
uniform float uGear;
uniform vec4 uBar;
uniform vec3 uBarColor;
uniform float uLevel;
uniform vec3 uLamp;
uniform float uAlarm;
uniform float uCrack;

float glyph(vec2 p, float id) {
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return 0.0;
  return texture2D(uSheet, vec2((id + p.x) / ${GLYPHS.length.toFixed(1)}, p.y * uSplit)).r;
}

void main() {
  // Height is 1 in these units, so that round things are round.
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  vec3 c = texture2D(uSheet, vec2(vUv.x, uSplit + vUv.y * (1.0 - uSplit))).rgb;
  if (uBar.z > 0.0) {
    vec2 q = (vUv - uBar.xy) / uBar.zw;
    if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 && q.x < uLevel && fract(q.x * 16.0) > 0.16) c = mix(uBarColor, vec3(1.0, 0.08, 0.03), smoothstep(0.76, 0.8, q.x) * step(0.0, uBarColor.r - uBarColor.g + 1.0));
  }
  if (uDigitsAt.z > 0.0) {
    vec2 q = (p - vec2(uDigitsAt.x * uAspect, uDigitsAt.y)) / uDigitsAt.z;
    float wide = 0.62;
    float lit = 0.0;
    for (int i = 0; i < 4; i++) lit = max(lit, glyph(vec2((q.x - (float(i) - 2.0) * wide) / wide, q.y + 0.5), uGlyphs[i]));
    c = mix(c, uDigitsColor, lit);
  }
  if (uGearAt.z > 0.0) {
    vec2 q = (p - vec2(uGearAt.x * uAspect, uGearAt.y)) / uGearAt.z;
    c = mix(c, uGearColor, glyph(vec2(q.x / 0.62 + 0.5, q.y + 0.5), uGear));
  }
  if (uNeedle.z > 0.0) {
    vec2 q = p - vec2(uNeedle.x * uAspect, uNeedle.y);
    vec2 dir = vec2(sin(uAngle), cos(uAngle));
    float t = clamp(dot(q, dir), -uNeedle.z * 0.18, uNeedle.z);
    float d = length(q - dir * t) - mix(0.022, 0.009, max(t, 0.0) / uNeedle.z);
    float w = max(fwidth(d), 1e-4);
    c = mix(c, uNeedleColor, smoothstep(w, -w, d));
    float cap = length(q) - 0.055;
    c = mix(c, vec3(0.02), smoothstep(w, -w, cap));
  }
  if (uLamp.z > 0.0) {
    float d = length(p - vec2(uLamp.x * uAspect, uLamp.y)) - uLamp.z;
    float w = max(fwidth(d), 1e-4);
    c = mix(c, mix(vec3(0.1, 0.02, 0.02), vec3(1.0, 0.12, 0.04), uAlarm), smoothstep(w, -w, d));
  }
  // Three straight cracks are plenty on something this small.
  if (uCrack > 0.0) {
    vec2 q = p - vec2(uAspect * 0.62, 0.55);
    float web = 1.0;
    for (int i = 0; i < 5; i++) {
      float a = float(i) * 1.31 + 0.4;
      vec2 n = vec2(sin(a), cos(a));
      if (dot(q, vec2(n.y, -n.x)) > 0.0) web = min(web, abs(dot(q, n) + 0.03 * sin(dot(q, vec2(n.y, -n.x)) * 14.0)));
    }
    c = mix(c, vec3(0.86), uCrack * smoothstep(0.011, 0.004, web) * 0.8);
  }
  gl_FragColor = vec4(c * 0.92, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class Instruments {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly plan: DialPlan;
  private readonly topSpeed: number;
  private readonly sheet: THREE.CanvasTexture;
  private speed = 0;
  private rpm = 0;
  private fare = 1;

  constructor(plan: DialPlan, topSpeed: number) {
    this.plan = plan;
    this.topSpeed = topSpeed;
    const [w, h] = plan.size;
    const aspect = w / h;
    const faceH = Math.round(FACE_W / aspect);
    const canvas = document.createElement('canvas');
    canvas.width = FACE_W;
    canvas.height = faceH + DIGIT_H;
    const ctx = canvas.getContext('2d')!;
    plan.face(ctx, FACE_W, faceH);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, faceH, FACE_W, DIGIT_H);
    ctx.fillStyle = '#fff';
    ctx.font = `900 ${DIGIT_H * 0.86}px "Arial Black", Impact, "DejaVu Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cell = FACE_W / GLYPHS.length;
    [...GLYPHS].forEach((g, i) => ctx.fillText(g, (i + 0.5) * cell, faceH + DIGIT_H * 0.54, cell * 0.92));
    this.sheet = new THREE.CanvasTexture(canvas);
    this.sheet.colorSpace = THREE.SRGBColorSpace;
    this.sheet.anisotropy = 4;

    const color = (hex: number): THREE.Color => new THREE.Color(hex);
    const { needle, digits, gear, bar, lamp } = plan;
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        uSheet: { value: this.sheet },
        uSplit: { value: DIGIT_H / (faceH + DIGIT_H) },
        uAspect: { value: aspect },
        uNeedle: { value: needle ? new THREE.Vector4(...needle.at, needle.length, 0) : new THREE.Vector4() },
        uNeedleColor: { value: color(needle?.color ?? 0) },
        uAngle: { value: 0 },
        uDigitsAt: { value: digits ? new THREE.Vector3(...digits.at, digits.height) : new THREE.Vector3() },
        uDigitsColor: { value: color(digits?.color ?? 0) },
        uGlyphs: { value: [13, 13, 13, 0] },
        uGearAt: { value: gear ? new THREE.Vector3(...gear.at, gear.height) : new THREE.Vector3() },
        uGearColor: { value: color(gear?.color ?? 0) },
        uGear: { value: 10 },
        uBar: { value: bar ? new THREE.Vector4(...bar.box) : new THREE.Vector4() },
        uBarColor: { value: color(bar?.color ?? 0) },
        uLevel: { value: 0 },
        uLamp: { value: lamp ? new THREE.Vector3(...lamp.at, lamp.radius) : new THREE.Vector3() },
        uAlarm: { value: 0 },
        uCrack: { value: 0 },
      },
    });
    const g = plan.round ? new THREE.CircleGeometry(h / 2, 28) : new THREE.PlaneGeometry(w, h);
    g.rotateX(-plan.tilt).translate(...plan.at);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.name = 'instruments';
    this.mesh.matrixAutoUpdate = false;
    this.mesh.frustumCulled = false;
  }

  /** `carrier` is the matrix of the bone it is bolted to. */
  /** `sunk` is how far dents have moved the metal it is mounted on. */
  update(dt: number, carrier: THREE.Matrix4, sunk: THREE.Vector3, kmh: number, rpm01: number, gear: number, damage: number, time: number): void {
    this.mesh.matrix.makeTranslation(sunk).premultiply(carrier);
    this.mesh.matrixWorldNeedsUpdate = true;
    const ease = 1 - Math.exp(-dt * 14);
    this.speed += (Math.abs(kmh) - this.speed) * ease;
    this.rpm += (rpm01 - this.rpm) * ease;
    this.fare = Math.min(99.99, this.fare + dt * (0.02 + Math.abs(kmh) * 0.0011));
    const u = this.mesh.material.uniforms;
    const { needle, digits, bar } = this.plan;
    const jitter = damage > 45 ? Math.sin(time * 37) * Math.sin(time * 11.3) * 0.06 : 0;
    if (needle) {
      const share = Math.min(1.04, (needle.shows === 'speed' ? this.speed : this.rpm * needle.max) / needle.max) + jitter;
      u['uAngle']!.value = needle.from + (needle.to - needle.from) * share;
    }
    if (digits) this.spell(u['uGlyphs']!.value as number[], digits.shows === 'speed' ? Math.round(this.speed) : Math.round(this.fare * 100), digits.shows === 'fare');
    u['uGear']!.value = gear < 0 ? 11 : gear === 0 ? 10 : Math.min(9, gear);
    if (bar) u['uLevel']!.value = bar.shows === 'rpm' ? 0.06 + this.rpm * 0.94 + jitter : Math.max(0.05, 0.9 - (this.speed / this.topSpeed) * 0.3 - damage * 0.006);
    u['uAlarm']!.value = damage > 40 && Math.sin(time * 8) > 0 ? 1 : 0;
    u['uCrack']!.value = damage > 55 ? 1 : 0;
  }

  private spell(out: number[], value: number, isPadded: boolean): void {
    let left = Math.max(0, value);
    for (let i = 3; i >= 0; i--) {
      out[i] = left > 0 || i === 3 || (isPadded && i > 0) ? left % 10 : 13;
      left = Math.floor(left / 10);
    }
  }

  reset(): void {
    this.speed = this.rpm = 0;
    this.fare = 1;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.sheet.dispose();
  }
}

/** Ring of ticks with numbers, for clock faces. Angles in radians, 0 straight up, clockwise. */
export function drawScale(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, from: number, to: number, labels: readonly (string | number)[], color: string, size: number): void {
  const count = (labels.length - 1) * 4;
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${size}px "Arial Black", Impact, "DejaVu Sans", sans-serif`;
  for (let i = 0; i <= count; i++) {
    const a = from + ((to - from) * i) / count;
    const isBig = i % 4 === 0;
    ctx.lineWidth = r * (isBig ? 0.05 : 0.025);
    ctx.beginPath();
    ctx.moveTo(cx + Math.sin(a) * r, cy - Math.cos(a) * r);
    ctx.lineTo(cx + Math.sin(a) * r * (isBig ? 0.84 : 0.91), cy - Math.cos(a) * r * (isBig ? 0.84 : 0.91));
    ctx.stroke();
    if (isBig) ctx.fillText(String(labels[i / 4]), cx + Math.sin(a) * r * 0.66, cy - Math.cos(a) * r * 0.66);
  }
}
