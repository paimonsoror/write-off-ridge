import * as THREE from 'three';
import { SIZE } from './grain-pixels.ts';
import type { GrainPixels } from './grain-pixels.ts';
import { takeGrain } from './grain-source.ts';

/** The sheets in `GrainPixels`, as textures. */
export interface GrainMaps {
  grain: THREE.DataTexture;
  rock: THREE.DataTexture;
  leaf: THREE.DataTexture;
  /** They are blank until then. */
  ready: Promise<void>;
  dispose(): void;
}

function sheet(anisotropy: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(null, SIZE, SIZE);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  return texture;
}

export function createGrainMaps(anisotropy: number): GrainMaps {
  const [grain, rock, leaf] = [sheet(anisotropy), sheet(anisotropy), sheet(anisotropy)];
  const fill = (pixels: GrainPixels): void => {
    for (const [texture, data] of [[grain, pixels.grain], [rock, pixels.rock], [leaf, pixels.leaf]] as const) {
      texture.image = { data, width: SIZE, height: SIZE };
      texture.needsUpdate = true;
    }
  };
  const pixels = takeGrain();
  let ready = Promise.resolve();
  if (pixels instanceof Promise) ready = pixels.then(fill);
  else fill(pixels);
  return {
    grain,
    rock,
    leaf,
    ready,
    dispose() {
      grain.dispose();
      rock.dispose();
      leaf.dispose();
    },
  };
}
