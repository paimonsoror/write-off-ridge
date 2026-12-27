import * as THREE from 'three';
import { BACKDROP_STEP } from './ink-materials.ts';

export const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/**
 * Finds edges in the depth buffer and inks them.
 *
 * One over the distance changes evenly across any flat surface on screen, so a sample minus the
 * average of its two neighbours is zero on every plane, however steep, and what is left over is
 * either a gap (an outline) or a fold (a crease). No normals needed.
 */
const FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uTexel;
/** 1 / far, 1 / near - 1 / far, and metres per pixel at one metre. */
uniform vec3 uLens;
/** outline, weight, crease, punch */
uniform vec4 uPen;
/** Toward the light, on screen. */
uniform vec2 uSun;
uniform vec3 uHaze;
/** Line width in units of 1080p pixels. */
uniform float uWide;
/** 0 = the full weight of ink everywhere. */
uniform float uCalm;
/** Metres between which thick fog swallows the lines. */
uniform vec2 uVeil;

const float SKY = ${(1 - 3.2 * BACKDROP_STEP).toFixed(8)};

void main() {
  vec4 paint = texture2D(tColor, vUv);
  vec3 color = paint.rgb;
  float d = texture2D(tDepth, vUv).x;

  // A tight ring. A wider one, on the diagonals, follows for whatever is close.
  vec2 r = uTexel * uWide;
  vec4 near4 = vec4(
    texture2D(tDepth, vUv + vec2(r.x, 0.0)).x, texture2D(tDepth, vUv - vec2(r.x, 0.0)).x,
    texture2D(tDepth, vUv + vec2(0.0, r.y)).x, texture2D(tDepth, vUv - vec2(0.0, r.y)).x);
  float line = 0.0;
  float z = 3000.0;

  if (min(d, min(min(near4.x, near4.y), min(near4.z, near4.w))) > SKY) {
    // Clouds and headlands have no distance, only an edge.
    vec4 e = abs(near4 - d);
    line = step(${(BACKDROP_STEP * 0.7).toExponential(2)}, max(max(e.x, e.y), max(e.z, e.w))) * uPen.x * 0.55;
  } else {
    // Slopes of 1 / distance, taken as differences first so nothing is lost to rounding.
    // Positive where the neighbour is farther away. The nearest surface sets the scale.
    vec4 a = (near4 - d) * uLens.y;
    float q = uLens.x + (1.0 - d) * uLens.y;
    z = 1.0 / (q - min(0.0, min(min(a.x, a.y), min(a.z, a.w))));
    float pixel = uLens.z * uWide;
    vec2 bend = vec2(a.x + a.y, a.z + a.w) * z;
    // Slope of the surface itself, from whichever side is smoother. The lip of a groove has none.
    vec2 slope = min(min(abs(a.xz), abs(a.yw)), 0.5 * abs(a.xz - a.yw)) * z / pixel;
    float facing = 1.0 / (1.0 + dot(slope, slope));

    // Gaps, as a share of the distance; folds, as an angle.
    vec2 gap = smoothstep(0.02, 0.07, abs(bend));
    float from = 0.42 + z * 0.012;
    vec2 fold = smoothstep(from, from + 0.5, abs(bend) / pixel * facing);
    // A blade of grass or a wire has the background on both sides. Ink on it would swallow it whole.
    float sliver = max(min(a.x, a.y), min(a.z, a.w)) * z;
    // Close by there is room for it, and shut lines need it.
    float slim = smoothstep(7.0, 16.0, z);
    float solid = 1.0 - slim * smoothstep(0.02, 0.07, sliver);
    float whole = 1.0 - slim * smoothstep(2.0, 5.0, sliver / pixel);
    float crease = max(fold.x, fold.y) * whole;

    float edge = max(gap.x, gap.y);
    // Far away, ink only the pixel outside the object: it keeps its colour, and the line stays thin.
    float outside = step(min(bend.x, bend.y), -0.02);
    float outline = edge * mix(outside, 1.0, 1.0 - smoothstep(28.0, 90.0, z)) * solid;

    if (z < 36.0) {
      vec2 R = r * 1.62;
      vec4 wide4 = vec4(
        texture2D(tDepth, vUv + R).x, texture2D(tDepth, vUv - R).x,
        texture2D(tDepth, vUv + vec2(R.x, -R.y)).x, texture2D(tDepth, vUv + vec2(-R.x, R.y)).x);
      vec4 c = (wide4 - d) * uLens.y * z;
      vec2 bow = abs(vec2(c.x + c.y, c.z + c.w));
      float thin = max(min(c.x, c.y), min(c.z, c.w));
      // Heavier on the side turned away from the sun, as if the pen leaned there.
      vec2 lean = vec2(c.y - c.x + c.w - c.z, c.y - c.x + c.z - c.w);
      float heavy = 0.5 - 0.5 * dot(lean / max(length(lean), 1e-9), uSun);
      float brush = uPen.y * (1.0 - smoothstep(5.0, 36.0, z)) * mix(0.35, 1.0, heavy);
      // One diagonal is the ragged end of a line, both are its body.
      float body = dot(smoothstep(0.02, 0.07, bow), vec2(0.5));
      outline = max(outline * mix(0.72, 1.0, body), body * min(brush, 1.0)) * solid * (1.0 - 0.8 * slim * smoothstep(0.02, 0.07, thin));
      // A shut line can fall between pixels. The wider ring finds it and keeps it whole.
      vec2 seam = smoothstep(from * 1.6, from * 1.6 + 1.2, bow / (pixel * 2.29) * facing);
      crease = max(crease, dot(seam, vec2(0.38)) * whole);
    }
    outline *= uPen.x * mix(1.0, 0.42, smoothstep(40.0, 420.0, z)) * (1.0 - smoothstep(900.0, 2200.0, z));
    crease *= uPen.z * (1.0 - smoothstep(30.0, 130.0, z));
    line = max(outline, crease) * (1.0 - paint.a);
    // A shut line thinner than a pixel comes and goes along its length. Half strength hides the gaps.
    vec2 groove = -max(a.xz, a.yw) * z / pixel;
    if (max(groove.x, groove.y) > 1.5) {
      vec2 across = groove.x > groove.y ? vec2(uTexel.x, 0.0) : vec2(0.0, uTexel.y);
      color = mix(color, 0.5 * (texture2D(tColor, vUv + across).rgb + texture2D(tColor, vUv - across).rgb), 0.5);
      line *= 0.45;
    }
  }

  if (paint.a > 0.3) {
    // Smoke, flame and glass leave their cover in alpha: draw round the whole shape.
    vec2 e = r * 1.3;
    float thinnest = min(
      min(texture2D(tColor, vUv + vec2(e.x, 0.0)).a, texture2D(tColor, vUv - vec2(e.x, 0.0)).a),
      min(texture2D(tColor, vUv + vec2(0.0, e.y)).a, texture2D(tColor, vUv - vec2(0.0, e.y)).a));
    line = max(line, smoothstep(0.2, 0.42, paint.a - thinnest) * uPen.x * 0.8 * (1.0 - smoothstep(30.0, 160.0, z)));
  }

  line *= 1.0 - smoothstep(uVeil.x, uVeil.y, z);
  float grey = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = max(vec3(0.0), mix(vec3(grey), color, 1.0 + uPen.w));
  vec3 ink = mix(vec3(0.02, 0.1, 0.085), uHaze * 0.62, smoothstep(160.0, 1500.0, z) * 0.85);
  if (uCalm > 0.0) {
    // Loud colours come down to the others' level. Hazard stripes are close and keep theirs.
    float far = smoothstep(14.0, 90.0, z) * step(z, 2900.0);
    float loud = max(color.r, max(color.g, color.b)) - min(color.r, min(color.g, color.b));
    color = mix(color, mix(vec3(grey), color, 0.72) * vec3(0.98, 1.0, 1.03), uCalm * far * smoothstep(0.25, 0.6, loud));
    float air = (1.0 - exp(-z / 900.0)) * 0.8 * step(z, 2900.0);
    color = mix(color, uHaze, air * uCalm);
    line *= mix(1.0, mix(1.0, 0.3, smoothstep(12.0, 120.0, z)), uCalm);
    ink = mix(ink, color * 0.26, uCalm * 0.8);
  }
  color = mix(color, ink, line);
  // Brightness rides along in alpha for the smoothing pass.
  gl_FragColor = vec4(color, dot(color, vec3(0.299, 0.587, 0.114)));
}`;

/**
 * Smooths stair-steps after the ink is down, so the lines are softened too: find which way the
 * brightness runs at a pixel and blur along the edge, never across it. Multisampling would need its
 * depth resolved for the outlines, and on integrated GPUs that alone costs more than the whole look.
 */
export const SMOOTH = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tInked;
uniform vec2 uTexel;
void main() {
  vec4 here = texture2D(tInked, vUv);
  vec4 corner = vec4(
    texture2D(tInked, vUv + vec2(-0.5, 0.5) * uTexel).a, texture2D(tInked, vUv + vec2(0.5, 0.5) * uTexel).a,
    texture2D(tInked, vUv + vec2(-0.5, -0.5) * uTexel).a, texture2D(tInked, vUv + vec2(0.5, -0.5) * uTexel).a);
  float low = min(here.a, min(min(corner.x, corner.y), min(corner.z, corner.w)));
  float high = max(here.a, max(max(corner.x, corner.y), max(corner.z, corner.w)));
  vec3 color = here.rgb;
  if (high - low > max(0.04, high * 0.1)) {
    vec2 along = vec2(corner.z + corner.w - corner.x - corner.y, corner.x + corner.z - corner.y - corner.w);
    float even = max((corner.x + corner.y + corner.z + corner.w) * 0.03, 0.008);
    along = clamp(along / (min(abs(along.x), abs(along.y)) + even), -8.0, 8.0) * uTexel;
    vec3 tight = 0.5 * (texture2D(tInked, vUv - along * 0.1667).rgb + texture2D(tInked, vUv + along * 0.1667).rgb);
    vec4 far = 0.5 * (texture2D(tInked, vUv - along * 0.5) + texture2D(tInked, vUv + along * 0.5));
    vec3 broad = 0.5 * (tight + far.rgb);
    float tone = dot(broad, vec3(0.299, 0.587, 0.114));
    color = tone < low || tone > high ? tight : broad;
  }
  gl_FragColor = vec4(color, 1.0);
}`;

/** From here on outlines get fainter by themselves. */
const LINES_FADE_M = 900;

/** Draws the scene off screen, then onto the canvas with its edges inked. */
export class InkPass {
  readonly pen = new THREE.Vector4();
  /** Line width, 1 = as in the game. */
  width = 1;
  private readonly target: THREE.WebGLRenderTarget;
  private readonly inked: THREE.WebGLRenderTarget;
  private readonly material: THREE.ShaderMaterial;
  private readonly smooth: THREE.ShaderMaterial;
  private readonly quad: THREE.Mesh;
  private readonly stage = new THREE.Scene();
  private readonly lens = new THREE.Vector3();
  private readonly sun = new THREE.Vector2();
  private readonly haze = new THREE.Color();
  private readonly veil = new THREE.Vector2();
  private readonly toLight = new THREE.Vector3();
  private readonly camera = new THREE.OrthographicCamera();

  constructor() {
    const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.target = new THREE.WebGLRenderTarget(1, 1, { depthTexture, stencilBuffer: false, colorSpace: THREE.SRGBColorSpace });
    // Materials write finished colours, exactly as they would to the canvas: same programs, and
    // smoke and glass blend the way they were painted. three calls that an XR target.
    this.target.texture.internalFormat = 'RGBA8';
    Object.assign(this.target, { isXRRenderTarget: true });
    this.material = new THREE.ShaderMaterial({
      name: 'ink-lines',
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        tColor: { value: this.target.texture },
        tDepth: { value: depthTexture },
        uTexel: { value: new THREE.Vector2() },
        uLens: { value: this.lens },
        uPen: { value: this.pen },
        uSun: { value: this.sun },
        uHaze: { value: this.haze },
        uWide: { value: 1 },
        uCalm: { value: 0 },
        uVeil: { value: this.veil },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.inked = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    this.smooth = new THREE.ShaderMaterial({
      name: 'ink-smooth',
      vertexShader: VERTEX,
      fragmentShader: SMOOTH,
      uniforms: { tInked: { value: this.inked.texture }, uTexel: this.material.uniforms['uTexel']! },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(triangle, this.material);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  set calm(amount: number) {
    this.material.uniforms['uCalm']!.value = amount;
  }

  setSize(width: number, height: number): void {
    if (this.target.width === width && this.target.height === height) return;
    this.target.setSize(width, height);
    this.inked.setSize(width, height);
    (this.material.uniforms['uTexel']!.value as THREE.Vector2).set(1 / width, 1 / height);
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, sunDirection: THREE.Vector3): void {
    const { info } = renderer;
    this.material.uniforms['uWide']!.value = Math.max(1, (this.target.height / 1080) * this.width);
    const wasAuto = info.autoReset;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    const { near, far } = camera;
    this.lens.set(1 / far, 1 / near - 1 / far, (2 * Math.tan((camera.fov * Math.PI) / 360)) / this.target.height);
    this.toLight.copy(sunDirection).transformDirection(camera.matrixWorldInverse);
    this.sun.set(this.toLight.x, this.toLight.y).normalize();
    if (scene.fog) this.haze.copy(scene.fog.color).convertLinearToSRGB();
    // What the fog hides must not stand there in outline. Where it closes farther off than lines reach, it changes nothing.
    if (scene.fog instanceof THREE.Fog && scene.fog.far < LINES_FADE_M) this.veil.set(THREE.MathUtils.lerp(scene.fog.near, scene.fog.far, 0.4), scene.fog.far);
    else this.veil.set(1e5, 2e5);
    // Leave the frame's draw counts readable.
    info.autoReset = false;
    this.quad.material = this.material;
    renderer.setRenderTarget(this.inked);
    renderer.render(this.stage, this.camera);
    this.quad.material = this.smooth;
    renderer.setRenderTarget(null);
    renderer.render(this.stage, this.camera);
    info.autoReset = wasAuto;
  }

  compile(renderer: THREE.WebGLRenderer): void {
    for (const [material, target] of [[this.material, this.inked], [this.smooth, null]] as const) {
      this.quad.material = material;
      renderer.setRenderTarget(target);
      renderer.compile(this.stage, this.camera);
    }
    renderer.setRenderTarget(null);
  }

  dispose(): void {
    this.target.dispose();
    this.target.depthTexture?.dispose();
    this.inked.dispose();
    this.material.dispose();
    this.smooth.dispose();
    this.quad.geometry.dispose();
  }
}
