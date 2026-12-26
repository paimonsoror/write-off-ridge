import { createIntro } from './intro/index.ts';
import type { Game } from './core/game.ts';

const app = document.querySelector<HTMLElement>('#app')!;
const stage = document.querySelector<HTMLElement>('#stage')!;
const uiRoot = document.querySelector<HTMLElement>('#ui')!;

// ?debug exposes the running game and goes straight to the garage; ?debug=title stays on the title
// screen; ?debug=autopilot lets the test driver take the wheel. ?look=off draws without the ink.
const query = new URLSearchParams(location.search);
const debug = query.get('debug');

let game: Game | null = null;
const start = (): void => {
  if (!game || game.phase !== 'title') return;
  game.unlockAudio();
  void intro.hide(() => game!.enterGarage());
};
const intro = createIntro(app, { onStart: start, onToggleMute: () => game?.toggleMuted() });

try {
  intro.setProgress(0.05, 'Collecting the paperwork');
  // The engine is most of the download. The loading screen is already moving by now.
  const { Game } = await import('./core/game.ts');
  game = await Game.create(stage, uiRoot, (fraction, label) => intro.setProgress(fraction, label), query.get('look') !== 'off');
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
      const pilot = createAutopilot(running.track);
      const input = { throttle: 0, brake: 0, steer: 0, handbrake: false };
      game.driver = () => {
        const { vehicle } = running.physics;
        return running.stageRun ? flatOut(vehicle, running.stageRun.judge, input) : pilot.drive(vehicle);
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
  intro.showError('This game needs WebGL 2, and your browser could not provide it.');
}
