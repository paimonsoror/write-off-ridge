import * as THREE from 'three';
import type { Vec3 } from '../shared/contract.ts';
import { SUN_DIRECTION } from '../track/sky.ts';
import { FilmLook } from './film/film-look.ts';
import { inkMaterials } from './ink-materials.ts';
import type { InkUniforms } from './ink-materials.ts';
import { InkPass } from './ink-pass.ts';
import { createInkTexture } from './ink-texture.ts';
import { STYLES } from './styles.ts';
import type { LookStyle } from './styles.ts';
import { sharpen } from './film/soft-shapes.ts';

export { STYLES } from './styles.ts';
export type { FilmStyle, InkStyle, LookStyle, StyleName } from './styles.ts';

export interface Look {
  /** Whether it draws reflections from `scene.environment`. If not, it brings a sky of its own. */
  readonly usesEnvironment: boolean;
  /** Everything it draws with has arrived. Wait for this before showing a first picture. */
  readonly ready: Promise<void>;
  /**
   * Prepare materials in anything newly added to the scene (car, track, debris). Safe to call again.
   * Drawing does this too; calling it first lets `renderer.compileAsync` build the right shaders.
   */
  adopt(root: THREE.Object3D): void;
  /** Replaces renderer.render(scene, camera). */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  resize(width: number, height: number, pixelRatio: number): void;
  /** Whether a car that stands still is on show, with everything behind it going soft. On unless switched off. */
  canPose: boolean;
  /** Who is on show when it isn't the vehicle: a rider lying somewhere else. */
  sitter: Vec3 | null;
  /** Take the light from a course (`TrackView.toSun`). Without one, the coast's sun. */
  setSun(toSun?: Vec3): void;
  /** Change how everything is drawn. Between ink styles this is instant; to or from any other it rebuilds shaders, so do it behind a cover. */
  setStyle(style: LookStyle): void;
  dispose(): void;
}

/** Everything it takes to draw with ink. */
interface Pen {
  sheet: THREE.Texture;
  uniforms: InkUniforms;
  pass: InkPass;
}

function createPen(renderer: THREE.WebGLRenderer): Pen {
  const sheet = createInkTexture();
  const pass = new InkPass();
  pass.compile(renderer);
  return { sheet, pass, uniforms: { uInkMap: { value: sheet }, uInkTone: { value: new THREE.Vector4() }, uInkPrint: { value: new THREE.Vector3(0, 1080, 0) } } };
}

/** How the game is drawn: a frame from an animated film, unless another style is asked for. */
export function createLook(renderer: THREE.WebGLRenderer, first: LookStyle = STYLES.film): Look {
  const size = new THREE.Vector2();
  const sun = SUN_DIRECTION.clone();
  const fit = (): void => {
    renderer.getDrawingBufferSize(size);
    if (isFilm) film!.setSize(size.x, size.y);
    if (!pen) return;
    pen.pass.setSize(size.x, size.y);
    pen.uniforms.uInkPrint.value.y = size.y;
  };
  /** Each is made the first time it is asked for. */
  let film: FilmLook | null = null;
  let pen: Pen | null = null;
  let isFilm = false;
  let canPose = true;
  let sitter: Vec3 | null = null;
  const setStyle = (style: LookStyle): void => {
    isFilm = 'film' in style;
    if ('film' in style) {
      if (!film) {
        film = new FilmLook(renderer);
        film.setSun(sun);
        film.canPose = canPose;
        film.sitter = sitter;
      }
      film.setKind(style.film, style.spare);
      return;
    }
    const { uniforms, pass } = (pen ??= createPen(renderer));
    uniforms.uInkTone.value.set(style.cel, style.shade, style.hatch, style.scuffs);
    uniforms.uInkPrint.value.x = style.dots;
    uniforms.uInkPrint.value.z = pass.calm = style.calm ?? 0;
    pass.pen.set(style.outline, style.weight, style.crease, style.punch);
    pass.width = style.width;
  };
  setStyle(first);
  fit();

  return {
    get usesEnvironment() {
      return !isFilm;
    },
    get ready() {
      return film?.ready ?? Promise.resolve();
    },
    adopt(root) {
      if (isFilm) return film!.prepare(root);
      if (film) {
        sharpen(root);
        renderer.setRenderTarget(null);
      }
      inkMaterials(root, pen!.uniforms);
    },
    render(scene, camera) {
      fit();
      if (isFilm) {
        film!.render(renderer, scene, camera);
        return;
      }
      if (film) sharpen(scene);
      inkMaterials(scene, pen!.uniforms);
      pen!.pass.render(renderer, scene, camera, sun);
    },
    resize: fit,
    get canPose() {
      return canPose;
    },
    set canPose(value) {
      canPose = value;
      if (film) film.canPose = value;
    },
    get sitter() {
      return sitter;
    },
    set sitter(value) {
      sitter = value;
      if (film) film.sitter = value;
    },
    setSun(toSun) {
      if (toSun) sun.set(toSun.x, toSun.y, toSun.z);
      else sun.copy(SUN_DIRECTION);
      film?.setSun(sun);
    },
    setStyle,
    dispose() {
      film?.dispose();
      pen?.pass.dispose();
      pen?.sheet.dispose();
    },
  };
}
