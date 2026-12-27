/**
 * Prints one picture from many: each look at the scene is a hair to the side, a moment later, from another spot on the
 * lens and under another corner of the sun. Their average has clean edges, soft shadows, real blur and no grain.
 * Each look counts for as much of a pixel as it covers, so cut-outs carry nothing of what was behind them.
 */
import * as THREE from 'three';
import { canvasOf } from './key-art-strokes.ts';

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const ADD = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tLook;
uniform float uShare;
void main() {
  vec4 c = texture2D(tLook, vUv);
  gl_FragColor = vec4(c.rgb * c.a, c.a) * uShare;
}`;

const PRINT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tSum;
void main() {
  vec4 c = texture2D(tSum, vUv);
  // Less than one step of colour, unevenly: a wide sky would show its steps.
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  gl_FragColor = c.a < 0.002 ? vec4(0.0) : vec4(c.rgb / c.a + grain / 255.0, min(1.0, c.a));
}`;

/** The i-th of a row of numbers from 0 to 1 that fill the gaps between them as evenly as can be. */
function spread(i: number, base: number): number {
  let [f, r] = [1, 0];
  for (let k = i + 1; k > 0; k = Math.floor(k / base)) {
    f /= base;
    r += f * (k % base);
  }
  return r;
}

/** What one look at the scene differs in. */
export interface Glance {
  /** 0 to 1 through the time the shutter is open, always later than the one before. */
  time: number;
  /** Pixels aside. */
  x: number;
  y: number;
  /** Points on a disc of radius 1: the lens, and the sun. */
  lens: readonly [number, number];
  sun: readonly [number, number];
}

const onDisc = (a: number, b: number): readonly [number, number] => [Math.sqrt(a) * Math.cos(b * Math.PI * 2), Math.sqrt(a) * Math.sin(b * Math.PI * 2)];
/** Pixels far from the middle count less: a tent, one and a half wide in all. */
const tent = (t: number): number => 0.8 * (t < 0.5 ? Math.sqrt(2 * t) - 1 : 1 - Math.sqrt(2 - 2 * t));

export class Darkroom {
  /** Where each look goes, in screen colours. */
  readonly look = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  private readonly sum = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  private readonly add = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: ADD, uniforms: { tLook: { value: this.look.texture }, uShare: { value: 1 } }, depthTest: false, depthWrite: false, toneMapped: false,
    transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
  });
  private readonly print = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: PRINT, uniforms: { tSum: { value: this.sum.texture } }, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
  private readonly quad: THREE.Mesh;
  private readonly stage = new THREE.Scene();
  private readonly flat = new THREE.OrthographicCamera();
  private readonly renderer: THREE.WebGLRenderer;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(triangle, this.add);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  /** `draw` puts one look at the scene into `look`. */
  develop(width: number, height: number, looks: number, draw: (glance: Glance) => void): HTMLCanvasElement {
    const { renderer } = this;
    renderer.setSize(width, height, false);
    this.look.setSize(width, height);
    this.sum.setSize(width, height);
    const auto = renderer.autoClear;
    const pixel = new Uint16Array(4);
    this.add.uniforms['uShare']!.value = 1 / looks;
    for (let i = 0; i < looks; i++) {
      draw({
        time: (i + 0.5) / looks,
        x: tent(spread(i, 2)), y: tent(spread(i, 3)),
        lens: onDisc(spread(i, 5), spread(i, 7)),
        sun: onDisc(spread(i, 11), spread(i, 13)),
      });
      this.quad.material = this.add;
      renderer.setRenderTarget(this.sum);
      renderer.autoClear = i === 0;
      renderer.render(this.stage, this.flat);
      renderer.autoClear = auto;
      // Never more than a few in the queue. Graphics drivers take seconds of work in one go for a crash.
      if (i % 4 === 3) renderer.readRenderTargetPixels(this.sum, 0, 0, 1, 1, pixel);
    }
    this.quad.material = this.print;
    renderer.setRenderTarget(null);
    renderer.render(this.stage, this.flat);
    const [canvas, ctx] = canvasOf(width, height);
    ctx.drawImage(renderer.domElement, 0, 0);
    return canvas;
  }
}
