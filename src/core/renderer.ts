import * as THREE from 'three';

/** One place for output settings, so the game and the dev pages look identical. */
export function createRenderer(container: HTMLElement): THREE.WebGLRenderer {
  // No antialiasing here: the inked look smooths its own lines.
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(container.clientWidth, container.clientHeight);
  container.append(renderer.domElement);
  return renderer;
}
