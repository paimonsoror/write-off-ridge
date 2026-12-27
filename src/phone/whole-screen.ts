/** Longer than this and it isn't coming. */
const PATIENCE_MS = 900;

/** For the numbers page. */
export let screenNote = 'not asked';

/**
 * Whole screen and sideways, where the browser lets us. Neither can be counted on: iPhones have no way to ask, large
 * screens ignore the lock. Call it straight from a tap. Resolves once the page has its size, or won't get it.
 */
export function takeWholeScreen(): Promise<void> {
  if (document.fullscreenElement) return Promise.resolve();
  return Promise.race([ask(), new Promise<void>((resolve) => setTimeout(resolve, PATIENCE_MS))]);
}

async function ask(): Promise<void> {
  const name = (error: unknown): string => (error instanceof Error ? error.name : String(error));
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    screenNote = 'whole screen';
  } catch (error) {
    screenNote = `no whole screen (${name(error)})`;
  }
  try {
    // Missing from TypeScript's own list because Safari hasn't got it.
    await (screen.orientation as ScreenOrientation & { lock(to: string): Promise<void> }).lock('landscape');
    screenNote += ', locked sideways';
  } catch (error) {
    screenNote += `, no lock (${name(error)})`;
  }
}
