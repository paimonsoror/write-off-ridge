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

/** Metres of the standing rider covered by each of the two pictures. */
const HALF_WIDTH = 0.32;
const HEIGHT = 1.85;
const PX = 512;

/** Draws on a standing rider in metres, seen from in front or behind; +x is the viewer's right. */
export interface ClothBrush {
  ctx: CanvasRenderingContext2D;
  rect(x0: number, y0: number, x1: number, y1: number, color: string): void;
  poly(points: readonly (readonly [number, number])[], color: string): void;
  text(str: string, x: number, y: number, size: number, color: string, width?: number, font?: string): void;
}

export interface Cloth {
  front: (b: ClothBrush) => void;
  back: (b: ClothBrush) => void;
  /** Lacquer on painted parts: leathers shine, wool does not. */
  gloss: number;
  /** Fades the pattern out toward the seams, where fine stripes would smear. */
  isFine: boolean;
}

function clothBrush(ctx: CanvasRenderingContext2D, left: number, top: number): ClothBrush {
  const [sx, sy] = [PX / (2 * HALF_WIDTH), PX / HEIGHT];
  const X = (x: number): number => left + (x + HALF_WIDTH) * sx;
  const Y = (y: number): number => top + (HEIGHT - y) * sy;
  return {
    ctx,
    rect(x0, y0, x1, y1, color) {
      ctx.fillStyle = color;
      ctx.fillRect(X(x0), Y(y1), (x1 - x0) * sx, (y1 - y0) * sy);
    },
    poly(points, color) {
      ctx.fillStyle = color;
      ctx.beginPath();
      points.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
      ctx.fill();
    },
    text(str, x, y, size, color, width, font = '900') {
      ctx.save();
      ctx.translate(X(x), Y(y));
      ctx.scale(sx / sy, 1);
      ctx.fillStyle = color;
      ctx.font = `${font} ${size * sy}px "Arial Black", Impact, "DejaVu Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(str, 0, 0, width === undefined ? undefined : width * sy);
      ctx.restore();
    },
  };
}

/** Clothes in the cars' paint shader: patterns are thrown on from in front and behind, not from the sides. */
export function clothMaterials(cloth: Cloth): CarMaterials {
  const livery: Livery = {
    y0: 0,
    y1: HEIGHT,
    top: ({ ctx }) => {
      for (const [k, draw] of [cloth.front, cloth.back].entries()) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(k * PX, PX, PX, PX);
        ctx.clip();
        draw(clothBrush(ctx, k * PX, PX));
        ctx.restore();
      }
    },
  };
  const m = new CarMaterials(livery, HALF_WIDTH, 1, new THREE.Vector3(0, 1.5, -0.25));
  extend(m.body, 'ride-cloth', (shader) => {
    shader.uniforms['uGloss'] = { value: cloth.gloss };
    shader.uniforms['uSeam'] = { value: cloth.isFine ? 0.8 : 2 };
    shader.vertexShader = shader.vertexShader.replace('vBodyNormal = objectNormal;', 'vBodyNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('uniform float uGrime;', 'uniform float uGrime;\nuniform float uGloss;\nuniform float uSeam;')
      .replace(
        /vec2 luv;[\s\S]*?art\.a = 0\.0;/,
        `float behind = step(0.0, vBodyNormal.z);
  vec2 luv = vec2(0.5 * behind + 0.5 * clamp((behind > 0.5 ? vRest.x : -vRest.x) / (2.0 * uLiveryBox.x) + 0.5, 0.004, 0.996), 0.5 * clamp(vRest.y / uLiveryBox.w, 0.004, 0.996));
  vec4 art = texture2D(uLivery, luv);
  art.a *= 1.0 - smoothstep(uSeam, uSeam + 0.12, abs(normalize(vBodyNormal).x));`,
      )
      .replace('material.clearcoat *= vSurf.z', 'material.clearcoat *= vSurf.z * mix(1.0, uGloss, isPaint)');
  });
  return m;
}

function extend(material: THREE.Material, key: string, change: (shader: THREE.WebGLProgramParametersWithUniforms) => void): void {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    change(shader);
  };
  material.customProgramCacheKey = () => key;
}
