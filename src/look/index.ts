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
export type { InkStyle, LookStyle, StyleName } from './styles.ts';

export interface Look {
  /**
   * Prepare materials in anything newly added to the scene (car, track, debris). Safe to call again.
   * Drawing does this too; calling it first lets `renderer.compileAsync` build the right shaders.
   */
  adopt(root: THREE.Object3D): void;
  /** Replaces renderer.render(scene, camera). */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  resize(width: number, height: number, pixelRatio: number): void;
  /** Take the light from a course (`TrackView.toSun`). Without one, the coast's sun. */
  setSun(toSun?: Vec3): void;
  /** Change how everything is drawn. Between ink styles this is instant; to or from any other it rebuilds shaders, so do it behind a cover. */
  setStyle(style: LookStyle): void;
  dispose(): void;
}

/** The game's drawn look: light in hard steps, pen strokes in the shade, ink around everything. */
export function createLook(renderer: THREE.WebGLRenderer): Look {
  const sheet = createInkTexture();
  const uniforms: InkUniforms = {
    uInkMap: { value: sheet },
    uInkTone: { value: new THREE.Vector4() },
    uInkPrint: { value: new THREE.Vector3(0, 1080, 0) },
  };
  const pass = new InkPass();
  const size = new THREE.Vector2();
  const sun = SUN_DIRECTION.clone();
  const fit = (): void => {
    renderer.getDrawingBufferSize(size);
    pass.setSize(size.x, size.y);
    uniforms.uInkPrint.value.y = size.y;
  };
  /** Made the first time it is asked for. */
  let film: FilmLook | null = null;
  let isFilm = false;
  /** Built the first time the pen is needed. */
  let hasPen = false;
  const setStyle = (style: LookStyle): void => {
    isFilm = 'film' in style;
    if ('film' in style) {
      if (!film) {
        film = new FilmLook(renderer);
        film.setSun(sun);
      }
      film.setKind(style.film, style.spare);
      return;
    }
    uniforms.uInkTone.value.set(style.cel, style.shade, style.hatch, style.scuffs);
    uniforms.uInkPrint.value.x = style.dots;
    uniforms.uInkPrint.value.z = pass.calm = style.calm ?? 0;
    pass.pen.set(style.outline, style.weight, style.crease, style.punch);
    pass.width = style.width;
  };
  setStyle(STYLES.inked);
  fit();

  return {
    adopt(root) {
      if (isFilm) return film!.prepare(root);
      if (film) {
        sharpen(root);
        renderer.setRenderTarget(null);
      }
      if (!hasPen) pass.compile(renderer);
      hasPen = true;
      inkMaterials(root, uniforms);
    },
    render(scene, camera) {
      fit();
      if (isFilm) {
        film!.setSize(size.x, size.y);
        film!.render(renderer, scene, camera);
        return;
      }
      if (film) sharpen(scene);
      inkMaterials(scene, uniforms);
      pass.render(renderer, scene, camera, sun);
    },
    resize: fit,
    setSun(toSun) {
      if (toSun) sun.set(toSun.x, toSun.y, toSun.z);
      else sun.copy(SUN_DIRECTION);
      film?.setSun(sun);
    },
    setStyle,
    dispose() {
      film?.dispose();
      pass.dispose();
      sheet.dispose();
    },
  };
}
