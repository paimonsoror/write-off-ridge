import * as THREE from 'three';
import { SUN_DIRECTION } from '../track/sky.ts';
import { inkMaterials } from './ink-materials.ts';
import type { InkUniforms } from './ink-materials.ts';
import { InkPass } from './ink-pass.ts';
import { createInkTexture } from './ink-texture.ts';
import { STYLES } from './styles.ts';
import type { InkStyle } from './styles.ts';

export { STYLES } from './styles.ts';
export type { InkStyle } from './styles.ts';

export interface Look {
  /**
   * Prepare materials in anything newly added to the scene (car, track, debris). Safe to call again.
   * Drawing does this too; calling it first lets `renderer.compileAsync` build the right shaders.
   */
  adopt(root: THREE.Object3D): void;
  /** Replaces renderer.render(scene, camera). */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  resize(width: number, height: number, pixelRatio: number): void;
  /** Change how heavily everything is drawn, at once and without recompiling. */
  setStyle(style: InkStyle): void;
  dispose(): void;
}

/** The game's drawn look: light in hard steps, pen strokes in the shade, ink around everything. */
export function createLook(renderer: THREE.WebGLRenderer): Look {
  const sheet = createInkTexture();
  const uniforms: InkUniforms = {
    uInkMap: { value: sheet },
    uInkTone: { value: new THREE.Vector4() },
    uInkPrint: { value: new THREE.Vector2(0, 1080) },
  };
  const pass = new InkPass();
  const size = new THREE.Vector2();
  const fit = (): void => {
    renderer.getDrawingBufferSize(size);
    pass.setSize(size.x, size.y);
    uniforms.uInkPrint.value.y = size.y;
  };
  const setStyle = (style: InkStyle): void => {
    uniforms.uInkTone.value.set(style.cel, style.shade, style.hatch, style.scuffs);
    uniforms.uInkPrint.value.x = style.dots;
    pass.pen.set(style.outline, style.weight, style.crease, style.punch);
    pass.width = style.width;
  };
  setStyle(STYLES.inked);
  fit();
  pass.compile(renderer);

  return {
    adopt: (root) => inkMaterials(root, uniforms),
    render(scene, camera) {
      fit();
      inkMaterials(scene, uniforms);
      pass.render(renderer, scene, camera, SUN_DIRECTION);
    },
    resize: fit,
    setStyle,
    dispose() {
      pass.dispose();
      sheet.dispose();
    },
  };
}
