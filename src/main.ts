import type { StyleName } from './look/index.ts';
import { prepareGrain } from './look/film/grain-source.ts';

/** What both versions of the game are started with. */
export interface Start {
  stage: HTMLElement;
  uiRoot: HTMLElement;
  style: StyleName | null;
  /** The value of ?debug, or null without one. */
  debug: string | null;
  engine: Promise<typeof import('./core/game.ts')>;
}

// ?debug exposes the running game and goes straight to the garage; ?debug=title stays on the title
// screen; ?debug=autopilot lets the test driver take the wheel. ?look= tries another
// graphics style than the animated film: a = pen and ink, b = a finer pen, d = a scale model. ?look=off has none.
// ?ui=phone and ?ui=pc ask for either version, whatever this is.
const query = new URLSearchParams(location.search);
const LOOKS: Readonly<Record<string, StyleName | null>> = { a: 'inked', b: 'refined', c: 'film', d: 'tabletop', off: null };
const asked = query.get('look')?.toLowerCase() ?? 'c';
const style = asked in LOOKS ? LOOKS[asked]! : 'film';
if (style === 'film' || style === 'tabletop') prepareGrain();

// Most of the download, so it starts at once. Whoever waits for it says what went wrong.
const engine = import('./core/game.ts');
engine.catch(() => {});

const start: Start = {
  stage: document.querySelector<HTMLElement>('#stage')!,
  uiRoot: document.querySelector<HTMLElement>('#ui')!,
  style,
  debug: query.get('debug'),
  engine,
};

try {
  // Decided in index.html, so that the very first picture is already the right one.
  if (document.documentElement.classList.contains('phone')) await (await import('./phone/index.ts')).startPhone(start);
  else await (await import('./desktop.ts')).startDesktop(start);
} catch (error) {
  console.error(error);
  const label = document.querySelector('.boot-count span');
  if (label) label.textContent = 'Check your connection and reload';
}
