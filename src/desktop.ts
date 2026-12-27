import type { Game } from './core/game.ts';
import { createIntro } from './intro/index.ts';
import type { Start } from './main.ts';
import { whyItFailed } from './trouble.ts';

/** The game for a computer: a title with a race behind it, then the garage. */
export async function startDesktop({ stage, uiRoot, style, debug, engine }: Start): Promise<void> {
  const app = document.querySelector<HTMLElement>('#app')!;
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
    // The loading screen is already moving by now.
    const [{ Game }, { createGameUi }] = await Promise.all([engine, import('./ui/index.ts')]);
    game = await Game.create(stage, uiRoot, { createUi: createGameUi, style, onProgress: (fraction, label) => intro.setProgress(fraction, label) });
    game.coverScreen = (swap) => intro.transition(swap);
    game.onMutedChange = (muted) => intro.setMuted(muted);
    game.onTitleConfirm = start;
    intro.setMuted(game.isMuted);

    if (debug !== null) {
      Object.assign(window, { __game: game });
      if (debug === 'autopilot') (await import('./core/test-driver.ts')).letTestDriverDrive(game);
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
    intro.showError(whyItFailed());
  }
}
