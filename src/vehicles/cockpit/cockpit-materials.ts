import * as THREE from 'three';

/** Everything in a cockpit is two meshes; parts that move are picked out by one of these per vertex. */
export const BONE = {
  /** Bolted to the shell. */
  fixed: 0,
  /** The dashboard: rattles when the car is hurt. */
  dash: 1,
  wheel: 2,
  charm: 3,
  /** A dash panel that comes adrift. */
  flap: 4,
  visorR: 5,
  visorL: 6,
  doorR: 7,
  doorL: 8,
  lever: 9,
  mirror: 10,
  speed: 11,
  rpm: 12,
  fuel: 13,
  heat: 14,
} as const;
export const BONE_COUNT = 15;

/** Live numbers read by the gauge shader. */
export const VALUE = {
  gear: 0,
  hundreds: 1,
  tens: 2,
  ones: 3,
  rpmBar: 4,
  handbrake: 5,
  brakeHot: 6,
  engine: 7,
  oil: 8,
  battery: 9,
  hazard: 10,
  /** Cracks across the instrument glass. */
  broken: 11,
  /** Backlight, dips when the electrics stutter. */
  glow: 12,
} as const;
const VALUE_COUNT = 13;

/** What a gauge face does with its texture. */
export const FACE = { plain: 0, picture: 1, digit: 2, lamp: 3, bar: 4, crack: 5 } as const;

/** Finishes the cabin shader knows how to grain. Stored where body panels keep their lacquer. */
export const GRAIN = { smooth: 0, leather: 1, wood: 2, carbon: 3, cloth: 4, metal: 5 } as const;

export interface CabinLight {
  halfWidth: number;
  /** Front edge of the roof, bottom of the windscreen, and as far back as sun gets in. */
  headerZ: number;
  cowlZ: number;
  rearZ: number;
  roofY: number;
  waistY: number;
}

const CABIN_PARS = /* glsl */ `
varying vec3 vRest;
varying vec3 vCabin;
varying vec4 vSurf;
varying float vShade;
uniform mat4 modelMatrix;
uniform sampler2D uWearMap;
uniform vec4 uBox;
uniform vec2 uBoxZ;
/** How much of a light gets in: follow the ray out and see whether it leaves through glass. */
float throughGlass(vec3 viewDirection) {
  vec3 l = (viewDirection * mat3(viewMatrix)) * mat3(modelMatrix);
  l += vec3(1e-4);
  vec3 t = vec3(
    ((l.x > 0.0 ? uBox.x : -uBox.x) - vCabin.x) / l.x,
    ((l.y > 0.0 ? uBox.y : uBox.z - 0.6) - vCabin.y) / l.y,
    ((l.z > 0.0 ? uBoxZ.y : uBoxZ.x) - vCabin.z) / l.z
  );
  t = max(t, vec3(0.0));
  float nearest = min(t.x, min(t.y, t.z));
  vec3 e = vCabin + l * nearest;
  if (nearest == t.y) return l.y > 0.0 ? 1.0 - smoothstep(uBox.w - 0.03, uBox.w + 0.03, e.z) : 0.0;
  if (nearest == t.z && l.z > 0.0) return 0.0;
  return smoothstep(uBox.z, uBox.z + 0.04, e.y);
}
`;

const CABIN_COLOR = /* glsl */ `
#include <color_fragment>
int grain = int(vSurf.z + 0.5);
vec3 fine = texture2D(uWearMap, vRest.zy * 2.7 + vRest.xx * vec2(1.9, 2.3)).rgb;
float roughShift = 0.0;
if (grain == 1) {
  diffuseColor.rgb *= 0.86 + 0.26 * fine.b;
  roughShift = (fine.b - 0.5) * 0.18;
} else if (grain == 2) {
  float ring = sin(vRest.y * 130.0 + fine.r * 9.0 + sin(vRest.x * 7.0) * 2.4);
  diffuseColor.rgb *= 0.74 + 0.3 * smoothstep(-0.7, 0.9, ring) + 0.16 * (fine.g - 0.5);
} else if (grain == 3) {
  vec2 weave = floor(vec2(vRest.x + vRest.y, vRest.x - vRest.y - vRest.z) * 150.0);
  diffuseColor.rgb *= 0.8 + 0.65 * mod(weave.x + weave.y, 2.0);
} else if (grain == 4) {
  diffuseColor.rgb *= 0.9 + 0.2 * texture2D(uWearMap, vRest.zx * 9.0 + vRest.yy * vec2(6.1, 7.3)).b;
} else if (grain == 5) {
  diffuseColor.rgb *= 0.9 + 0.2 * fine.g;
}
`;

const GAUGE_VERTEX = /* glsl */ `
attribute vec4 aMeta;
attribute vec3 aTint;
uniform mat4 uBones[${BONE_COUNT}];
uniform float uValues[${VALUE_COUNT}];
varying vec2 vUv;
varying vec3 vTint;
varying vec2 vMeta;
void main() {
  vUv = uv;
  if (aMeta.y > 1.5 && aMeta.y < 2.5) vUv.x += floor(uValues[int(aMeta.z + 0.5)] + 0.5) * aMeta.w;
  vTint = aTint;
  vMeta = aMeta.yz;
  gl_Position = projectionMatrix * modelViewMatrix * (uBones[int(aMeta.x + 0.5)] * vec4(position, 1.0));
}`;

const GAUGE_FRAGMENT = /* glsl */ `
uniform sampler2D uSheet;
uniform float uValues[${VALUE_COUNT}];
varying vec2 vUv;
varying vec3 vTint;
varying vec2 vMeta;
void main() {
  int kind = int(vMeta.x + 0.5);
  float level = uValues[int(vMeta.y + 0.5)];
  float glow = uValues[${VALUE.glow}];
  vec3 t = texture2D(uSheet, vUv).rgb;
  vec3 c = vTint;
  if (kind == ${FACE.picture}) c = t * vTint * glow;
  else if (kind == ${FACE.digit}) c = mix(vec3(0.004), vTint * glow, t.r);
  else if (kind == ${FACE.lamp}) c = mix(vec3(0.006), vTint * (0.05 + level), t.r);
  else if (kind == ${FACE.bar}) {
    if (fract(vUv.x * 24.0) > 0.78) discard;
    vec3 lit = vUv.x > 0.86 ? vec3(1.0, 0.06, 0.03) : vUv.x > 0.66 ? vec3(1.0, 0.55, 0.05) : vTint;
    c = lit * (vUv.x < level ? glow : 0.07);
  } else if (kind == ${FACE.crack} && level < 0.5) discard;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class CockpitMaterials {
  readonly cabin: THREE.MeshStandardMaterial;
  readonly gauges: THREE.ShaderMaterial;
  readonly bones: THREE.Matrix4[] = Array.from({ length: BONE_COUNT }, () => new THREE.Matrix4());
  readonly values: number[] = new Array<number>(VALUE_COUNT).fill(0);
  private readonly sheet: THREE.Texture;

  constructor(wear: THREE.Texture, sheet: THREE.Texture, light: CabinLight) {
    this.sheet = sheet;
    const uBones = { value: this.bones };
    const uniforms = {
      uBones,
      uWearMap: { value: wear },
      uBox: { value: new THREE.Vector4(light.halfWidth, light.roofY, light.waistY, light.headerZ) },
      uBoxZ: { value: new THREE.Vector2(light.cowlZ, light.rearZ) },
    };
    this.cabin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
    this.cabin.customProgramCacheKey = () => 'car-cabin';
    this.cabin.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
attribute vec3 aRest;
attribute vec4 aSurf;
attribute float aShade;
uniform mat4 uBones[${BONE_COUNT}];
varying vec3 vRest;
varying vec3 vCabin;
varying vec4 vSurf;
varying float vShade;`,
        )
        .replace('#include <beginnormal_vertex>', 'mat4 bone = uBones[int(aSurf.w + 0.5)];\nvec3 objectNormal = mat3(bone) * normal;')
        .replace(
          '#include <begin_vertex>',
          'vec3 transformed = (bone * vec4(position, 1.0)).xyz;\nvRest = aRest;\nvCabin = transformed;\nvSurf = aSurf;\nvShade = aShade;',
        );
      const sunlit = THREE.ShaderChunk.lights_fragment_begin.replace(
        'getDirectionalLightInfo( directionalLight, directLight );',
        'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= throughGlass( directLight.direction );',
      );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${CABIN_PARS}`)
        .replace('#include <color_fragment>', CABIN_COLOR)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vSurf.x + roughShift, 0.05, 1.0);')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
        .replace('#include <lights_fragment_begin>', sunlit)
        .replace(
          '#include <aomap_fragment>',
          'reflectedLight.indirectDiffuse *= vShade;\nreflectedLight.indirectSpecular *= mix(vShade * 0.6, 0.9, vSurf.y);',
        );
    };
    this.gauges = new THREE.ShaderMaterial({
      uniforms: { uBones, uSheet: { value: sheet }, uValues: { value: this.values } },
      vertexShader: GAUGE_VERTEX,
      fragmentShader: GAUGE_FRAGMENT,
    });
  }

  dispose(): void {
    this.cabin.dispose();
    this.gauges.dispose();
    this.sheet.dispose();
  }
}
