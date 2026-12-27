import { createIntro } from './intro/index.ts';
import type { Game } from './core/game.ts';
import { prepareGrain } from './look/film/grain-source.ts';
import type { StyleName } from './look/index.ts';

const app = document.querySelector<HTMLElement>('#app')!;
const stage = document.querySelector<HTMLElement>('#stage')!;
const uiRoot = document.querySelector<HTMLElement>('#ui')!;

// ?debug exposes the running game and goes straight to the garage; ?debug=title stays on the title
// screen; ?debug=autopilot lets the test driver take the wheel. ?look= tries another
// graphics style than the animated film: a = pen and ink, b = a finer pen, d = a scale model. ?look=off has none.
const query = new URLSearchParams(location.search);
const debug = query.get('debug');
const LOOKS: Readonly<Record<string, StyleName | null>> = { a: 'inked', b: 'refined', c: 'film', d: 'tabletop', off: null };
const style = LOOKS[query.get('look')?.toLowerCase() ?? 'c'];
if (style === 'film' || style === 'tabletop') prepareGrain();

let game: Game | null = null;
const start = (): void => {
  if (!game || game.phase !== 'title') return;
  game.unlockAudio();
  void intro.hide(() => game!.enterGarage());
};
const intro = createIntro(app, { onStart: start, onToggleMute: () => game?.toggleMuted() });

// The graphics driver restarted and took every model and picture with it. Loading again is the
// one sure way back. The event doesn't bubble, so listen on its way down.
stage.addEventListener(
  'webglcontextlost',
  () => {
    intro.showError({
      title: 'We lost the picture',
      message: 'Your graphics driver restarted and took the game with it. Finished runs are still on file.',
      advice: 'Try again to carry on. If it keeps happening, close other heavy tabs or update your graphics driver.',
    });
    game?.dispose();
  },
  { capture: true, once: true },
);

try {
  intro.setProgress(0.05, 'Collecting the paperwork');
  // The engine is most of the download. The loading screen is already moving by now.
  const { Game } = await import('./core/game.ts');
  game = await Game.create(stage, uiRoot, (fraction, label) => intro.setProgress(fraction, label), style);
  game.coverScreen = (swap) => intro.transition(swap);
  game.onMutedChange = (muted) => intro.setMuted(muted);
  game.onTitleConfirm = start;
  intro.setMuted(game.isMuted);

  if (debug !== null) {
    Object.assign(window, { __game: game });
    if (debug === 'autopilot') {
      const { createAutopilot } = await import('./core/autopilot.ts');
      const { flatOut } = await import('./stages/index.ts');
      const running = game;
      // Every course needs a line of its own.
      let { track } = running;
      let pilot = createAutopilot(track);
      const input = { throttle: 0, brake: 0, steer: 0, handbrake: false };
      game.driver = () => {
        const { vehicle } = running.physics;
        if (running.stageRun) return flatOut(vehicle, running.stageRun.judge, input);
        if (track !== running.track) pilot = createAutopilot((track = running.track));
        return pilot.drive(vehicle);
      };
    }
  }
  if (debug === null || debug === 'title') await intro.showTitle();
  else await intro.hide(() => game!.enterGarage());

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      game?.dispose();
      intro.dispose();
    });
  }
} catch (error) {
  console.error(error);
  const canDraw = document.createElement('canvas').getContext('webgl2') !== null;
  intro.showError({
    title: "It won't start",
    ...(canDraw
      ? {
          message: 'Something went wrong while the game was loading. Your graphics are fine.',
          advice: 'Check your connection and try again. If it keeps happening, try Chrome or Firefox.',
        }
      : {
          message: 'This game needs WebGL 2, and your browser could not provide it.',
          advice: "Turn on hardware acceleration in your browser's settings, close other heavy tabs, then try again.",
        }),
  });
}
