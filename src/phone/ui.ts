import type { GameUi, StageChoice, UiCallbacks } from '../shared/contract.ts';
import type { Thumbs } from '../touch/thumbs.ts';
import { h } from '../ui/dom.ts';
import { warmPictures } from '../ui/pictures.ts';
import { createClaim } from './claim.ts';
import { tap } from './controls.ts';
import { createDrive } from './drive.ts';
import { drawPause } from './pause.ts';
import { createPlaces } from './places.ts';
import type { Prefs } from './prefs.ts';
import { isAnotherShape, isUpright, pageShape } from './shape.ts';
import { takeWholeScreen } from './whole-screen.ts';
import { createYard } from './yard.ts';

/** Runs that begin with a word about what the thumbs do. */
const HINTED_RUNS = 2;

/** The screens around the game on a phone. They speak the same language to it as the ones for a computer. */
export function createPhoneUi(container: HTMLElement, callbacks: UiCallbacks, thumbs: Thumbs, prefs: Prefs, onNumbers: (() => void) | null): GameUi {
  const drive = createDrive(thumbs, () => callbacks.onPause(true), () => callbacks.onAirbag());
  const claim = createClaim(callbacks);
  const yard = createYard(callbacks, () => {
    open(places.root);
    places.show(stages!, placeId);
  });
  const places = createPlaces(
    (id) => {
      placeId = id;
      callbacks.onStageChange(id);
      open(yard.root);
      yard.goingTo(id);
    },
    () => open(yard.root),
  );
  const replayLabel = h('div', { class: 'meters' });
  const replay = h('section', { class: 'replay' }, replayLabel, tap('quiet', () => callbacks.onExitReplay(), 'Skip'));
  const pause = h('section', { class: 'cover pause', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Paused' });
  const shout = h('div', { class: 'shout', role: 'status' });
  const root = h('div', { class: 'phone-ui' }, shout);
  container.append(root);

  let stages: StageChoice | null = null;
  let placeId: string | null = null;
  let isMuted = false;
  let why: string | null = null;
  let shoutFor = 0;
  let hasWarmed = false;
  let shape = pageShape();

  /** Only the screen that is on is in the document. */
  let current: HTMLElement | null = null;
  const open = (screen: HTMLElement): void => {
    if (screen === current) return;
    current?.remove();
    root.prepend(screen);
    current = screen;
    // Whatever was being shouted was about the screen before.
    flash('');
  };
  const flash = (message: string, durationMs = 1200): void => {
    clearTimeout(shoutFor);
    shout.textContent = message;
    shout.classList.toggle('is-long', message.length > 14);
    shoutFor = window.setTimeout(() => (shout.textContent = ''), durationMs);
  };

  const stop = (reason: string | null): void => {
    why = reason;
    callbacks.onPause(true);
    why = null;
  };
  const paintPause = (reason: string | null): void =>
    drawPause(pause, { why: reason, scheme: thumbs.scheme.id, isMuted }, callbacks, {
      onCarryOn: () => {
        void takeWholeScreen();
        callbacks.onPause(false);
      },
      onScheme: (id) => {
        thumbs.use(id);
        prefs.set('scheme', id);
        prefs.set('runs', 0);
        prefs.set('rollerRuns', 0);
        drive.glass.fit();
        paintPause(reason);
      },
      onNumbers,
    });

  const abort = new AbortController();
  const { signal } = abort;
  window.addEventListener('resize', () => {
    const before = shape;
    shape = pageShape();
    drive.glass.fit();
    if (isAnotherShape(before, shape)) stop(isUpright(shape) ? null : 'New screen. Same car.');
    // The game measures the page by itself, a moment later.
    requestAnimationFrame(() => {
      if (current === yard.root && !signal.aborted) yard.fit();
    });
  }, { signal });
  // Whoever swipes their way out of the whole screen isn't steering.
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) stop(null);
  }, { signal });

  return {
    showGarage(config, choice) {
      stages = choice;
      placeId = choice.selected;
      open(yard.root);
      yard.show(config, choice);
    },
    carArea: () => (current === claim.root ? claim : yard).carArea(),
    showHud(_zones, trackLengthMeters, stage, crash) {
      const counter = thumbs.scheme.isRoller ? 'rollerRuns' : 'runs';
      const runs = prefs.get(counter);
      prefs.set(counter, Math.min(HINTED_RUNS, runs + 1));
      flash('');
      open(drive.root);
      drive.show(trackLengthMeters, stage ?? null, crash ?? null, runs < HINTED_RUNS);
    },
    updateHud: (frame) => drive.update(frame),
    showPostRun(summary) {
      drive.glass.letGo();
      open(claim.root);
      claim.show(summary);
      // By now everything the first run needs has arrived.
      if (!hasWarmed) warmPictures();
      hasWarmed = true;
    },
    showReplay(label) {
      replayLabel.textContent = label;
      open(replay);
    },
    setMuted(muted) {
      isMuted = muted;
      if (pause.isConnected) paintPause(pause.dataset['why'] ?? null);
    },
    setCamera() {},
    setPaused(isPaused) {
      drive.glass.letGo();
      drive.root.classList.toggle('is-paused', isPaused);
      if (!isPaused) return pause.remove();
      const reason = why ?? (document.hidden ? 'Welcome back' : null);
      if (reason) pause.dataset['why'] = reason;
      else delete pause.dataset['why'];
      paintPause(reason);
      flash('');
      root.append(pause);
    },
    flash,
    dispose() {
      abort.abort();
      clearTimeout(shoutFor);
      root.remove();
    },
  };
}
