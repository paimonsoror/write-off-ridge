import * as THREE from 'three';

/** How a material was before any look touched it, so that looks can take turns. */
interface Original {
  onBeforeCompile: THREE.Material['onBeforeCompile'];
  key: (() => string) | null;
  shader: { vertexShader: string; fragmentShader: string } | null;
  depthWrite: boolean;
  visible: boolean;
  blending: Pick<THREE.Material, 'blending' | 'blendSrc' | 'blendDst' | 'blendSrcAlpha' | 'blendDstAlpha'>;
}

const originals = new WeakMap<THREE.Material, Original>();
/** What each material has on: nothing yet, or the name of a look. */
const wearing = new WeakMap<THREE.Material, string>();

/** True the first time a material meets this look. It is then as its maker left it, ready to be changed. */
export function changeInto(material: THREE.Material, look: string): boolean {
  const now = wearing.get(material);
  if (now === look) return false;
  if (now === undefined) {
    const { blending, blendSrc, blendDst, blendSrcAlpha, blendDstAlpha } = material;
    originals.set(material, {
      onBeforeCompile: material.onBeforeCompile,
      key: Object.hasOwn(material, 'customProgramCacheKey') ? material.customProgramCacheKey : null,
      shader: material instanceof THREE.ShaderMaterial ? { vertexShader: material.vertexShader, fragmentShader: material.fragmentShader } : null,
      depthWrite: material.depthWrite,
      visible: material.visible,
      blending: { blending, blendSrc, blendDst, blendSrcAlpha, blendDstAlpha },
    });
  } else {
    const was = originals.get(material)!;
    material.onBeforeCompile = was.onBeforeCompile;
    if (was.key) material.customProgramCacheKey = was.key;
    else delete (material as Partial<THREE.Material>).customProgramCacheKey;
    if (was.shader) Object.assign(material, was.shader);
    Object.assign(material, was.blending, { depthWrite: was.depthWrite, visible: was.visible });
    // Shaders are kept per material, and going back to a kept one brings the other look's uniforms along. Start clean.
    material.dispose();
    material.needsUpdate = true;
  }
  wearing.set(material, look);
  return true;
}
