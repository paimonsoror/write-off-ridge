import type { Game } from '../core/game.ts';
import { h } from '../ui/dom.ts';
import { screenNote } from './whole-screen.ts';

export interface Readout {
  readonly root: HTMLElement;
  toggle(): void;
}

/** When things happened, in milliseconds since the page was opened. */
export interface Times {
  ready: number;
  /** How long the last trip somewhere took. */
  trip: number;
}

const KEPT_FRAMES = 600;
const EVERY_MS = 500;

const at = (list: readonly number[], share: number): number => [...list].sort((a, b) => a - b)[Math.floor(list.length * share)] ?? 0;

/** Numbers about this phone and how it copes, for whoever adds ?debug to the address. */
export function createReadout(game: () => Game | null, times: Times): Readout {
  const text = h('div', { class: 'readout', hidden: true });
  const frameMs: number[] = [];
  const workMs: number[] = [];
  const stalls: number[] = [];
  if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
    new PerformanceObserver((list) => stalls.push(...list.getEntries().map(({ duration }) => duration))).observe({ entryTypes: ['longtask'] });
  }
  const keep = (list: number[], value: number): void => {
    list.push(value);
    if (list.length > KEPT_FRAMES) list.shift();
  };

  // Starts before the game's own frame, and hears back once that is over.
  const { port1, port2 } = new MessageChannel();
  let last = 0;
  let began = 0;
  port1.onmessage = () => keep(workMs, performance.now() - began);
  const tick = (now: number): void => {
    if (last > 0) keep(frameMs, now - last);
    last = now;
    began = performance.now();
    port2.postMessage(null);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  const read = (running: Game): Record<string, string> => {
    const { renderer, quality } = running;
    const { render, memory, programs } = renderer.info;
    const gl = renderer.getContext();
    const has = (name: string): boolean => gl.getSupportedExtensions()?.includes(name) ?? false;
    const chip = gl.getExtension('WEBGL_debug_renderer_info');
    const { width, height } = renderer.domElement;
    return {
      page: `${innerWidth}x${innerHeight} of ${screen.width}x${screen.height}`,
      picture: `${devicePixelRatio.toFixed(3)}, drawn at ${renderer.getPixelRatio()} (${width}x${height}), ${quality.level} steps down`,
      frames: `${(1000 / (at(frameMs, 0.5) || 1)).toFixed(0)}/s, slow ones ${at(frameMs, 0.95).toFixed(0)} ms`,
      work: `${at(workMs, 0.5).toFixed(1)} ms of the page's own per frame`,
      drawn: `${render.calls} calls, ${Math.round(render.triangles / 1000)}k triangles`,
      memory: `${memory.geometries} shapes, ${memory.textures} pictures, ${programs?.length ?? 0} shaders`,
      loading: `${(times.ready / 1000).toFixed(1)} s, last trip ${(times.trip / 1000).toFixed(1)} s, longest stall ${(Math.max(0, ...stalls) / 1000).toFixed(1)} s`,
      asked: screenNote,
      can: `vibrate ${'vibrate' in navigator}, whole screen ${document.fullscreenEnabled ?? false}, touches ${navigator.maxTouchPoints}`,
      shaders: `side by side ${has('KHR_parallel_shader_compile')}, half floats ${has('EXT_color_buffer_float') || has('EXT_color_buffer_half_float')}, timer ${has('EXT_disjoint_timer_query_webgl2')}`,
      chip: String(gl.getParameter(chip ? chip.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).slice(0, 60),
      browser: navigator.userAgent.replace(/^Mozilla\/5.0 /, '').slice(0, 70),
    };
  };
  setInterval(() => {
    const running = game();
    if (!text.hidden && running) text.textContent = Object.entries(read(running)).map(([name, value]) => `${name.padEnd(8)} ${value}`).join('\n');
  }, EVERY_MS);

  return {
    root: text,
    toggle: () => (text.hidden = !text.hidden),
  };
}
