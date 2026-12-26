/**
 * Key art. `scripts/render-key-art.mjs` drives this page; by hand:
 *   ?shot=jump            one picture at 1280 wide
 *   &w=1920&n=64          width and samples
 *   &layer=plate|cars     without the cars, or the cars alone
 *   &cam=x,y,z:x,y,z:fov[:model]  other cameras (and first car), separated by |, tiled for comparison
 */
import type { VehicleModelId } from '../src/shared/contract.ts';
import { develop } from './key-art-grade.ts';
import { SHOTS } from './key-art-shots.ts';
import type { ShotName } from './key-art-shots.ts';
import { Studio } from './key-art-stage.ts';
import type { Layer, ShotPlan, Triple } from './key-art-stage.ts';

const params = new URLSearchParams(location.search);
const studio = new Studio(document.getElementById('gl')!);

export interface RenderRequest {
  shot: ShotName;
  width: number;
  height: number;
  samples: number;
  layer?: Layer;
  type?: 'image/webp' | 'image/jpeg' | 'image/png';
  quality?: number;
  /** Adds the lettering, for link previews. */
  card?: boolean;
}

function picture(plan: ShotPlan, width: number, height: number, samples: number, layer: Layer = 'all'): HTMLCanvasElement {
  return develop(studio.shoot(plan, width, height, samples, layer), width, height, layer, plan.mirror ?? false);
}

/** Used by the render script: returns the file as base64. */
async function renderFile(request: RenderRequest): Promise<string> {
  const { shot, width, height, samples, layer, type = 'image/webp', quality = 0.8, card = false } = request;
  const canvas = picture(SHOTS[shot], width, height, samples, layer);
  if (card) {
    const lettering = new Image();
    lettering.src = '/assets/wordmark.svg';
    await lettering.decode();
    const w = width * 0.62;
    const h = (w * lettering.naturalHeight) / lettering.naturalWidth;
    canvas.getContext('2d')!.drawImage(lettering, width - w + 3, height - h - 22, w, h);
  }
  const url = canvas.toDataURL(type, quality);
  return url.slice(url.indexOf(',') + 1);
}
Object.assign(window, { __renderFile: renderFile });

const name = params.get('shot') as ShotName | null;
if (name) {
  const plan = SHOTS[name];
  const width = Number(params.get('w') ?? 1280);
  const samples = Number(params.get('n') ?? 16);
  const layer = (params.get('layer') ?? 'all') as Layer;
  const out = document.getElementById('out')!;
  const cams = params.get('cam')?.split('|') ?? [];
  if (cams.length === 0) out.append(picture(plan, width, Math.round((width * 9) / 16), samples, layer));
  else {
    const columns = Math.ceil(Math.sqrt(cams.length));
    out.style.cssText = `display:grid;grid-template-columns:repeat(${columns},1fr)`;
    const w = Math.round(width / columns);
    for (const cam of cams) {
      const [from, to, fov, model] = cam.split(':');
      const cars = model ? [{ ...plan.cars[0]!, model: model as VehicleModelId }, ...plan.cars.slice(1)] : plan.cars;
      const triple = (s: string): Triple => s.split(',').map(Number) as unknown as Triple;
      const canvas = picture({ ...plan, cars, camera: { ...plan.camera, from: triple(from!), to: triple(to!), fov: Number(fov) } }, w, Math.round((w * 9) / 16), samples);
      canvas.style.width = '100%';
      out.append(canvas);
    }
  }
}
Object.assign(window, { __ready: true });
