import * as THREE from 'three';
import { CarMaterials } from '../../materials.ts';
import type { Livery } from '../../materials.ts';
import { LIGHT } from '../../mesh/surfaces.ts';
import { extend } from '../ride-materials.ts';
import { WEAVE, WEAVE_BASE, WEAVE_GLSL, weaveTexture } from './weaves.ts';

/** Metres of the standing rider covered by each of the two pictures. */
const HALF_WIDTH = 0.32;
const HEIGHT = 2;
const [WIDE, TALL] = [512, 1024];
const [SX, SY] = [WIDE / (2 * HALF_WIDTH), TALL / HEIGHT];

/** Draws on a standing rider in metres, seen from in front or behind; +x is the viewer's right. */
export interface ClothBrush {
  rect(x0: number, y0: number, x1: number, y1: number, color: string): void;
  poly(points: readonly (readonly [number, number])[], color: string): void;
  /** A patch of colour with no edge to it: blushes, and what lack of sleep does. */
  glow(x: number, y: number, r: number, color: number, strength: number): void;
  text(str: string, x: number, y: number, size: number, color: string, width?: number, font?: string): void;
}

export interface Cloth {
  front: (b: ClothBrush) => void;
  back: (b: ClothBrush) => void;
  /** Fades the pattern out toward the seams, where fine stripes would smear. */
  isFine: boolean;
}

function clothBrush(ctx: CanvasRenderingContext2D, left: number): ClothBrush {
  const X = (x: number): number => left + (x + HALF_WIDTH) * SX;
  const Y = (y: number): number => (HEIGHT - y) * SY;
  return {
    rect(x0, y0, x1, y1, color) {
      ctx.fillStyle = color;
      ctx.fillRect(X(x0), Y(y1), (x1 - x0) * SX, (y1 - y0) * SY);
    },
    poly(points, color) {
      ctx.fillStyle = color;
      ctx.beginPath();
      points.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
      ctx.fill();
    },
    glow(x, y, r, color, strength) {
      ctx.save();
      ctx.translate(X(x), Y(y));
      ctx.scale(r * SX, r * SY);
      const rgb = `${color >> 16}, ${(color >> 8) & 255}, ${color & 255}`;
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, `rgba(${rgb}, ${strength})`);
      g.addColorStop(0.45, `rgba(${rgb}, ${strength * 0.75})`);
      g.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = g;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    },
    text(str, x, y, size, color, width, font = '900') {
      ctx.save();
      ctx.translate(X(x), Y(y));
      ctx.scale(SX / SY, 1);
      ctx.fillStyle = color;
      ctx.font = `${font} ${size * SY}px "Arial Black", Impact, "DejaVu Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(str, 0, 0, width === undefined ? undefined : width * SY);
      ctx.restore();
    },
  };
}

/**
 * Riders in the cars' paint shader, which supplies grime, soot and drawn patterns. On top of it every
 * surface is made of something: wool has ribs and fuzz, leather has a grain, heads are wax.
 */
export function clothMaterials(cloth: Cloth): CarMaterials {
  const livery: Livery = {
    y0: 0,
    y1: HEIGHT,
    top: ({ ctx }) => {
      // Cars keep their flanks in the other half of the sheet. Riders have none: take all of it.
      ctx.restore();
      for (const [k, draw] of [cloth.front, cloth.back].entries()) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(k * WIDE, 0, WIDE, TALL);
        ctx.clip();
        draw(clothBrush(ctx, k * WIDE));
        ctx.restore();
      }
      ctx.save();
    },
  };
  const m = new CarMaterials(livery, HALF_WIDTH, 1, new THREE.Vector3(0, 1.5, -0.25));
  // Eyes give off a little light of their own, so that they can be read in the shade.
  m.bodyUniforms.uLights.value[LIGHT.auxR] = 0.2;
  const weaves = weaveTexture();
  m.body.addEventListener('dispose', () => weaves.dispose());
  extend(m.body, 'ride-cloth', (shader) => {
    shader.uniforms['uWeaves'] = { value: weaves };
    shader.uniforms['uSeam'] = { value: cloth.isFine ? 0.8 : 2 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWeave;')
      .replace('vBodyNormal = objectNormal;', 'vBodyNormal = normal;\nvWeave = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('uniform float uGrime;', `uniform float uGrime;\nuniform sampler2DArray uWeaves;\nuniform float uSeam;\nvarying vec2 vWeave;\n${WEAVE_GLSL}`)
      .replace(
        'float isPaint = step(0.95, vSurf.z);',
        `float isPaint = step(0.95, vSurf.z);
int weave = vSurf.w > ${WEAVE_BASE - 1}.0 ? int(vSurf.w - ${WEAVE_BASE}.0 + 0.5) : 0;
vec3 thread = texture(uWeaves, vec3(vWeave, float(weave))).rgb;`,
      )
      .replace(
        /vec2 luv;[\s\S]*?art\.a = 0\.0;/,
        `float behind = step(0.0, vBodyNormal.z);
  vec2 luv = vec2(0.5 * behind + 0.5 * clamp((behind > 0.5 ? vRest.x : -vRest.x) / (2.0 * uLiveryBox.x) + 0.5, 0.004, 0.996), clamp(vRest.y / uLiveryBox.w, 0.002, 0.998));
  vec4 art = texture2D(uLivery, luv);
  art.a *= 1.0 - smoothstep(uSeam, uSeam + 0.12, abs(normalize(vBodyNormal).x));`,
      )
      .replace('float wear = clamp', 'diffuseColor.rgb *= 1.0 - HOLLOW[weave] * (1.0 - thread.b);\nfloat wear = clamp')
      .replace('(vSurf.w > 0.5 ? 0.4 : 1.0)', '(lampOn ? 0.4 : 1.0)')
      .replace('float grime = uGrime', 'bool lampOn = weave == 0 && vSurf.w > 0.5;\nfloat grime = uGrime')
      .replace('float soot = uChar *', 'float soot = (lampOn ? 0.0 : uChar) *')
      .replace('int lamp = int(vSurf.w + 0.5);', 'int lamp = lampOn ? int(vSurf.w + 0.5) : 0;')
      // The raised side of anything has been rubbed smooth.
      .replace('float roughnessFactor = mix(vSurf.x,', 'float roughnessFactor = mix(clamp(vSurf.x + (0.6 - thread.b) * HOLLOW[weave] * 0.5, 0.04, 1.0),')
      .replace(
        'nonPerturbedNormal = normal;',
        `{
  vec3 smoothNormal = normal;
  vec2 lean = thread.rg * 2.0 - 1.0;
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
  vec2 ux = dFdx(vWeave), uy = dFdy(vWeave);
  vec3 a = cross(py, normal), b = cross(normal, px);
  vec3 t = a * ux.x + b * uy.x, s = a * ux.y + b * uy.y;
  float size = max(dot(t, t), dot(s, s));
  if (weave > 0 && size > 0.0) normal = normalize((t * lean.x + s * lean.y) * inversesqrt(size) + normal * sqrt(max(0.05, 1.0 - dot(lean, lean))));
  // Polish fills a grain, but not all the way.
  nonPerturbedNormal = weave == ${WEAVE.leather} ? normalize(smoothNormal + normal) : smoothNormal;
}`,
      )
      .replace('material.clearcoat *= vSurf.z', `material.clearcoat *= (isPaint < 0.5 ? vSurf.z : weave == ${WEAVE.leather} ? 0.5 : weave == ${WEAVE.skin} ? 0.25 : 0.0)`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoatRoughness = mix(0.045, 0.42, smoothstep(0.1, 0.62, vSurf.x));')
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
{
  // Fuzz catches the light at the edges of wool; wax lets some through, and gives it its own colour.
  float edge = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
  float halo = edge * edge * FUZZ[weave];
  reflectedLight.directDiffuse *= 1.0 + halo;
  reflectedLight.indirectDiffuse *= 1.0 + 1.5 * halo;
  #ifdef RE_IndirectDiffuse
  if (weave == ${WEAVE.skin}) reflectedLight.indirectDiffuse += irradiance * RECIPROCAL_PI * diffuseColor.rgb * diffuseColor.rgb * 0.4;
  #endif
}`,
      );
  });
  return m;
}
