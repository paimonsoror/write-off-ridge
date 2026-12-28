import './ui.css';
import './stages.css';
import './page.css';
import './garage.css';
import './board.css';
import './claim.css';
import type { CameraMode, GameUi, UiCallbacks } from '../shared/contract.ts';
import { h } from './dom.ts';
import { createFlash } from './flash.ts';
import { createGarage } from './garage.ts';
import { createHud } from './hud.ts';
import { createPause } from './pause.ts';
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
  const pause = createPause(callbacks);
  const replay = createReplay(callbacks);
  const flash = createFlash();
  const root = h('div', { class: 'wo-ui' }, flash.root);
  container.append(root);
  // The title comes first: these wait until the browser has nothing better to do.
  // Safari can't tell when that is.
  if (typeof requestIdleCallback === 'function') requestIdleCallback(warmPictures, { timeout: 6000 });
  else setTimeout(warmPictures, 3000);

  /** Only the active screen is in the document, so hidden controls can't hold focus or cost layout. */
  let current: HTMLElement | null = null;
  const open = (screen: HTMLElement) => {
    if (current === screen) return;
    current?.remove();
    root.prepend(screen);
    current = screen;
    // Tab starts from here, and not from wherever the last screen was.
    screen.tabIndex = -1;
    screen.focus({ preventScroll: true });
    if (screen !== garage.root && screen !== postRun.root) callbacks.onHeadline(null);
  };

  let camera: CameraMode | null = null;

  return {
    showGarage(config, stages) {
      flash.clear();
      open(garage.root);
      garage.show(config, stages);
    },
    carArea: () => (current === postRun.root ? postRun : garage).carArea(),
    showHud(zones, trackLengthMeters, stage, crash) {
      flash.clear();
      hud.show(zones, trackLengthMeters, stage, crash);
      open(hud.root);
    },
    updateHud: (frame) => hud.update(frame),
    showPostRun(summary) {
      flash.clear();
      open(postRun.root);
      postRun.show(summary);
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
    setPaused: (isPaused) => pause.show(isPaused ? hud.root : null),
    flash: (message, durationMs = 900) => flash.show(message, durationMs),
    dispose() {
      flash.clear();
      root.remove();
      current = null;
    },
  };
}
