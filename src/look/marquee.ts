import * as THREE from 'three';
import type { Headline } from '../shared/contract.ts';

const INK = '#051a16';
const WIDTH = 2048;

/** Metres from the middle of the car back to the letters: further than any trailer reaches. */
const BEHIND = 14;
const FONT = 'Overpass';

/**
 * A headline laid out on the screen like type, but standing at a distance: the car covers part of its
 * own name, and the game's own pen draws around both. Nothing but the car can stand in front of it.
 */
export class Marquee {
  readonly mesh: THREE.Mesh;
  private readonly canvas = document.createElement('canvas');
  private readonly texture = new THREE.CanvasTexture(this.canvas);
  private readonly uniforms = {
    tLetters: { value: this.texture },
    uBox: { value: new THREE.Vector4() },
    uDepth: { value: 0.9 },
  };
  private readonly point = new THREE.Vector3();
  private shown: { key: string; headline: Headline; width: number; height: number } | null = null;

  /** `subject`: whoever stands in front of the letters. */
  constructor(subject: () => THREE.Vector3Like) {
    const geometry = new THREE.PlaneGeometry(1, 1);
    const material = new THREE.ShaderMaterial({
      depthFunc: THREE.AlwaysDepth,
      uniforms: this.uniforms,
      vertexShader: `varying vec2 vUv; uniform vec4 uBox; uniform float uDepth;
        void main() { vUv = uv; vec2 at = mix(uBox.xy, uBox.zw, uv) * 2.0 - 1.0; gl_Position = vec4(at, uDepth, 1.0); }`,
      fragmentShader: `varying vec2 vUv; uniform sampler2D tLetters;
        void main() { vec4 c = texture2D(tLetters, vUv); if (c.a < 0.5) discard; gl_FragColor = vec4(c.rgb / c.a, 0.0); }`,
    });
    this.texture.generateMipmaps = true;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.anisotropy = 4;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
    // Smoke is drawn later and would hide the words: once it is done, they go down again where they still show.
    const again = material.clone();
    Object.assign(again, { uniforms: this.uniforms, depthFunc: THREE.EqualDepth, transparent: true, blending: THREE.NoBlending });
    const overSmoke = new THREE.Mesh(geometry, again);
    overSmoke.frustumCulled = false;
    overSmoke.renderOrder = 100;
    this.mesh.add(overSmoke);
    this.mesh.onBeforeRender = (_r, _s, camera) => {
      this.point.copy(subject()).applyMatrix4(camera.matrixWorldInverse);
      this.point.z -= BEHIND;
      this.uniforms.uDepth.value = this.point.applyMatrix4(camera.projectionMatrix).z;
    };
  }

  /** Lets a car cover the letters. Call once for every car added to the scene. */
  static lift(car: THREE.Object3D): void {
    car.traverse((o) => {
      if (o instanceof THREE.Mesh && !(o.material as THREE.Material).transparent) o.renderOrder = 10;
    });
  }

  /** Puts up a headline, or takes it down. `width` and `height`: size of the screen in pixels. */
  show(headline: Headline | null, width: number, height: number): void {
    this.mesh.visible = headline !== null;
    if (!headline) return;
    const key = JSON.stringify([headline, width, height]);
    if (key === this.shown?.key) return;
    this.shown = { key, headline, width, height };
    if (document.fonts.check(`900 100px ${FONT}`)) this.letter(headline, width / height);
    else void document.fonts.load(`900 100px ${FONT}`).then(() => {
      if (this.shown?.key === key) this.letter(headline, width / height);
    });
  }

  /** Fits the headline to the same place on a screen of another size. */
  resize(width: number, height: number): void {
    if (this.shown && this.mesh.visible) this.show(this.shown.headline, width, height);
  }

  dispose(): void {
    this.texture.dispose();
    this.mesh.geometry.dispose();
    for (const mesh of [this.mesh, ...this.mesh.children]) ((mesh as THREE.Mesh).material as THREE.Material).dispose();
  }

  private letter({ text, color, area }: Headline, screenAspect: number): void {
    const { canvas } = this;
    const height = Math.round((WIDTH * (area.bottom - area.top)) / ((area.right - area.left) * screenAspect));
    // The graphics card keeps a texture's size for life.
    if (canvas.height !== height) this.texture.dispose();
    canvas.width = WIDTH;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    const pad = 34;
    const room = WIDTH - pad * 2 - height * 0.12;
    // Cap height of Overpass is 0.7 of its size.
    let size = (height - pad * 2) / 0.76;
    const font = (px: number): string => `900 ${px}px ${FONT}`;
    ctx.font = font(size);
    // Letters give a little before the whole line shrinks.
    const natural = ctx.measureText(text).width;
    const squeeze = Math.min(1.12, Math.max(0.72, room / natural));
    if (natural * squeeze > room) size *= room / (natural * squeeze);
    ctx.font = font(size);
    const w = ctx.measureText(text).width * squeeze;
    const x = (WIDTH - w) / 2;
    const base = (height + size * 0.7) / 2;
    ctx.translate(x, base);
    ctx.transform(squeeze, 0, -0.14 * squeeze, 1, 0, 0);
    ctx.lineJoin = 'round';
    // The block the letters are cut from, leaning away from the light.
    const deep = size * 0.075;
    ctx.fillStyle = INK;
    for (let k = deep; k > 0; k -= 1.5) ctx.fillText(text, -k * 0.7, k);
    const edge = (style: string, thickness: number, at = 0): void => {
      ctx.strokeStyle = style;
      ctx.lineWidth = size * thickness;
      ctx.strokeText(text, -at * 0.7, at);
    };
    edge(INK, 0.045, deep);
    edge(INK, 0.12);
    // A white edge, so any colour stands off rock, sky or sea.
    edge('#fff', 0.075);
    edge(INK, 0.024);
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    ctx.resetTransform();
    this.hatch(ctx, text, size, squeeze, x, base, w);
    this.uniforms.uBox.value.set(area.left, 1 - area.bottom, area.right, 1 - area.top);
    this.texture.needsUpdate = true;
  }

  /** Pen strokes in the lower part of each letter, like the shade on the cars. */
  private hatch(ctx: CanvasRenderingContext2D, text: string, size: number, squeeze: number, x: number, base: number, w: number): void {
    const layer = document.createElement('canvas');
    layer.width = ctx.canvas.width;
    layer.height = ctx.canvas.height;
    const pen = layer.getContext('2d')!;
    pen.strokeStyle = '#26378f';
    pen.lineCap = 'round';
    for (let s = -size; s < w + size; s += size * 0.052) {
      const jitter = Math.sin(s * 12.9) * size * 0.06;
      pen.lineWidth = size * (0.008 + 0.006 * Math.abs(Math.sin(s)));
      pen.beginPath();
      pen.moveTo(x + s, base + size * 0.02);
      pen.lineTo(x + s + size * 0.16, base - size * 0.17 + jitter);
      pen.stroke();
    }
    pen.globalCompositeOperation = 'destination-in';
    pen.font = ctx.font;
    pen.translate(x, base);
    pen.transform(squeeze, 0, -0.14 * squeeze, 1, 0, 0);
    pen.fillText(text, 0, 0);
    ctx.drawImage(layer, 0, 0);
  }
}
