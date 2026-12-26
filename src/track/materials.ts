import * as THREE from 'three';

/**
 * Lambert surface lit only by the sun and the hemisphere light. three applies
 * `scene.environment` to Lambert materials too; that would wash the course in blue and cost a
 * cube lookup per pixel, so it is compiled out here. The car still gets the environment.
 */
export function sceneryMaterial(
  parameters: THREE.MeshLambertMaterialParameters,
  extend?: (shader: THREE.WebGLProgramParametersWithUniforms) => void,
): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial(parameters);
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <envmap_fragment>', '');
    extend?.(shader);
  };
  material.customProgramCacheKey = () => `scenery${extend ? extend.toString().length : ''}`;
  return material;
}
