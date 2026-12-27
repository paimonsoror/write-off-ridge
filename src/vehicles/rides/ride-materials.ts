import * as THREE from 'three';
import { CarMaterials } from '../materials.ts';
import type { Livery } from '../materials.ts';

/** The cars' paint, on machines whose parts turn: art stays where it was painted. `lift` is how far above the chassis origin's height it was drawn. */
export function machineMaterials(livery: Livery, lift: number, hx: number, hz: number, fire: THREE.Vector3): CarMaterials {
  const m = new CarMaterials(livery, hx, hz, fire);
  extend(m.body, 'ride-body', (shader) => {
    shader.uniforms['uLiveryBox'] = { value: new THREE.Vector4(hx, hz, livery.y0 - lift, livery.y1 - lift) };
    shader.vertexShader = shader.vertexShader.replace('vBodyNormal = objectNormal;', 'vBodyNormal = normal;');
  });
  return m;
}

/** Adds to what a material already does to its shader. */
export function extend(material: THREE.Material, key: string, change: (shader: THREE.WebGLProgramParametersWithUniforms) => void): void {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    change(shader);
  };
  material.customProgramCacheKey = () => key;
}
