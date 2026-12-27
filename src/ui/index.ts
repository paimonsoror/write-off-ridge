import './ui.css';
import './stages.css';
import './comic.css';
import './garage.css';
import './board.css';
import type { CameraMode, GameUi, UiCallbacks } from '../shared/contract.ts';
import { h } from './dom.ts';
import { createFlash } from './flash.ts';
import { createGarage } from './garage.ts';
import { createHud } from './hud.ts';
import { warmPictures } from './pictures.ts';
import { createPostRun } from './post-run.ts';
import { createReplay } from './replay.ts';

export function createGameUi(container: HTMLElement, callbacks: UiCallbacks): GameUi {
  const garage = createGarage(callbacks);
  const hud = createHud(callbacks);
  const postRun = createPostRun(callbacks, () => {
    garage.startOnStages();
    callbacks.onTweak();
  });
  const replay = createReplay(callbacks);
  const flash = createFlash();
  const root = h('div', { class: 'wo-ui' }, flash.root);
  container.append(root);
  // The title comes first: these wait until the browser has nothing better to do.
  requestIdleCallback(warmPictures, { timeout: 6000 });

  /** Only the active screen is in the document, so hidden controls can't hold focus or cost layout. */
  let current: HTMLElement | null = null;
  const open = (screen: HTMLElement) => {
    if (current === screen) return;
    current?.remove();
    root.prepend(screen);
    current = screen;
    if (screen !== garage.root) callbacks.onHeadline(null);
  };

  let camera: CameraMode | null = null;

  return {
    showGarage(config, stages) {
      flash.clear();
      open(garage.root);
      garage.show(config, stages);
    },
    // Without a distance the claim keeps the framing it has always had.
    carArea: () => (current === garage.root ? garage.carArea() : { left: 0, right: 1, top: 0, bottom: 1 }),
    showHud(zones, trackLengthMeters, stage) {
      flash.clear();
      hud.show(zones, trackLengthMeters, stage);
      open(hud.root);
    },
    updateHud: (frame) => hud.update(frame),
    showPostRun(summary) {
      flash.clear();
      postRun.show(summary);
      open(postRun.root);
    },
    showReplay(label) {
      flash.clear();
      replay.show(label);
      open(replay.root);
    },
    setCamera(mode) {
      const isChange = camera !== null && mode !== camera;
      camera = mode;
      hud.setCamera(mode, isChange && current === hud.root);
      replay.camera.set(mode, isChange && current === replay.root);
    },
    setMuted: (muted) => hud.setMuted(muted),
    flash: (message, durationMs = 900) => flash.show(message, durationMs),
    dispose() {
      flash.clear();
      root.remove();
      current = null;
    },
  };
}
