import './phone.css';
import type { Game, Handheld } from '../core/game.ts';
import { SaveData } from '../core/save-data.ts';
import { createIntro } from '../intro/index.ts';
import type { Start } from '../main.ts';
import { Thumbs } from '../touch/thumbs.ts';
import { whyItFailed } from '../trouble.ts';
import type { Trouble } from '../trouble.ts';
import type { Bar } from './bar.ts';
import { breath, createTrip, createTroubleScreen, createTurnMe } from './covers.ts';
import { Prefs } from './prefs.ts';
import type { Readout, Times } from './readout.ts';
import { isUpright, pageShape } from './shape.ts';
import { createPhoneUi } from './ui.ts';
import { createWayBack } from './way-back.ts';
import { takeWholeScreen } from './whole-screen.ts';

/** The same width of road on a long low screen as on a square one. */
const ACROSS: Handheld['across'] = { narrowest: 76, widest: 96 };
/** First what is hardly missed. The glow goes last, together with what only shows on a parked car. */
const SPARING: Handheld['sparing'] = [{ contact: false }, { contact: false, glow: false, focus: false }];
/** Where somebody's very first run is: over in twenty seconds, and nothing to steer around. */
const FIRST_PLACE = 'forty_cars';
/** After this many times there is more wrong than another try would mend. */
const MAX_LOSSES = 3;

const LOST: Trouble = {
  title: 'We lost the picture',
  message: 'Your phone keeps taking the graphics away from the game. Finished runs are still on file.',
  advice: 'Close a few other apps, then try again.',
};

/** Where the next run goes, as far as the save knows. */
const nextPlace = (save: SaveData): string | null => (save.isNew ? FIRST_PLACE : save.stageId);

/** The game for a phone: the same opening as on a computer, with a picture where the race would be, then the garage. */
export async function startPhone({ stage, uiRoot, style, debug, engine }: Start): Promise<void> {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#0b1a18');
  const save = new SaveData();
  const prefs = new Prefs();
  const thumbs = new Thumbs(prefs.get('scheme'), pageShape());

  let game: Game | null = null;
  let losses = 0;
  let screenTaken = Promise.resolve();
  let numbers: Readout | null = null;
  const times: Times = { ready: 0, trip: 0 };

  const turnMe = createTurnMe();
  uiRoot.append(turnMe);
  const checkShape = (): void => {
    turnMe.hidden = !isUpright(pageShape());
  };
  checkShape();
  window.addEventListener('resize', checkShape);

  /** What stands in front of the game, if anything. */
  let front: HTMLElement | null = null;
  const put = (screen: HTMLElement | null): void => {
    front?.remove();
    front = screen;
    if (screen) turnMe.before(screen);
  };
  let hasFailed = false;
  const fail = (trouble: Trouble): void => {
    if (hasFailed) return;
    hasFailed = true;
    intro.dispose();
    put(createTroubleScreen(trouble));
  };

  /** `startAt`: the only place to build, or null for the garage. */
  async function load(startAt: string | null, next: string | null, waiting: Omit<Bar, 'root'>): Promise<void> {
    const { Game } = await engine;
    let { progress } = waiting;
    const made = await Game.create(stage, uiRoot, {
      createUi: (container, callbacks) => createPhoneUi(container, callbacks, thumbs, prefs, numbers && (() => numbers!.toggle())),
      style,
      onProgress: (fraction, label) => progress(fraction, label),
      handheld: { startAt, next, thumbs, across: ACROSS, sparing: SPARING },
    });
    if (hasFailed) return made.dispose();
    made.quality.level = prefs.get('quality');
    made.coverScreen = async (swap, placeId) => {
      const change = async (): Promise<void> => {
        await screenTaken;
        const began = performance.now();
        try {
          await swap();
        } catch (error) {
          console.error(error);
          if (game === made) fail(whyItFailed());
          return;
        }
        times.trip = performance.now() - began;
        // The first picture is the slow one. Nobody has to see it being made.
        await breath();
      };
      if (isOpening) {
        isOpening = false;
        return intro.hide(change);
      }
      const trip = createTrip(placeId);
      ({ progress } = trip);
      put(trip.root);
      await breath();
      await change();
      if (game === made && !hasFailed) put(null);
    };
    game = made;
    if (debug !== null) Object.assign(window, { __game: made });
    waiting.ready();
  }

  /** Straight from a tap: that is the only time a browser listens. */
  const setOff = (how: (running: Game) => void): void => {
    if (!game) return;
    screenTaken = takeWholeScreen();
    game.unlockAudio();
    how(game);
  };

  /** The way out of the opening is a wipe of its own. */
  let isOpening = true;
  const intro = createIntro(document.querySelector<HTMLElement>('#app')!, { onStart: () => setOff((running) => running.visitGarage()) }, true);

  /** Until somebody drives off, the garage is where everything leads. */
  let isForGarage = true;
  async function comeBack(): Promise<void> {
    isOpening = false;
    intro.dispose();
    const wasInYard = isForGarage;
    const kept = new SaveData();
    const placeId = nextPlace(kept);
    const waiting = createWayBack(wasInYard ? undefined : placeId, () => setOff((running) => (wasInYard ? running.visitGarage() : running.go(kept.config))));
    put(waiting.root);
    if (document.hidden) await new Promise<void>((resolve) => document.addEventListener('visibilitychange', () => resolve(), { once: true }));
    await load(wasInYard ? null : placeId, placeId, waiting);
  }

  // Phones do this to games in the background. The event doesn't bubble, so listen on its way down.
  stage.addEventListener(
    'webglcontextlost',
    () => {
      const lost = game;
      game = null;
      if (!lost || ++losses > MAX_LOSSES) {
        lost?.dispose();
        return fail(LOST);
      }
      // Still in the lobby, it was on its way to one or the other.
      if (lost.phase !== 'lobby') isForGarage = lost.phase === 'garage';
      lost.dispose();
      comeBack().catch((error: unknown) => {
        console.error(error);
        fail(whyItFailed());
      });
    },
    { capture: true },
  );
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game) prefs.set('quality', game.quality.level);
  });
  // A call or another app can take the sound away. The next tap gets it back.
  uiRoot.addEventListener('click', () => game?.unlockAudio());
  // A thumb that rests is not asking for a menu, and two are not zooming. On a name being typed it may be.
  for (const type of ['contextmenu', 'gesturestart']) {
    document.addEventListener(type, (event) => {
      if (!(event.target instanceof HTMLInputElement && event.target.type === 'text')) event.preventDefault();
    });
  }

  try {
    if (debug !== null) {
      numbers = (await import('./readout.ts')).createReadout(() => game, times);
      uiRoot.append(numbers.root);
    }
    intro.setProgress(0.05, 'Collecting the paperwork');
    await load(null, nextPlace(save), { progress: intro.setProgress, ready: () => void intro.showTitle().then(() => game?.rehearseGarage()) });
    times.ready = performance.now();
    if (debug === 'autopilot') (await import('../core/test-driver.ts')).letTestDriverDrive(game!);
  } catch (error) {
    console.error(error);
    fail(whyItFailed());
  }
}
