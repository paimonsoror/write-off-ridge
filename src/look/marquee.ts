import * as THREE from 'three';
import type { Headline } from '../shared/contract.ts';

const INK = '#051a16';
const WIDTH = 2048;

/** Metres from the middle of the car back to the letters: further than any trailer reaches. */
const BEHIND = 14;
const FONT = 'Overpass';
/**
 * How much of a comic the letters are, in parts of their size: the block they are cut from, the ink line
 * around them, a white rim inside that. All of it at 0 is plain type.
 */
const LETTERING = { block: 0.035, line: 0.05, rim: 0 };
/** The rays stand this far behind the car, on the ground. */
const RAYS_BEHIND = 5;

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
  private readonly rays: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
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
    this.rays = this.createRays(subject);
    this.mesh.add(this.rays);
    this.mesh.onBeforeRender = (_r, _s, camera) => {
      this.point.copy(subject()).applyMatrix4(camera.matrixWorldInverse);
      this.point.z -= BEHIND;
      this.uniforms.uDepth.value = this.point.applyMatrix4(camera.projectionMatrix).z;
    };
  }

  /** A cardboard sun behind the car: a jagged half circle standing on the ground, in two tones. */
  private createRays(subject: () => THREE.Vector3Like): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
    const uniforms = {
      uDepth: this.uniforms.uDepth,
      uSun: { value: new THREE.Vector2() },
      uAspect: { value: 1 },
      uColor: { value: new THREE.Color() },
      uInk: { value: new THREE.Color(INK) },
    };
    const material = new THREE.ShaderMaterial({
      depthFunc: THREE.AlwaysDepth,
      uniforms,
      vertexShader: `varying vec2 vAt; uniform float uDepth; void main() { vAt = position.xy * 2.0; gl_Position = vec4(vAt, uDepth, 1.0); }`,
      fragmentShader: `varying vec2 vAt; uniform vec2 uSun; uniform float uAspect; uniform vec3 uColor; uniform vec3 uInk;
        const float RAYS = 34.0;
        void main() {
          vec2 from = (vAt - uSun) * vec2(uAspect, 1.0);
          float turn = atan(from.y, from.x) / 6.2831853 * RAYS;
          float spike = abs(fract(turn) - 0.5) * 2.0;
          float reach = 1.62 + 0.12 * sin(floor(turn) * 7.3) - 0.3 * spike;
          float inside = reach - length(from * vec2(0.92, 1.0));
          if (from.y < 0.0 || inside < 0.0) discard;
          bool isInk = inside < 0.03 || from.y < 0.014;
          gl_FragColor = vec4(isInk ? uInk : mod(floor(turn + 0.5), 2.0) < 1.0 ? uColor : mix(uColor, vec3(1.0), 0.45), 0.0);
        }`,
    });
    const rays = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    rays.frustumCulled = false;
    // Before the letters, and after the scenery it hides.
    rays.renderOrder = 4;
    rays.onBeforeRender = (_r, _s, camera) => {
      const { x, y, z } = subject();
      this.point.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
      const { x: aside } = this.point;
      camera.getWorldDirection(this.point).setY(0).setLength(RAYS_BEHIND);
      this.point.set(x + this.point.x, y - 0.6, z + this.point.z).applyMatrix4(camera.matrixWorldInverse);
      this.point.x = aside;
      this.point.applyMatrix4(camera.projectionMatrix);
      uniforms.uSun.value.set(this.point.x, this.point.y);
      uniforms.uAspect.value = (camera as THREE.PerspectiveCamera).aspect;
      material.uniformsNeedUpdate = true;
    };
    return rays;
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
    this.rays.visible = headline.rays !== undefined;
    if (headline.rays) this.rays.material.uniforms.uColor!.value.set(headline.rays);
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
    const { block, line, rim } = LETTERING;
    const deep = size * block;
    ctx.fillStyle = INK;
    for (let k = deep; k > 0; k -= 1.5) ctx.fillText(text, -k * 0.7, k);
    const edge = (style: string, thickness: number, at = 0): void => {
      if (thickness === 0) return;
      ctx.strokeStyle = style;
      ctx.lineWidth = size * thickness;
      ctx.strokeText(text, -at * 0.7, at);
    };
    edge(INK, line, deep);
    edge(INK, line + rim);
    edge('#fff', rim);
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    ctx.resetTransform();
    this.uniforms.uBox.value.set(area.left, 1 - area.bottom, area.right, 1 - area.top);
    this.texture.needsUpdate = true;
  }
}
